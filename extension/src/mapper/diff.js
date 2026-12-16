// Comparação "atual → novo" para a prévia da importação.
// Função pura: (fichaAtual, patch, uploads) => { rows, removals, overwrites, nameChange }

import { maxStat, ORIGENS, PATENTES } from './tables.js';

const PLACEHOLDER_RE = /^\/images\//; // imagens padrão do próprio site (placeholder de retrato, ícones do kit)

const CLASS_LABEL = {
  combatente: 'Combatente', especialista: 'Especialista', ocultista: 'Ocultista',
  sobrevivente: 'Sobrevivente', mundano: 'Mundano',
};

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const text = (v) => (v == null ? '' : String(v).trim());

function classLabel(id) {
  return CLASS_LABEL[id] || (id ? String(id) : '—');
}

function origemLabel(id) {
  const o = ORIGENS.find(([oid]) => oid === id);
  return o ? o[1] : id ? `${id} (desconhecida)` : '—';
}

function patentLabel(id) {
  const p = PATENTES.find((x) => x.id === id);
  return p ? p.label : id || '—';
}

function nexLabel(sheet) {
  const level = num(sheet.classe === 'sobrevivente' ? sheet.sobreviventeLevel : sheet.level);
  return `${Math.min(99, level * 5)}% (nível ${level})`;
}

function defesa(sheet) {
  const prot = (sheet.inventario || [])
    .filter((i) => i.type === 'protection' && i.isEquiped)
    .reduce((a, i) => a + num(i.defense), 0);
  return 10 + num((sheet.atributos || {}).agi) + prot + num((sheet.combatStats || {}).defesaBonus);
}

const entryName = (x) => text(x && x.ataquePrincipal ? x.ataquePrincipal.name : x && x.name) || '(sem nome)';

/** Valores que a RPGpédia mostra na tela para uma ficha. */
export function describeSheet(sheet) {
  const s = sheet || {};
  const a = s.atributos || {};
  return {
    nome: text(s.characterName) || '(sem nome)',
    classe: classLabel(s.classe),
    origem: origemLabel(s.origem),
    patente: patentLabel(s.patent),
    nex: nexLabel(s),
    atributos: ['for', 'agi', 'int', 'pre', 'vig'].map((k) => `${k.toUpperCase()} ${num(a[k])}`).join(' · '),
    recursos: `${maxStat(s, 'vida')} / ${maxStat(s, 'sanidade')} / ${maxStat(s, 'esforco')} / ${maxStat(s, 'determinacao')}`,
    defesa: defesa(s),
    habilidades: (s.habilidades || []).length,
    rituais: (s.rituais || []).length,
    inventario: (s.inventario || []).length,
    ataques: (s.ataques || []).length,
  };
}

const ROWS = [
  ['nome', 'Nome'], ['classe', 'Classe'], ['origem', 'Origem'], ['patente', 'Patente'], ['nex', 'NEX'],
  ['atributos', 'Atributos'], ['recursos', 'PV / SAN / PE / PD'], ['defesa', 'Defesa'],
  ['habilidades', 'Habilidades'], ['rituais', 'Rituais'], ['inventario', 'Itens'], ['ataques', 'Ataques'],
];

const LISTS = [['habilidades', 'Habilidades'], ['rituais', 'Rituais'], ['inventario', 'Itens'], ['ataques', 'Ataques']];

const ABOUT = [['aparencia', 'Aparência'], ['personalidade', 'Personalidade'], ['objetivo', 'Objetivo'], ['historico', 'Histórico']];

function aboutValue(sheet, id) {
  const pessoal = (sheet.investigation || []).find((p) => p.id === 'pessoal');
  const field = pessoal && (pessoal.fields || []).find((f) => f.id === id);
  return text(field ? field.content : (sheet.about || {})[id]);
}

function notesValue(sheet) {
  const page = (sheet.investigation || []).find((p) => p.title === 'Anotações');
  return text(page && page.fields && page.fields[0] && page.fields[0].content);
}

/**
 * @param {object} current  ficha atual da RPGpédia
 * @param {object} patch    resultado de crisToRpgpedia(...).patch
 * @param {Array}  [uploads] resultado de crisToRpgpedia(...).uploads
 */
export function importDiff(current, patch, uploads = []) {
  const before = current || {};
  const after = Object.assign({}, before, patch);
  const b = describeSheet(before);
  const a = describeSheet(after);

  const rows = ROWS.map(([key, label]) => ({ label, before: String(b[key]), after: String(a[key]), changed: b[key] !== a[key] }));

  // Entradas da ficha atual que não continuam depois da importação (modo "Substituir").
  const removals = [];
  for (const [key, label] of LISTS) {
    if (!(key in patch)) continue;
    const keep = new Set((patch[key] || []).map((x) => x && x.id));
    const gone = (before[key] || []).filter((x) => !keep.has(x && x.id)).map(entryName);
    if (gone.length) removals.push({ label, names: gone });
  }

  // Textos preenchidos na ficha atual que serão trocados.
  const overwrites = [];
  for (const [id, label] of ABOUT) {
    const old = aboutValue(before, id);
    if (old && old !== aboutValue(after, id)) overwrites.push(label);
  }
  const oldNotes = notesValue(before);
  if (oldNotes && oldNotes !== notesValue(after)) overwrites.push('Anotações');
  const oldRes = text((before.combatStats || {}).resistencia);
  if (oldRes && oldRes !== text((after.combatStats || {}).resistencia)) overwrites.push('Resistências');
  const pic = text(before.profilePictureURL);
  if (pic && !PLACEHOLDER_RE.test(pic) && (uploads || []).some((u) => u.target && u.target.key === 'profilePictureURL')) {
    overwrites.push('Retrato');
  }

  const oldName = text(before.characterName);
  const nameChange = oldName && oldName !== 'Novo Agente' && oldName !== text(after.characterName)
    ? { from: oldName, to: text(after.characterName) }
    : null;

  return { rows, removals, overwrites, nameChange };
}
