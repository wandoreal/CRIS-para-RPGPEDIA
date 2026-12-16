// Conversão do HTML do CRIS (editor rich text) para o texto com marcação leve usado pela RPGpédia
// (*negrito*, _itálico_, listas com "- ", parágrafos separados por linha em branco; links viram só o texto).

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+|#39);/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k[0] === '#') {
      const code = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, k) ? ENTITIES[k] : m;
  });
}

// Só tags HTML conhecidas são interpretadas; qualquer outro "<" ou ">" é texto ("dano < 5 e > 2").
const TAGS = 'a|abbr|b|blockquote|br|code|del|div|em|font|h[1-6]|hr|i|img|ins|label|li|mark|ol|p|pre|s|small|span|strike|strong|sub|sup|table|tbody|td|tfoot|th|thead|tr|u|ul';
const TAG_RE = new RegExp(`<!--[\\s\\S]*?-->|<(/?)(${TAGS})(?:\\s(?:"[^"]*"|'[^']*'|[^"'<>])*)?/?>`, 'gi');
const BOLD = /^(b|strong)$/;
const ITALIC = /^(i|em|span)$/; // o CRIS usa <span> para destacar subtítulos
const BLOCK = /^(p|div|h[1-6]|blockquote|pre|table|tr|hr)$/;

/** Põe os marcadores em cada linha, colados no texto e com os espaços do lado de fora. */
function renderRun({ text, bold, italic }) {
  const open = (bold ? '*' : '') + (italic ? '_' : '');
  if (!open) return text;
  const close = (italic ? '_' : '') + (bold ? '*' : '');
  return text.split('\n').map((line) => {
    const core = line.trim();
    return core ? line.replace(core, () => open + core + close) : line;
  }).join('\n');
}

export function htmlToText(html) {
  if (html == null) return '';
  const s = String(html).replace(/\r/g, '');
  if (!/[<&]/.test(s)) return s.trim();

  const runs = []; // trechos seguidos com o mesmo estilo
  let bold = 0;
  let italic = 0;
  let inItem = 0;
  let breaks = 0; // quebras de linha a inserir antes do próximo texto
  let lineStart = true; // início de bloco ou de item: descarta espaços

  const push = (text, b = false, i = false) => {
    const last = runs[runs.length - 1];
    if (last && last.bold === b && last.italic === i) last.text += text;
    else runs.push({ text, bold: b, italic: i });
  };
  const breakLine = (n) => {
    breaks = Math.max(breaks, n);
    lineStart = true;
  };
  const flushBreaks = () => {
    if (breaks && runs.length) push('\n'.repeat(breaks));
    breaks = 0;
  };
  const addText = (raw) => {
    let text = decodeEntities(raw);
    if (lineStart) text = text.trimStart();
    if (!text) return;
    flushBreaks();
    push(text, bold > 0, italic > 0);
    lineStart = false;
  };

  let pos = 0;
  for (const m of s.matchAll(TAG_RE)) {
    addText(s.slice(pos, m.index));
    pos = m.index + m[0].length;
    const tag = (m[2] || '').toLowerCase();
    const step = m[1] ? -1 : 1;
    if (BOLD.test(tag)) bold = Math.max(0, bold + step);
    else if (ITALIC.test(tag)) italic = Math.max(0, italic + step);
    else if (tag === 'br') {
      flushBreaks();
      push('\n');
      lineStart = true;
    } else if (tag === 'li') {
      inItem = Math.max(0, inItem + step);
      breakLine(1);
      if (step > 0) {
        flushBreaks();
        push('- ');
      }
    } else if (tag === 'ul' || tag === 'ol') breakLine(step > 0 || inItem ? 1 : 2);
    else if (tag === 'td' || tag === 'th') addText(' ');
    else if (BLOCK.test(tag)) {
      // <li><p>texto</p></li>: o parágrafo continua na linha do "- "
      const last = runs[runs.length - 1];
      const afterBullet = inItem && !breaks && last && last.text.endsWith('- ') && lineStart;
      if (!afterBullet) breakLine(inItem ? 1 : 2);
    }
  }
  addText(s.slice(pos));

  return runs.map(renderRun).join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
