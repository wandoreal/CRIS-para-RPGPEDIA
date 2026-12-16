// Compara a ficha relida (depois de recarregar a página) com o patch aplicado.
// Devolve a lista de divergências em campos-chave; lista vazia = importação confirmada.

const names = (list) => (list || []).map((x) => (x.ataquePrincipal ? x.ataquePrincipal.name : x.name));
// O Firestore não preserva a ordem das chaves de um map, então a comparação ignora a ordem.
function stable(v) {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') {
    return Object.keys(v).sort().reduce((o, k) => {
      o[k] = stable(v[k]);
      return o;
    }, {});
  }
  return v;
}
const same = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

export function verifyImport(patch, after) {
  const problems = [];
  const check = (label, expected, actual) => {
    if (!same(expected, actual)) problems.push({ campo: label, esperado: expected, encontrado: actual });
  };
  for (const k of ['characterName', 'playerName', 'classe', 'origem', 'patent', 'level', 'nexValue']) {
    if (k in patch) check(k, patch[k], after[k]);
  }
  if (patch.atributos) check('atributos', patch.atributos, after.atributos);
  if (patch.progression) check('progression', patch.progression, after.progression);
  if (patch.pericias) {
    const t = (l) => Object.fromEntries((l || []).map((p) => [p.id, p.trainingLevel]));
    check('pericias.trainingLevel', t(patch.pericias), t(after.pericias));
  }
  for (const k of ['habilidades', 'rituais', 'inventario', 'ataques']) {
    if (patch[k]) check(k, names(patch[k]), names(after[k]));
  }
  if (patch.investigation) check('investigation', names(patch.investigation.map((p) => ({ name: p.title }))), names((after.investigation || []).map((p) => ({ name: p.title }))));
  return problems;
}
