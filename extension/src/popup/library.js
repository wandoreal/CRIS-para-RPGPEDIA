// Fichas do CRIS guardadas na extensão (`crisLibrary`: { [crisId]: { data, sourceUrl, exportedAt } }).
// Funções puras: não alteram os argumentos.

import { importsOf } from './importHistory.js';

const byName = (a, b) => String(a.data.name || '').localeCompare(String(b.data.name || ''), 'pt-BR');

/** Biblioteca sem as fichas `ids`. */
export function removeFromLibrary(library, ids) {
  const drop = new Set(ids);
  return Object.fromEntries(Object.entries(library || {}).filter(([id]) => !drop.has(id)));
}

/** Ids das fichas guardadas que já foram importadas em alguma ficha da RPGpédia. */
export function importedIds(library, history) {
  return Object.keys(library || {}).filter((id) => importsOf(history, id).length);
}

/**
 * Próxima ficha a deixar escolhida depois de remover a atual: a primeira (por nome) que ainda
 * não foi importada; se todas já foram, a primeira por nome; null se a biblioteca ficou vazia.
 */
export function nextActive(library, history) {
  const entries = Object.values(library || {}).sort(byName);
  return entries.find((e) => !importsOf(history, e.data.id).length) || entries[0] || null;
}
