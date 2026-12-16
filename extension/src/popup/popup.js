import {
  crisIdFromUrl, crisIdFromInput, fetchCrisCharacter, listCrisCharacters, makeBackup, charactersFromJson,
} from '../cris/firestore.js';
import { crisSessionAction } from '../cris/session.js';
import { recordImportInto, forgetSheet, importsOf, crisIdInSheet } from './importHistory.js';
import { removeFromLibrary, importedIds, nextActive } from './library.js';
import { crisToRpgpedia, resolveImageUploads } from '../mapper/crisToRpgpedia.js';
import { importDiff } from '../mapper/diff.js';
import { verifyImport } from '../mapper/verify.js';
import { rpgpediaPageAction } from '../rpgpedia/pageAction.js';

const MAX_BACKUPS = 20;
const $ = (id) => document.getElementById(id);

const state = { tab: null, cris: null, library: {}, history: {}, mine: null, target: null, preview: null, busy: false };
const CRIS_ORIGIN_RE = /^https:\/\/crisordemparanormal\.com\//;
const RPG_ORIGIN_RE = /^https:\/\/rpgpedia\.com\//;
const RPG_SHEET_RE = /^https:\/\/rpgpedia\.com\/ficha\/ordem-paranormal\/([^/?#]+)/;

// ------------------------------------------------------------------ util

function setStatus(msg, kind = '') {
  const el = $('status');
  el.textContent = msg || '';
  el.className = 'status' + (kind ? ' ' + kind : '');
}

function fmtDate(iso) {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

/**
 * Confirmação em dois cliques (popups de extensão não lidam bem com confirm()).
 * Devolve true no segundo clique; no primeiro, troca o texto do botão por alguns segundos.
 */
function confirmClick(btn, prompt = 'Confirmar?') {
  if (btn.dataset.armed === '1') {
    clearTimeout(Number(btn.dataset.timer));
    btn.dataset.armed = '';
    btn.textContent = btn.dataset.label;
    return true;
  }
  btn.dataset.label = btn.textContent;
  btn.dataset.armed = '1';
  btn.textContent = prompt;
  btn.dataset.timer = String(setTimeout(() => {
    btn.dataset.armed = '';
    btn.textContent = btn.dataset.label;
  }, 4000));
  return false;
}

async function runInPage(action, payload) {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId: state.tab.id },
    world: 'MAIN',
    func: rpgpediaPageAction,
    args: [action, payload || null],
  });
  if (!res) throw new Error('Sem resposta da página.');
  if (res.error) throw new Error(res.error.message || String(res.error));
  return res.result;
}

function waitTabComplete(tabId, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('A página demorou demais para recarregar.'));
    }, timeoutMs);
    function listener(id, info) {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

// ------------------------------------------------------------------ ficha exportada

// `crisLibrary` guarda todas as fichas exportadas ({ [id]: { data, sourceUrl, exportedAt } });
// `crisExport` é a que está escolhida para importar.

async function loadStoredExport() {
  const { crisExport, crisLibrary, importHistory } = await chrome.storage.local.get(['crisExport', 'crisLibrary', 'importHistory']);
  state.cris = crisExport || null;
  state.library = crisLibrary || {};
  state.history = importHistory || {};
  if (state.cris && state.cris.data && state.cris.data.id && !state.library[state.cris.data.id]) {
    state.library[state.cris.data.id] = state.cris; // exportação feita antes da biblioteca existir
    await chrome.storage.local.set({ crisLibrary: state.library });
  }
  renderStored();
}

const libraryEntries = () => Object.values(state.library)
  .sort((a, b) => String(a.data.name || '').localeCompare(String(b.data.name || ''), 'pt-BR'));

/** Id da ficha da RPGpédia aberta (do store depois do probe; antes, da URL). */
function currentSheetId() {
  if (state.target) return state.target.sheetId;
  return (RPG_SHEET_RE.exec((state.tab && state.tab.url) || '') || [])[1] || null;
}

async function saveHistory(next) {
  state.history = next;
  await chrome.storage.local.set({ importHistory: next });
}

function renderLibraryPick() {
  const entries = libraryEntries();
  const sel = $('library-select');
  const here = currentSheetId();
  const inHere = here && crisIdInSheet(state.history, here);
  sel.innerHTML = '';
  // ainda não importadas primeiro (o que falta fazer), depois as já importadas
  const pending = entries.filter((e) => !importsOf(state.history, e.data.id).length);
  const done = entries.filter((e) => importsOf(state.history, e.data.id).length);
  const group = (label, list) => {
    if (!list.length) return;
    const g = document.createElement('optgroup');
    g.label = label;
    for (const e of list) {
      const opt = document.createElement('option');
      opt.value = e.data.id;
      const mark = e.data.id === inHere ? ' · ✓ nesta ficha' : importsOf(state.history, e.data.id).length ? ' · ✓ importada' : '';
      opt.textContent = `${e.data.name || '(sem nome)'} — ${e.data.className || '?'} · NEX ${e.data.nex || '?'}${mark}`;
      g.append(opt);
    }
    sel.append(g);
  };
  group(`A importar (${pending.length})`, pending);
  group(`Já importadas (${done.length})`, done);
  if (state.cris) sel.value = state.cris.data.id;
  $('library-progress').textContent = entries.length ? `· ${done.length} de ${entries.length} já importadas` : '';
  $('library-pick').hidden = entries.length < 2;
}

/** Linha "já importada" de uma ficha do CRIS: nesta ficha da RPGpédia e/ou em outras (com link). */
function importedLine(crisId) {
  const list = importsOf(state.history, crisId);
  if (!list.length) return null;
  const here = currentSheetId();
  const el = document.createElement('span');
  el.className = 'imported';
  const mine = list.find((e) => e.sheetId === here);
  const others = list.filter((e) => e.sheetId !== here);
  if (mine) el.append(`✓ Importada nesta ficha em ${fmtDate(mine.at)}`);
  if (others.length) {
    if (!mine) el.classList.add('elsewhere');
    if (mine) el.append(document.createElement('br'));
    el.append(mine ? 'Também em: ' : '✓ Já importada em: ');
    others.forEach((e, i) => {
      if (i) el.append(', ');
      const a = document.createElement('a');
      a.href = e.sheetUrl;
      a.target = '_blank';
      a.textContent = e.sheetName || 'ficha';
      a.title = e.sheetUrl;
      el.append(a, ` (${fmtDate(e.at)})`);
    });
  }
  return el;
}

function renderStored() {
  renderLibraryPick();
  const info = $('stored-info');
  const c = state.cris;
  $('btn-download').disabled = !c;
  $('btn-remove').disabled = !c || state.busy;
  const total = Object.keys(state.library).length;
  const importedCount = importedIds(state.library, state.history).length;
  $('library-count').textContent = total;
  // não troca o texto de um botão que está esperando o segundo clique
  const label = (id, text) => { if ($(id).dataset.armed !== '1') $(id).textContent = text; };
  label('btn-remove-imported', `Remover as já importadas (${importedCount})`);
  $('btn-remove-imported').disabled = !importedCount || state.busy;
  label('btn-remove-all', `Remover todas (${total})`);
  $('btn-remove-all').disabled = state.busy;
  $('library-manage').hidden = total < 2;
  const pendingCount = pendingEntries().length;
  $('btn-create-one').disabled = !c || state.busy;
  $('btn-create-one').textContent = c ? `Criar ficha nova com "${c.data.name || 'ficha do CRIS'}"` : 'Criar ficha nova';
  label('btn-create-batch', `Criar para todas as não importadas (${pendingCount})`);
  $('btn-create-batch').disabled = !pendingCount || state.busy;
  if (!c) {
    info.textContent = 'Nenhuma ficha exportada ainda.';
    info.classList.add('muted');
    return;
  }
  const d = c.data;
  info.classList.remove('muted');
  info.innerHTML = '';
  const strong = document.createElement('strong');
  strong.textContent = d.name || '(sem nome)';
  info.append(strong, document.createElement('br'));
  info.append(`${d.className || '?'} · NEX ${d.nex || '?'} · ${d.backgroundName || '?'}`);
  info.append(document.createElement('br'));
  const small = document.createElement('span');
  small.className = 'muted';
  small.textContent = `Exportada em ${fmtDate(c.exportedAt)}`;
  info.append(small);
  const imported = importedLine(d.id);
  if (imported) info.append(imported);
}

async function setActive(entry) {
  state.cris = entry;
  await chrome.storage.local.set({ crisExport: entry });
  renderStored();
  clearPreview();
  updatePreviewAvailability();
}

/** Guarda várias fichas na biblioteca. `activate`: qual delas passa a ser a escolhida (ou nenhuma). */
async function addToLibrary(list, sourceOf, activate) {
  const now = new Date().toISOString();
  let active = null;
  for (const data of list) {
    const entry = { data, sourceUrl: sourceOf(data), exportedAt: now };
    if (data.id) state.library[data.id] = entry;
    if (activate && activate === data) active = entry;
  }
  await chrome.storage.local.set({ crisLibrary: state.library });
  if (active) await setActive(active);
  else renderStored();
}

async function saveExport(data, sourceUrl) {
  await addToLibrary([data], () => sourceUrl, data);
}

/** Tira fichas da extensão. Se a escolhida saiu, escolhe a próxima ainda não importada. */
async function removeFromStore(ids) {
  if (!ids.length) return 0;
  state.library = removeFromLibrary(state.library, ids);
  const activeGone = state.cris && ids.includes(state.cris.data.id);
  await chrome.storage.local.set({ crisLibrary: state.library });
  if (activeGone) {
    const next = nextActive(state.library, state.history);
    if (next) await setActive(next);
    else {
      state.cris = null;
      await chrome.storage.local.remove('crisExport');
      renderStored();
      clearPreview();
      updatePreviewAvailability();
    }
  } else {
    renderStored();
  }
  if (state.mine) renderMine(); // marcas "exportada" da lista do CRIS
  return ids.length;
}

async function onRemoveActive(ev) {
  if (!state.cris || !confirmClick(ev.currentTarget, 'Remover?')) return;
  const name = state.cris.data.name || 'ficha';
  await removeFromStore([state.cris.data.id]);
  setStatus(`"${name}" removida da extensão.` + (state.cris ? ` Agora está escolhida "${state.cris.data.name}".` : ''), 'ok');
}

async function onRemoveImported(ev) {
  const ids = importedIds(state.library, state.history);
  if (!ids.length || !confirmClick(ev.currentTarget, `Remover ${ids.length}?`)) return;
  await removeFromStore(ids);
  setStatus(`${ids.length} ficha(s) já importada(s) removida(s) da extensão.`, 'ok');
}

async function onRemoveAll(ev) {
  const ids = Object.keys(state.library);
  if (!ids.length || !confirmClick(ev.currentTarget, `Remover ${ids.length}?`)) return;
  await removeFromStore(ids);
  setStatus('Todas as fichas foram removidas da extensão.', 'ok');
}

async function onLibrarySelect() {
  const entry = state.library[$('library-select').value];
  if (entry) await setActive(entry);
}

// ------------------------------------------------------------------ sessão do CRIS

/** Aba do CRIS para ler a sessão: a atual ou qualquer outra aberta. */
async function crisTabId() {
  if (state.tab && CRIS_ORIGIN_RE.test(state.tab.url || '')) return state.tab.id;
  const tabs = await chrome.tabs.query({ url: 'https://crisordemparanormal.com/*' });
  return tabs.length ? tabs[0].id : null;
}

/** { ok, uid, email, idToken } da conta logada no CRIS. O token fica só em memória. */
async function getCrisSession() {
  const tabId = await crisTabId();
  if (!tabId) return { ok: false, code: 'no-tab', message: 'Abra o CRIS (crisordemparanormal.com) logado numa aba e tente de novo.' };
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: crisSessionAction });
  if (!res || res.error) return { ok: false, code: 'error', message: 'Não consegui ler a sessão do CRIS.' };
  return res.result;
}

/** Lê uma ficha; se ela for privada, tenta de novo com a sessão do dono logado no CRIS. */
async function fetchWithSession(id) {
  try {
    return await fetchCrisCharacter(id);
  } catch (e) {
    if (e.status !== 401 && e.status !== 403) throw e;
    const session = await getCrisSession();
    if (!session.ok) throw new Error(e.message + (session.code === 'no-tab' ? '' : '\n' + session.message));
    return fetchCrisCharacter(id, fetch, session.idToken);
  }
}

// ------------------------------------------------------------------ minhas fichas no CRIS

function mineSelection() {
  const ids = new Set([...document.querySelectorAll('#mine-list input:checked')].map((el) => el.value));
  return (state.mine || []).filter((c) => ids.has(c.id));
}

function updateMineActions() {
  const n = mineSelection().length;
  const total = (state.mine || []).length;
  $('btn-mine-export').textContent = `Exportar ${n === total ? 'todas' : 'selecionadas'} (${n})`;
  $('btn-mine-backup').textContent = `Baixar backup .json (${n})`;
  $('btn-mine-export').disabled = !n;
  $('btn-mine-backup').disabled = !n;
  const all = $('mine-all');
  all.checked = n === total && total > 0;
  all.indeterminate = n > 0 && n < total;
}

function renderMine() {
  const info = $('mine-info');
  const list = state.mine || [];
  const ul = $('mine-list');
  // ao redesenhar (ex.: depois de exportar), mantém o que estava marcado
  const prev = ul.childNodes.length ? new Set(mineSelection().map((c) => c.id)) : null;
  ul.innerHTML = '';
  info.classList.remove('muted');
  const acct = state.mineAccount || {};
  info.textContent = `${list.length} ficha(s) na conta ${acct.email || acct.displayName || ''}`.trim();
  for (const c of list) {
    const li = document.createElement('li');
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = c.id;
    box.checked = prev ? prev.has(c.id) : true;
    box.addEventListener('change', updateMineActions);
    const text = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = c.name || '(sem nome)';
    text.append(name);
    if (c.private) {
      const b = document.createElement('span');
      b.className = 'badge';
      b.textContent = 'privada';
      text.append(b);
    }
    const imported = importsOf(state.history, c.id);
    if (imported.length) {
      const b = document.createElement('span');
      b.className = 'badge done';
      b.textContent = imported.length > 1 ? `importada ${imported.length}×` : 'importada';
      b.title = imported.map((e) => `${e.sheetName || 'ficha'} · ${fmtDate(e.at)}`).join('\n');
      text.append(b);
    } else if (state.library[c.id]) {
      const b = document.createElement('span');
      b.className = 'badge';
      b.textContent = 'exportada';
      b.title = 'Exportada em ' + fmtDate(state.library[c.id].exportedAt);
      text.append(b);
    }
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = `${c.className || '?'} · NEX ${c.nex || '?'} · ${c.backgroundName || '?'}`;
    text.append(meta);
    label.append(box, text);
    li.append(label);
    ul.append(li);
  }
  const has = list.length > 0;
  $('mine-tools').hidden = false;
  $('mine-all-label').hidden = !has;
  $('mine-actions').hidden = !has;
  $('mine-actions-2').hidden = !has;
  $('mine-note').hidden = !has;
  updateMineActions();
}

async function loadMine() {
  const info = $('mine-info');
  info.classList.add('muted');
  info.textContent = 'Lendo a sua conta do CRIS…';
  $('btn-mine-refresh').disabled = true;
  try {
    const session = await getCrisSession();
    if (!session.ok) throw new Error(session.message);
    state.mine = await listCrisCharacters(session.uid, session.idToken);
    state.mineAccount = { email: session.email, displayName: session.displayName }; // o token não fica guardado
    $('mine-list').innerHTML = '';
    renderMine();
  } catch (e) {
    info.textContent = e.message;
    // deixa o "Atualizar" à mão para depois de entrar na conta ou recarregar a página
    $('mine-tools').hidden = false;
    $('mine-all-label').hidden = true;
  } finally {
    $('btn-mine-refresh').disabled = false;
  }
}

async function onMineExport() {
  const sel = mineSelection();
  if (!sel.length) return;
  // a escolhida para importar: a desta página, senão a que já estava escolhida, senão a mais recente
  const here = crisIdFromUrl(state.tab.url);
  const activeId = state.cris && state.cris.data.id;
  const activate = sel.find((c) => c.id === here) || sel.find((c) => c.id === activeId) || sel[0];
  await addToLibrary(sel, (c) => `https://crisordemparanormal.com/agente/${c.id}`, activate);
  renderMine();
  setStatus(`${sel.length} ficha(s) exportada(s) para a extensão.\nNa RPGpédia, abra a ficha de destino e escolha qual importar em "Ficha a importar".`, 'ok');
}

function downloadJson(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function onMineBackup() {
  const sel = mineSelection();
  if (!sel.length) return;
  const day = new Date().toISOString().slice(0, 10);
  downloadJson(makeBackup(sel), `cris-backup-${day}-${sel.length}-fichas.json`);
  setStatus(`Backup com ${sel.length} ficha(s) baixado. Ele pode ser carregado depois em "Carregar .json".`, 'ok');
}

/** Busca no CRIS a ficha colada (link ou id) sem precisar abrir a página do agente. */
async function onFetchLink(ev) {
  ev.preventDefault();
  const input = $('cris-link');
  const id = crisIdFromInput(input.value);
  if (!id) {
    setStatus('Cole o link do agente (crisordemparanormal.com/agente/…) ou o id dele.', 'error');
    input.focus();
    return;
  }
  $('btn-fetch').disabled = true;
  setStatus('Lendo a ficha no CRIS…');
  try {
    const data = await fetchWithSession(id);
    await saveExport(data, `https://crisordemparanormal.com/agente/${id}`);
    input.value = '';
    setStatus(`Ficha "${data.name}" carregada do CRIS.` + (state.target ? ' Agora gere a prévia.' : ''), 'ok');
  } catch (e) {
    setStatus(e.message, 'error');
  } finally {
    $('btn-fetch').disabled = state.busy;
  }
}

async function onExport() {
  const id = crisIdFromUrl(state.tab.url);
  if (!id) return setStatus('Não achei o id do agente na URL.', 'error');
  $('btn-export').disabled = true;
  setStatus('Lendo a ficha no CRIS…');
  try {
    const data = await fetchWithSession(id);
    await saveExport(data, state.tab.url);
    setStatus(`Ficha "${data.name}" exportada. Agora abra a sua ficha na RPGpédia e importe.`, 'ok');
  } catch (e) {
    setStatus(e.message, 'error');
  } finally {
    $('btn-export').disabled = false;
  }
}

function onDownload() {
  if (!state.cris) return;
  downloadJson(state.cris.data, `cris-${(state.cris.data.name || 'agente').replace(/[^\w\-]+/g, '_')}-${state.cris.data.id || ''}.json`);
}

async function onFile(ev) {
  const file = ev.target.files && ev.target.files[0];
  if (!file) return;
  try {
    const list = charactersFromJson(JSON.parse(await file.text()));
    if (!list.length) throw new Error('O arquivo não parece uma ficha nem um backup exportado do CRIS.');
    await addToLibrary(list, () => 'arquivo: ' + file.name, list[0]);
    setStatus(list.length === 1
      ? `Ficha "${list[0].name}" carregada do arquivo.`
      : `${list.length} fichas carregadas do backup. Escolha qual importar em "Ficha a importar".`, 'ok');
  } catch (e) {
    setStatus(e.message, 'error');
  } finally {
    ev.target.value = '';
  }
}

// ------------------------------------------------------------------ RPGpédia

async function probeTarget() {
  const info = $('target-info');
  info.textContent = 'Lendo a ficha…';
  const r = await runInPage('probe');
  if (!r.ok) {
    state.target = null;
    info.textContent = r.message;
    setStatus(r.message, 'error');
    updatePreviewAvailability();
    return;
  }
  state.target = r;
  info.classList.remove('muted');
  info.innerHTML = '';
  const strong = document.createElement('strong');
  strong.textContent = r.sheet.characterName || '(sem nome)';
  info.append(strong, document.createElement('br'), `${r.sheet.classe || 'sem classe'} · ${r.sheet.origem || 'sem origem'} · nível ${r.sheet.level}`);
  const problems = [];
  if (!r.uid) problems.push('você não está logado');
  else if (!r.isOwner) problems.push('a ficha não é sua');
  if (r.sheetDisabled) problems.push('a ficha está desabilitada');
  if (!r.canSave) problems.push('saveSheet não existe (atualize a extensão)');
  if (problems.length) {
    setStatus('Não é possível importar: ' + problems.join('; ') + '.', 'error');
    state.target = null;
  }
  updatePreviewAvailability();
  renderStored(); // agora com o id da ficha do store, para a marcação "nesta ficha"
  await renderBackups();
  await renderLastImport();
}

/** Habilita a prévia e diz o que falta quando ela não pode ser gerada. */
function updatePreviewAvailability() {
  const hint = $('preview-hint');
  let msg = '';
  if (!state.cris) msg = 'Falta a ficha do CRIS: cole o link do agente acima ou exporte pela página dele.';
  else if (!state.target) msg = 'Esta ficha da RPGpédia não pode receber a importação (veja o aviso acima).';
  $('btn-preview').disabled = state.busy || !!msg;
  hint.textContent = msg;
  hint.hidden = !msg;
}

function clearPreview() {
  $('preview').hidden = true;
  state.preview = null;
}

function readOptions() {
  return {
    listMode: document.querySelector('input[name="listMode"]:checked').value,
    keepUnarmedAttack: $('opt-unarmed').checked,
    matchCrisTotals: $('opt-totals').checked,
    matchCrisDefense: $('opt-defense').checked,
    uploadImages: $('opt-images').checked,
    copyDescriptions: $('opt-descriptions').checked,
  };
}

// As opções de importação ficam guardadas (`importOptions`): o que foi escolhido numa ficha vale também
// para a próxima importação e para a criação de fichas novas, inclusive em lote.
const OPTION_BOXES = { keepUnarmedAttack: 'opt-unarmed', matchCrisTotals: 'opt-totals', matchCrisDefense: 'opt-defense', uploadImages: 'opt-images', copyDescriptions: 'opt-descriptions' };

function applyOptions(o = {}) {
  const mode = document.querySelector(`input[name="listMode"][value="${o.listMode}"]`);
  if (mode) mode.checked = true;
  for (const [key, id] of Object.entries(OPTION_BOXES)) if (typeof o[key] === 'boolean') $(id).checked = o[key];
}

async function loadOptions() {
  const { importOptions } = await chrome.storage.local.get('importOptions');
  if (importOptions) applyOptions(importOptions);
  renderCreateOptions();
}

async function onOptionsChange() {
  clearPreview();
  renderCreateOptions();
  await chrome.storage.local.set({ importOptions: readOptions() });
}

/** Resumo das opções que a criação vai usar (o modo das listas não importa numa ficha em branco). */
function createOptionsText(o) {
  return [
    o.matchCrisTotals ? 'ajusta PV/SAN/PE/PD para os do CRIS' : 'mantém PV/SAN/PE/PD calculados',
    o.matchCrisDefense ? 'ajusta esquiva/bloqueio' : 'não ajusta esquiva/bloqueio',
    o.keepUnarmedAttack ? 'mantém "Ataque Desarmado"' : 'sem "Ataque Desarmado"',
    o.uploadImages ? 'envia imagens' : 'não envia imagens',
    o.copyDescriptions ? 'copia descrições' : 'não copia descrições',
  ].join(' · ');
}

function renderCreateOptions() {
  $('create-options-text').textContent = createOptionsText(readOptions());
}

/** Fora de uma ficha o bloco "Importar nesta ficha" fica oculto: as opções vão para a caixa de criação. */
function placeOptions(inCreate) {
  const fs = $('options');
  if (inCreate) $('create-options').append(fs);
  else $('rpg').insertBefore(fs, $('btn-preview'));
  $('create-options-summary').hidden = inCreate;
}

async function onPreview() {
  setStatus('');
  try {
    await probeTarget();
    if (!state.target || !state.cris) return;
    const result = crisToRpgpedia(state.cris.data, state.target.sheet, readOptions());
    const diff = importDiff(state.target.sheet, result.patch, result.uploads);
    state.preview = { ...result, diff, sheetId: state.target.sheetId };
    renderPreview(state.preview);
  } catch (e) {
    setStatus('Erro ao gerar a prévia: ' + e.message, 'error');
  }
}

const NOTICE_GROUPS = [
  { level: 'acao', title: 'Precisa de ação', open: true },
  { level: 'ajuste', title: 'Ajustes automáticos', open: false },
  { level: 'info', title: 'Informativo', open: false },
];

/** Avisos em três grupos; só "Precisa de ação" vem aberto. */
function renderNotices(notices) {
  const box = $('notices');
  box.innerHTML = '';
  if (!notices.some((n) => n.level === 'acao')) {
    const p = document.createElement('p');
    p.className = 'notice-none';
    p.textContent = '✓ Nada precisa de ação manual depois da importação.';
    box.append(p);
  }
  for (const g of NOTICE_GROUPS) {
    const items = notices.filter((n) => n.level === g.level);
    if (!items.length) continue;
    const details = document.createElement('details');
    details.className = 'notice-group ' + g.level;
    details.open = g.open;
    const summary = document.createElement('summary');
    summary.textContent = `${g.title} (${items.length})`;
    const ul = document.createElement('ul');
    for (const n of items) {
      const li = document.createElement('li');
      li.textContent = n.text;
      ul.append(li);
    }
    details.append(summary, ul);
    box.append(details);
  }
}

function renderPreview({ notices, diff }) {
  const tbody = $('preview-summary').tBodies[0];
  tbody.innerHTML = '';
  for (const r of diff.rows) {
    const tr = tbody.insertRow();
    tr.className = r.changed ? 'changed' : 'same';
    tr.insertCell().textContent = r.label;
    const old = tr.insertCell();
    old.className = 'old';
    old.textContent = r.before;
    const arrow = tr.insertCell();
    arrow.className = 'arrow';
    arrow.textContent = '→';
    const neu = tr.insertCell();
    neu.className = 'new';
    neu.textContent = r.changed ? r.after : 'sem mudança';
  }

  // alerta quando a importação apaga ou troca algo que já estava preenchido
  const alert = $('preview-alert');
  alert.innerHTML = '';
  const removedCount = diff.removals.reduce((a, r) => a + r.names.length, 0);
  if (diff.nameChange) {
    const strong = document.createElement('strong');
    strong.textContent = 'Esta ficha já é de outro personagem.';
    alert.append(strong, document.createElement('br'),
      `"${diff.nameChange.from}" será sobrescrito por "${diff.nameChange.to}".`);
  } else if (removedCount || diff.overwrites.length) {
    const strong = document.createElement('strong');
    strong.textContent = 'A importação apaga dados que já estão nesta ficha.';
    alert.append(strong, document.createElement('br'), 'Confira a lista abaixo antes de importar.');
  }
  alert.hidden = !alert.childNodes.length;

  // a mesma ficha do CRIS já foi importada em outra ficha da RPGpédia: importar aqui cria uma cópia
  const dup = $('preview-dup');
  const elsewhere = importsOf(state.history, state.cris.data.id).filter((e) => e.sheetId !== currentSheetId());
  dup.innerHTML = '';
  if (elsewhere.length) {
    const e = elsewhere[0];
    const a = document.createElement('a');
    a.href = e.sheetUrl;
    a.target = '_blank';
    a.textContent = e.sheetName || 'outra ficha';
    dup.append(`Esta ficha do CRIS já foi importada em `, a, ` (${fmtDate(e.at)})`,
      elsewhere.length > 1 ? ` e em mais ${elsewhere.length - 1}` : '', '. Importar aqui cria outra cópia na RPGpédia.');
  }
  dup.hidden = !elsewhere.length;

  const ul = $('removals');
  ul.innerHTML = '';
  for (const r of diff.removals) {
    const li = document.createElement('li');
    li.textContent = `${r.label} (${r.names.length}): ${r.names.join(', ')}`;
    ul.append(li);
  }
  if (diff.overwrites.length) {
    const li = document.createElement('li');
    li.textContent = `Textos substituídos: ${diff.overwrites.join(', ')}`;
    ul.append(li);
  }
  $('removals-count').textContent = removedCount + diff.overwrites.length;
  $('removals-box').hidden = !ul.childNodes.length;

  renderNotices(notices);
  $('preview').hidden = false;
  $('btn-apply').disabled = false;
}

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/**
 * Baixa as imagens do CRIS (a extensão tem permissão de host, então não depende de CORS) e envia
 * pelo uploader da RPGpédia. URLs já enviadas antes ficam em cache para não duplicar arquivos.
 * Devolve { results: {uploadId: url}, failures: [texto] }.
 */
async function uploadImages(uploads, sheetId) {
  const results = {};
  const failures = [];
  if (!uploads.length) return { results, failures };
  const { imageCache = {} } = await chrome.storage.local.get('imageCache');
  const files = [];
  for (const u of uploads) {
    const key = u.kind + '|' + u.sourceUrl;
    if (imageCache[key]) {
      results[u.id] = imageCache[key];
      continue;
    }
    try {
      const res = await fetch(u.sourceUrl);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      if (!/^image\//.test(blob.type)) throw new Error('o arquivo não é uma imagem');
      if (blob.size > MAX_IMAGE_BYTES) throw new Error('imagem grande demais');
      files.push({ id: u.id, kind: u.kind, dataUrl: await blobToDataUrl(blob), key });
    } catch (e) {
      failures.push(`${u.label}: não consegui baixar a imagem do CRIS (${e.message}).`);
    }
  }
  if (files.length) {
    await step(`Enviando ${files.length} imagem(ns) para a RPGpédia…`);
    const r = await runInPage('upload', { sheetId, files: files.map(({ id, kind, dataUrl }) => ({ id, kind, dataUrl })) });
    if (!r.ok) throw new Error(r.message);
    for (const f of files) {
      if (r.results[f.id]) {
        results[f.id] = r.results[f.id];
        imageCache[f.key] = r.results[f.id];
      } else {
        const u = uploads.find((x) => x.id === f.id);
        failures.push(`${u.label}: o envio para a RPGpédia falhou (${r.errors[f.id] || 'erro desconhecido'}).`);
      }
    }
    await chrome.storage.local.set({ imageCache });
  }
  return { results, failures };
}

async function addBackup(sheet, reason) {
  const { backups = [] } = await chrome.storage.local.get('backups');
  backups.unshift({ id: crypto.randomUUID(), sheetId: sheet.id, name: sheet.characterName, reason, savedAt: new Date().toISOString(), sheet });
  await chrome.storage.local.set({ backups: backups.slice(0, MAX_BACKUPS) });
}

// ------------------------------------------------------------------ andamento e último resultado
// O fluxo roda dentro do popup: se ele fechar no meio, o processo para. Por isso cada etapa é gravada
// em `lastImport`, e o popup mostra o resultado (ou onde parou) quando abrir de novo.

/** Trava os controles e mostra o aviso para não fechar o popup. */
function setBusy(busy) {
  state.busy = busy;
  $('busy-note').hidden = !busy;
  renderStored(); // botões de remover ficam travados durante a importação
  for (const el of document.querySelectorAll('#options input, #backups button, #cris-link, #btn-fetch, #file-input, #library-select')) {
    el.disabled = busy || (el.closest('#backups') ? !state.target : false);
  }
  $('btn-apply').disabled = busy || !state.preview;
  updatePreviewAvailability();
}

async function recordImport(fields) {
  state.lastImport = Object.assign({}, state.lastImport, fields);
  await chrome.storage.local.set({ lastImport: state.lastImport });
}

async function step(msg) {
  setStatus(msg);
  await recordImport({ step: msg });
}

async function finishImport(status, message) {
  await recordImport({ status, message, finishedAt: new Date().toISOString() });
  setStatus(message, status === 'warning' ? '' : status);
  // o cartão "Última importação" só aparece quando o popup abrir de novo; agora a mensagem já está no status
}

async function renderLastImport() {
  const box = $('last-import');
  const { lastImport } = await chrome.storage.local.get('lastImport');
  const urlId = (RPG_SHEET_RE.exec((state.tab && state.tab.url) || '') || [])[1];
  const sheetId = state.target ? state.target.sheetId : urlId;
  if (!lastImport || state.busy || (lastImport.sheetId !== sheetId && lastImport.sheetId !== urlId)) {
    box.hidden = true;
    return;
  }
  const L = lastImport;
  const when = document.createElement('span');
  when.className = 'when';
  box.innerHTML = '';
  box.className = 'card last-import';
  if (L.status === 'running') {
    // nada roda fora do popup: "em andamento" ao abrir de novo quer dizer que ele foi fechado no meio
    when.textContent = `Importação interrompida · ${fmtDate(L.startedAt)}`;
    box.classList.add('error');
    box.append(when,
      `A janela da extensão foi fechada durante a etapa: "${L.step || 'início'}".\n` +
      'Confira a ficha. Se algo ficou errado, use "Restaurar" no backup "antes de importar" logo abaixo, ou importe de novo.');
  } else {
    when.textContent = `Última importação · ${fmtDate(L.finishedAt || L.startedAt)} · ${L.crisName || ''}`;
    if (L.status === 'ok' || L.status === 'error') box.classList.add(L.status);
    box.append(when, L.message || '');
  }
  box.hidden = false;
}

/**
 * Núcleo da importação numa ficha já aberta na aba (state.tab): imagens, saveSheet, histórico,
 * recarregar e conferir. `p` = { patch, uploads, sheetId }. Com `backupSheet`, guarda um backup antes.
 * Devolve { status: 'ok'|'warning'|'error', message }; lança erro se nada foi conferido.
 */
async function executeImport(crisData, p, { backupSheet = null } = {}) {
  const crisName = crisData.name || 'ficha do CRIS';
  await recordImport({ sheetId: p.sheetId, crisName, status: 'running', step: '', message: '', startedAt: new Date().toISOString(), finishedAt: null });
  if (backupSheet) {
    await step('Salvando backup da ficha atual…');
    await addBackup(backupSheet, 'antes de importar ' + crisName);
  }

  let patch = p.patch;
  let imageWarnings = [];
  if (p.uploads && p.uploads.length) {
    await step('Baixando imagens do CRIS…');
    const { results, failures } = await uploadImages(p.uploads, p.sheetId);
    const resolved = resolveImageUploads(p.patch, p.uploads, results);
    patch = resolved.patch;
    imageWarnings = failures.length ? failures : resolved.warnings;
  }

  await step('Gravando na RPGpédia…');
  const r = await runInPage('apply', { sheetId: p.sheetId, patch });
  if (!r.ok) throw new Error(r.message);
  // gravou: a partir daqui esta ficha da RPGpédia contém esta ficha do CRIS
  await saveHistory(recordImportInto(state.history, crisData.id, {
    sheetId: p.sheetId,
    sheetUrl: state.tab.url,
    sheetName: patch.characterName || crisName,
    at: new Date().toISOString(),
  }));

  await step('Recarregando a página para conferir…');
  const done = waitTabComplete(state.tab.id);
  await chrome.tabs.reload(state.tab.id);
  await done;
  const after = await runInPage('probe');
  if (!after.ok) throw new Error('Gravado, mas não consegui reler a ficha: ' + after.message);
  const problems = verifyImport(patch, after.sheet);
  state.target = after;
  if (problems.length) {
    return { status: 'error', message: 'Gravado, mas estes campos não bateram após recarregar:\n' + problems.map((x) => '• ' + x.campo).join('\n') + '\nUse "Restaurar" se quiser desfazer.' };
  }
  if (imageWarnings.length) {
    return { status: 'warning', message: 'Importação concluída e conferida após recarregar.\n\nImagens:\n' + imageWarnings.map((w) => '• ' + w).join('\n') };
  }
  return { status: 'ok', message: 'Importação concluída e conferida após recarregar.' };
}

async function onApply() {
  const p = state.preview;
  if (!p || state.busy) return;
  setBusy(true);
  $('last-import').hidden = true;
  try {
    const r = await executeImport(state.cris.data, p, { backupSheet: state.target.sheet });
    clearPreview();
    await finishImport(r.status, r.message);
  } catch (e) {
    await finishImport('error', e.message + '\nSe algo foi gravado, use "Restaurar" no backup mais recente.');
  } finally {
    setBusy(false);
    renderStored();
    await renderBackups();
  }
}

// ------------------------------------------------------------------ criar fichas novas na RPGpédia
// Cria a ficha com a função do próprio site (pageAction 'create'), abre a ficha nova na aba e importa nela.
// A ficha criada e ainda não importada fica em `pendingCreates` ({ [crisId]: sheetId }): se algo falhar ou o
// popup fechar no meio, a próxima tentativa reaproveita a mesma ficha em vez de criar outra em branco.

const sheetUrlOf = (id) => `https://rpgpedia.com/ficha/ordem-paranormal/${id}`;

async function navigateTo(url) {
  const done = waitTabComplete(state.tab.id);
  await chrome.tabs.update(state.tab.id, { url });
  await done;
  state.tab = await chrome.tabs.get(state.tab.id);
}

async function setPendingCreate(crisId, sheetId) {
  const { pendingCreates = {} } = await chrome.storage.local.get('pendingCreates');
  if (sheetId) pendingCreates[crisId] = sheetId;
  else delete pendingCreates[crisId];
  await chrome.storage.local.set({ pendingCreates });
}

/** Fichas guardadas que ainda não foram importadas em nenhuma ficha da RPGpédia, por nome. */
function pendingEntries() {
  return libraryEntries().filter((e) => !importsOf(state.history, e.data.id).length);
}

/** Cria (ou reaproveita) uma ficha nova e importa `entry` nela. Devolve { status, message, sheetId }. */
async function createAndImport(entry, prefix = '', options = readOptions()) {
  const crisData = entry.data;
  const name = crisData.name || 'ficha do CRIS';
  const { pendingCreates = {} } = await chrome.storage.local.get('pendingCreates');
  let sheetId = pendingCreates[crisData.id] || null;
  const reused = !!sheetId;
  if (!sheetId) {
    setStatus(`${prefix}Criando ficha na RPGpédia para "${name}"…`);
    const r = await runInPage('create');
    if (!r.ok) throw new Error(r.message);
    sheetId = r.sheetId;
    await setPendingCreate(crisData.id, sheetId);
  }

  setStatus(`${prefix}Abrindo a ficha nova de "${name}"…`);
  await navigateTo(sheetUrlOf(sheetId));
  const target = await runInPage('probe');
  if (!target.ok || !target.isOwner) {
    if (reused) await setPendingCreate(crisData.id, null); // a ficha guardada sumiu ou não é mais acessível
    throw new Error(`Não consegui abrir a ficha criada para "${name}": ${target.ok ? 'ela não pertence à conta logada' : target.message}` +
      (reused ? '\nTente de novo: uma ficha nova será criada.' : ''));
  }
  state.target = target;

  // ficha nova está em branco: sempre substitui as listas, qualquer que seja o modo escolhido
  const result = crisToRpgpedia(crisData, target.sheet, { ...options, listMode: 'replace' });
  const res = await executeImport(crisData, { ...result, sheetId: target.sheetId });
  await setPendingCreate(crisData.id, null);
  return { ...res, sheetId: target.sheetId };
}

function renderCreateResults(results) {
  const ul = $('create-results');
  ul.innerHTML = '';
  for (const r of results) {
    const li = document.createElement('li');
    li.className = r.status;
    li.append(r.status === 'error' ? '✗ ' : '✓ ');
    if (r.sheetId) {
      const a = document.createElement('a');
      a.href = sheetUrlOf(r.sheetId);
      a.target = '_blank';
      a.textContent = r.name;
      li.append(a);
    } else {
      li.append(r.name);
    }
    if (r.status !== 'ok') li.title = r.message;
    if (r.status === 'error') li.append(` — ${r.message.split('\n')[0]}`);
    else if (r.status === 'warning') li.append(' — com avisos de imagem');
    ul.append(li);
  }
  ul.hidden = !results.length;
}

/** Depois de criar, a aba está numa ficha: mostra a seção de importação dela. */
async function showCurrentSheet() {
  $('other').hidden = true;
  placeOptions(false);
  $('rpg').hidden = false;
  try {
    await probeTarget();
  } catch (e) { /* o status já tem o resultado da criação */ }
}

async function onCreateOne() {
  if (!state.cris || state.busy) return;
  setBusy(true);
  $('last-import').hidden = true;
  const name = state.cris.data.name || 'ficha do CRIS';
  let res = null;
  try {
    res = await createAndImport(state.cris);
    await finishImport(res.status, `Ficha nova criada para "${name}".\n${res.message}`);
    renderCreateResults([{ name, ...res }]);
  } catch (e) {
    await finishImport('error', e.message);
    renderCreateResults([{ name, status: 'error', message: e.message }]);
  } finally {
    setBusy(false);
    if (res) await showCurrentSheet();
    setStatus(state.lastImport.message, state.lastImport.status === 'warning' ? '' : state.lastImport.status);
  }
}

async function onCreateBatch(ev) {
  const list = pendingEntries();
  if (!list.length || state.busy || !confirmClick(ev.currentTarget, `Criar ${list.length} ficha(s)?`)) return;
  // opções fixadas no início: todas as fichas do lote são importadas do mesmo jeito
  const options = readOptions();
  setBusy(true);
  $('last-import').hidden = true;
  const results = [];
  let stopped = null;
  for (let i = 0; i < list.length; i++) {
    const name = list[i].data.name || 'ficha do CRIS';
    try {
      const res = await createAndImport(list[i], `(${i + 1}/${list.length}) `, options);
      results.push({ name, ...res });
    } catch (e) {
      // para no primeiro erro: costuma ser login/sessão ou mudança no site, e repetiria em todas
      results.push({ name, status: 'error', message: e.message });
      stopped = e.message;
      break;
    }
    renderCreateResults(results);
  }
  renderCreateResults(results);
  const ok = results.filter((r) => r.status !== 'error').length;
  const left = list.length - ok;
  const msg = `${ok} de ${list.length} ficha(s) criada(s) e importada(s).` +
    (stopped ? `\nParou em "${results[results.length - 1].name}": ${stopped}\nClique de novo para continuar com as ${left} restante(s); a ficha já criada é reaproveitada.` : '');
  await finishImport(stopped ? 'error' : results.some((r) => r.status === 'warning') ? 'warning' : 'ok', msg);
  setBusy(false);
  if (ok) await showCurrentSheet();
  setStatus(msg, stopped ? 'error' : 'ok');
}

async function renderBackups() {
  const ul = $('backups');
  const { backups = [] } = await chrome.storage.local.get('backups');
  const sheetId = state.target ? state.target.sheetId : null;
  const mine = backups.filter((b) => !sheetId || b.sheetId === sheetId);
  ul.innerHTML = '';
  if (!mine.length) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = 'Nenhum backup.';
    ul.append(li);
    return;
  }
  for (const b of mine) {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = `${fmtDate(b.savedAt)} · ${b.name}`;
    label.title = b.reason;
    const btn = document.createElement('button');
    btn.className = 'small';
    btn.textContent = 'Restaurar';
    btn.disabled = state.busy || !state.target;
    btn.addEventListener('click', () => onRestore(b, btn));
    li.append(label, btn);
    ul.append(li);
  }
}

async function onRestore(backup, btn) {
  if (!confirmClick(btn)) return;
  setBusy(true);
  try {
    setStatus('Salvando backup do estado atual antes de restaurar…');
    await addBackup(state.target.sheet, 'antes de restaurar backup de ' + fmtDate(backup.savedAt));
    setStatus('Restaurando…');
    const r = await runInPage('restore', { sheetId: state.target.sheetId, sheet: backup.sheet });
    if (!r.ok) throw new Error(r.message);
    await saveHistory(forgetSheet(state.history, state.target.sheetId));
    const done = waitTabComplete(state.tab.id);
    await chrome.tabs.reload(state.tab.id);
    await done;
    state.busy = false; // probeTarget precisa ver o estado livre para reabilitar os botões
    await probeTarget();
    setStatus(`Ficha restaurada para ${fmtDate(backup.savedAt)}.`, 'ok');
  } catch (e) {
    setStatus('Erro ao restaurar: ' + e.message, 'error');
  } finally {
    setBusy(false);
    renderStored();
    await renderBackups();
  }
}

// ------------------------------------------------------------------ início

async function init() {
  [state.tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = (state.tab && state.tab.url) || '';
  await loadStoredExport();

  $('btn-export').addEventListener('click', onExport);
  $('btn-download').addEventListener('click', onDownload);
  $('file-input').addEventListener('change', onFile);
  $('btn-preview').addEventListener('click', onPreview);
  $('btn-apply').addEventListener('click', onApply);
  $('cris-link-form').addEventListener('submit', onFetchLink);
  $('library-select').addEventListener('change', onLibrarySelect);
  $('btn-remove').addEventListener('click', onRemoveActive);
  $('btn-remove-imported').addEventListener('click', onRemoveImported);
  $('btn-remove-all').addEventListener('click', onRemoveAll);
  $('btn-create-one').addEventListener('click', onCreateOne);
  $('btn-create-batch').addEventListener('click', onCreateBatch);
  $('btn-mine-refresh').addEventListener('click', loadMine);
  $('btn-mine-export').addEventListener('click', onMineExport);
  $('btn-mine-backup').addEventListener('click', onMineBackup);
  $('mine-all').addEventListener('change', (ev) => {
    for (const el of document.querySelectorAll('#mine-list input')) el.checked = ev.target.checked;
    updateMineActions();
  });
  for (const el of document.querySelectorAll('#options input')) el.addEventListener('change', onOptionsChange);
  await loadOptions();

  if (CRIS_ORIGIN_RE.test(url)) {
    $('cris').hidden = !crisIdFromUrl(url);
    $('mine').hidden = false;
    await loadMine();
  } else if (RPG_SHEET_RE.test(url) && !/\/novo-agente\b/.test(url)) {
    $('rpg').hidden = false;
    $('cris-link-form').hidden = false;
    $('create').hidden = false; // recolhido: o principal aqui é importar nesta ficha
    updatePreviewAvailability();
    await renderLastImport();
    try {
      await probeTarget();
    } catch (e) {
      setStatus(e.message, 'error');
    }
  } else if (RPG_ORIGIN_RE.test(url)) {
    // outra página da RPGpédia: dá para criar fichas novas daqui
    $('cris-link-form').hidden = false;
    placeOptions(true);
    $('create').hidden = false;
    $('create').open = true;
  } else {
    $('other').hidden = false;
  }
}

init();
