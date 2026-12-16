// Histórico de importações: qual ficha do CRIS está em qual ficha da RPGpédia.
// Funções puras sobre `importHistory` (guardado em chrome.storage.local):
//   { [crisId]: [{ sheetId, sheetUrl, sheetName, at }] }   (mais recente primeiro)
//
// Uma ficha da RPGpédia contém um personagem só: importar outra ficha do CRIS nela tira a marcação anterior,
// e restaurar um backup tira a marcação da ficha (não dá para saber o que o backup continha).

const copy = (h) => Object.fromEntries(Object.entries(h || {}).map(([k, v]) => [k, (v || []).slice()]));

/** Tira `sheetId` de todas as fichas do CRIS. */
export function forgetSheet(history, sheetId) {
  const next = copy(history);
  for (const k of Object.keys(next)) {
    next[k] = next[k].filter((e) => e.sheetId !== sheetId);
    if (!next[k].length) delete next[k];
  }
  return next;
}

/** Marca que `crisId` foi importada em `entry.sheetId`. */
export function recordImportInto(history, crisId, entry) {
  const next = forgetSheet(history, entry.sheetId);
  next[crisId] = [entry].concat(next[crisId] || []);
  return next;
}

/** Fichas da RPGpédia que receberam `crisId`, da mais recente para a mais antiga. */
export function importsOf(history, crisId) {
  return ((history || {})[crisId] || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/** Id da ficha do CRIS que está hoje na ficha `sheetId` da RPGpédia, ou null. */
export function crisIdInSheet(history, sheetId) {
  for (const [crisId, list] of Object.entries(history || {})) {
    if ((list || []).some((e) => e.sheetId === sheetId)) return crisId;
  }
  return null;
}
