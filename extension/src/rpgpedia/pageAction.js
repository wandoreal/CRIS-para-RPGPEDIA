// Função injetada no mundo MAIN da página da RPGpédia via chrome.scripting.executeScript({ world: 'MAIN', func, args }).
// Ela é serializada sozinha: NÃO pode usar imports nem nada de fora do próprio corpo.
//
// Ações:
//   'probe'   -> lê a ficha aberta e informa login/posse
//   'apply'   -> { sheetId, patch }: atribui as chaves do patch em store.sheet e chama saveSheet()
//   'restore' -> { sheetId, sheet }: volta a ficha para um backup e chama saveSheet()
//   'upload'  -> { sheetId, files: [{ id, kind, dataUrl }] }: envia imagens pelo uploader do próprio site
//   'create'  -> cria uma ficha de Ordem Paranormal nova (em branco) com a função do próprio site; qualquer página
//
// Nada é gravado direto no Firestore/Storage: só o saveSheet(), o uploader e a criação de personagem do próprio
// site são usados.

export async function rpgpediaPageAction(action, payload) {
  const STORE_ID = 'ordemParanormalSheet';
  const PROTECTED = ['id', 'uid', 'kitId', 'createdAt', 'campaignId'];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const plain = (o) => JSON.parse(JSON.stringify(o));
  const fail = (code, message) => ({ ok: false, code, message });

  function findPinia() {
    const host = document.querySelector('#app') || document.body;
    let app = host && host.__vue_app__;
    if (!app) {
      const el = Array.prototype.find.call(document.querySelectorAll('body *'), (e) => e.__vue_app__);
      app = el && el.__vue_app__;
    }
    if (!app) return null;
    const gp = app.config && app.config.globalProperties;
    return (gp && gp.$pinia) || null;
  }

  async function waitStore(timeoutMs) {
    const t0 = Date.now();
    let last = 'no-app';
    while (Date.now() - t0 < timeoutMs) {
      const pinia = findPinia();
      if (!pinia) last = 'no-app';
      else {
        const store = pinia._s && pinia._s.get(STORE_ID);
        if (!store) last = 'no-store';
        else if (store.isLoading || !store.sheet || !store.sheet.id) last = 'loading';
        else return { pinia, store };
      }
      await sleep(250);
    }
    return { error: last };
  }

  function ownerInfo(pinia, store) {
    const user = pinia._s.get('user');
    const uid = (user && ((user.userDoc && user.userDoc.uid) || (user.firebaseUser && user.firebaseUser.uid))) || null;
    const isOwner = typeof store.isOwner === 'boolean' ? store.isOwner : !!uid && store.sheet.uid === uid;
    return { uid, isOwner };
  }

  /** Carrega um chunk do site pelo nome (ex.: "character.service"), achando o arquivo no módulo principal. */
  async function importChunk(name) {
    const entry = document.querySelector('script[type="module"][src*="/assets/index-"]');
    if (!entry) throw new Error('não encontrei o módulo principal da RPGpédia');
    const src = await (await fetch(entry.src)).text();
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp('assets/' + esc + '-[A-Za-z0-9_-]+\\.js').exec(src);
    if (!m) throw new Error('não encontrei o arquivo "' + name + '" no site');
    // mesma URL que o site usa: o navegador devolve a mesma instância do módulo (mesmo Firebase)
    return import(new URL('/' + m[0], location.origin).href);
  }

  if (action === 'create') {
    // Mesmo caminho do botão "Criar personagem" do site: createCharacter({ uid, kitId, baseSheetValue }) do
    // character.service. Ele gera o id, grava a ficha padrão, atualiza as estatísticas e chama updateCharacterUse.
    let pinia = null;
    for (let i = 0; i < 40 && !pinia; i++) {
      pinia = findPinia();
      if (!pinia) await sleep(250);
    }
    if (!pinia) return fail('no-app', 'Não encontrei o app da RPGpédia nesta página. Recarregue a página e tente de novo.');
    const user = pinia._s.get('user');
    let uid = null;
    for (let i = 0; i < 40 && !uid; i++) {
      uid = (user && ((user.userDoc && user.userDoc.uid) || (user.firebaseUser && user.firebaseUser.uid))) || null;
      if (!uid) await sleep(250);
    }
    if (!uid) return fail('no-login', 'Você não está logado na RPGpédia.');

    let create = null;
    try {
      const mod = await importChunk('character.service');
      create = Object.values(mod).find((f) => {
        if (typeof f !== 'function') return false;
        const src = String(f);
        return src.indexOf('baseSheetValue') !== -1 && src.indexOf('kitId') !== -1;
      });
    } catch (e) {
      return fail('no-create', 'Erro ao carregar a criação de personagem da RPGpédia: ' + (e && e.message));
    }
    if (!create) return fail('no-create', 'A função de criar personagem da RPGpédia mudou. Atualize a extensão.');

    try {
      const doc = await create({ uid, kitId: 'ordem-paranormal' });
      if (!doc || !doc.id) throw new Error('resposta inesperada');
      // o site também põe a ficha nova na lista do usuário (tela "Personagens")
      try { if (user && Array.isArray(user.characters)) user.characters.push(doc); } catch (e) { /* só visual */ }
      return { ok: true, sheetId: doc.id, uid };
    } catch (e) {
      return fail('create-error', 'Erro ao criar a ficha na RPGpédia: ' + (e && e.message ? e.message : String(e)));
    }
  }

  if (!/\/ficha\/ordem-paranormal\//.test(location.pathname)) {
    return fail('not-sheet', 'Abra uma ficha de Ordem Paranormal na RPGpédia (rpgpedia.com/ficha/ordem-paranormal/...).');
  }

  const found = await waitStore(action === 'probe' ? 15000 : 5000);
  if (found.error === 'no-app') return fail('no-app', 'Não encontrei o app da RPGpédia nesta página. Recarregue a página e tente de novo.');
  if (found.error === 'no-store') {
    return fail('no-store', 'O store "ordemParanormalSheet" não existe. Você está logado? Se estiver, a RPGpédia pode ter mudado; atualize a extensão.');
  }
  if (found.error === 'loading') return fail('loading', 'A ficha ainda não terminou de carregar (ou você não está logado).');

  const { pinia, store } = found;
  const { uid, isOwner } = ownerInfo(pinia, store);
  const info = {
    sheetId: store.sheet.id,
    uid,
    isOwner,
    sheetDisabled: !!store.sheetDisabled,
    canSave: typeof store.saveSheet === 'function',
  };

  if (action === 'probe') return Object.assign({ ok: true, sheet: plain(store.sheet) }, info);

  // --- escrita: confere tudo de novo antes de mexer
  if (!info.canSave) return fail('no-save', 'A ação saveSheet não existe mais. A RPGpédia mudou; atualize a extensão.');
  if (!uid) return fail('no-login', 'Você não está logado na RPGpédia.');
  if (!isOwner) return fail('not-owner', 'Esta ficha não pertence ao usuário logado.');
  if (info.sheetDisabled) return fail('disabled', 'A ficha está desabilitada para edição.');
  if (!payload || payload.sheetId !== store.sheet.id) return fail('wrong-sheet', 'A ficha aberta mudou desde a pré-visualização. Gere a prévia de novo.');

  if (action === 'upload') {
    // Usa a mesma função que o modal de upload da RPGpédia chama depois do recorte
    // (converte para webp, envia para images/<uuid> no Storage do site e devolve a URL de download).
    const entry = document.querySelector('script[type="module"][src*="/assets/index-"]');
    if (!entry) return fail('no-uploader', 'Não encontrei o módulo principal da RPGpédia para enviar imagens. Atualize a extensão.');
    let uploader = null;
    try {
      const mod = await import(entry.src);
      uploader = Object.values(mod).find((f) => {
        if (typeof f !== 'function') return false;
        const src = String(f);
        return src.indexOf('images/${') !== -1 && src.indexOf('instanceof File') !== -1;
      });
    } catch (e) {
      return fail('no-uploader', 'Erro ao carregar o módulo da RPGpédia: ' + (e && e.message));
    }
    if (!uploader) return fail('no-uploader', 'A função de upload de imagens da RPGpédia mudou. Atualize a extensão.');

    // Formatos dos formulários da RPGpédia: ritual 166x166; item/ataque 166 de altura e proporção 1 a 267/166;
    // retrato quadrado (recorte padrão 1/1 do modal).
    async function prepare(dataUrl, kind) {
      const blob = await (await fetch(dataUrl)).blob();
      const bmp = await createImageBitmap(blob);
      const w = bmp.width;
      const h = bmp.height;
      let ratio;
      let outH;
      if (kind === 'ritual') { ratio = 1; outH = 166; }
      else if (kind === 'item') { ratio = Math.min(267 / 166, Math.max(1, w / h)); outH = 166; }
      else { ratio = 1; outH = Math.min(1024, Math.min(w, h)); }
      let cw = w;
      let ch = Math.round(w / ratio);
      if (ch > h) { ch = h; cw = Math.round(h * ratio); }
      const sx = Math.round((w - cw) / 2);
      const sy = Math.round((h - ch) / 2);
      const canvas = document.createElement('canvas');
      canvas.height = outH;
      canvas.width = Math.round(outH * ratio);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, sx, sy, cw, ch, 0, 0, canvas.width, canvas.height);
      bmp.close();
      const out = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('falha ao gerar a imagem'))), 'image/png'));
      return new File([out], 'cris-' + kind + '.png', { type: 'image/png' });
    }

    const results = {};
    const errors = {};
    for (const f of payload.files || []) {
      try {
        const file = await prepare(f.dataUrl, f.kind);
        const url = await uploader(file);
        if (typeof url !== 'string' || !/^https:\/\//.test(url)) throw new Error('resposta inesperada do upload');
        results[f.id] = url;
      } catch (e) {
        errors[f.id] = e && e.message ? e.message : String(e);
      }
    }
    return Object.assign({ ok: true, results, errors }, info);
  }

  const source = action === 'apply' ? payload.patch : action === 'restore' ? payload.sheet : null;
  if (!source || typeof source !== 'object') return fail('bad-payload', 'Nada para gravar.');

  const keys = Object.keys(source).filter((k) => PROTECTED.indexOf(k) === -1);
  for (const k of keys) store.sheet[k] = plain(source[k]);
  try {
    await store.saveSheet();
  } catch (e) {
    return fail('save-error', 'Erro ao salvar: ' + (e && e.message ? e.message : String(e)));
  }
  return Object.assign({ ok: true, keys }, info);
}
