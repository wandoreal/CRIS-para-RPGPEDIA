// Tabelas fixas usadas na conversão CRIS -> RPGpédia.
// Valores conferidos no bundle da RPGpédia em 2026-12 (ver README, "Como reinvestigar").

/** Normaliza para comparação: sem acento, minúsculo, só letras e números. */
export function norm(s) {
  return String(s == null ? '' : s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Slug com hífen, no formato dos ids de origem da RPGpédia ("Agente de Saúde" -> "agente-de-saude"). */
export function slugify(s) {
  return String(s == null ? '' : s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** CRIS attributes.* -> RPGpédia atributos.* */
export const ATTR_KEYS = { str: 'for', dex: 'agi', int: 'int', pre: 'pre', con: 'vig' };

/** Nome/sigla de atributo (como o CRIS escreve em damageAttribute / skills[].attribute) -> chave RPGpédia. */
export const ATTR_BY_NAME = {
  forca: 'for', for: 'for', str: 'for',
  agilidade: 'agi', agi: 'agi', dex: 'agi',
  intelecto: 'int', int: 'int',
  presenca: 'pre', pre: 'pre',
  vigor: 'vig', vig: 'vig', con: 'vig',
};

/**
 * Estatísticas por classe, como no catálogo da RPGpédia (classe.stats).
 * [inicial, porNivel]; os atributos somados são vig (PV) e pre (PE/PD); SAN não soma atributo.
 */
export const CLASS_STATS = {
  combatente: { pv: [20, 4], pe: [2, 2], san: [12, 3], pd: [6, 3] },
  especialista: { pv: [16, 3], pe: [3, 3], san: [16, 4], pd: [8, 4] },
  ocultista: { pv: [12, 2], pe: [4, 4], san: [20, 5], pd: [10, 5] },
  // Sobrevivendo ao Horror: por nível não soma atributo.
  sobrevivente: { pv: [8, 2], pe: [2, 1], san: [8, 2], pd: [4, 2], noLevelAttr: true },
  mundano: { pv: [8, 2], pe: [1, 2], san: [8, 2], pd: [4, 2] },
};

/** Réplica de `baseProgression(classe)` da RPGpédia. */
export function baseProgression(classId) {
  const c = CLASS_STATS[classId];
  if (!c) return null;
  const lvlAttr = (a) => (c.noLevelAttr ? null : a);
  return {
    vidaBase: c.pv[0], vidaBaseAtributo: 'vig', vidaPorNivel: c.pv[1], vidaPorPatente: c.pv[1],
    vidaPorNivelAtributo: lvlAttr('vig'), vidaOutros: 0,
    sanidadeBase: c.san[0], sanidadePorNivel: c.san[1], sanidadeOutros: 0,
    esforcoBase: c.pe[0], esforcoBaseAtributo: 'pre', esforcoPorNivel: c.pe[1],
    esforcoPorNivelAtributo: lvlAttr('pre'), esforcoOutros: 0,
    determinacaoBase: c.pd[0], determinacaoBaseAtributo: 'pre', determinacaoPorNivel: c.pd[1],
    determinacaoPorPatente: c.pd[1], determinacaoPorNivelAtributo: lvlAttr('pre'), determinacaoOutros: 0,
  };
}

/**
 * Réplica de `getMaxStat(stat)` da RPGpédia:
 * base + atributoBase + (nivel - 1) * (porNivel + atributoPorNivel) + outros.
 * (com rules.patentsEvolution, usa porPatente em vez de porNivel+atributo para vida/determinação)
 */
export function maxStat(sheet, stat) {
  const p = sheet.progression || {};
  const attr = (key) => {
    if (stat === 'sanidade') return 0;
    const a = p[key];
    return a == null ? 0 : Number((sheet.atributos || {})[a]) || 0;
  };
  const base = Number(p[stat + 'Base']) || 0;
  const baseAttr = attr(stat + 'BaseAtributo');
  const perLevel = Number(p[stat + 'PorNivel']) || 0;
  const perPatent = stat === 'vida' || stat === 'determinacao' ? p[stat + 'PorPatente'] : null;
  const perLevelAttr = attr(stat + 'PorNivelAtributo');
  const others = Number(p[stat + 'Outros']) || 0;
  const level = sheet.classe === 'sobrevivente' ? sheet.sobreviventeLevel : sheet.level;
  const usePatent = sheet.rules && sheet.rules.patentsEvolution && perPatent != null;
  return base + baseAttr + ((Number(level) || 0) - 1) * (usePatent ? Number(perPatent) : perLevel + perLevelAttr) + others;
}

export const CLASSES = ['combatente', 'especialista', 'ocultista', 'sobrevivente', 'mundano'];

/** Origens aceitas pela RPGpédia (livro base + Sobrevivendo ao Horror). [id, nome] */
export const ORIGENS = [
  ['academico', 'Acadêmico'], ['agente-de-saude', 'Agente de Saúde'], ['amnesico', 'Amnésico'],
  ['artista', 'Artista'], ['atleta', 'Atleta'], ['chef', 'Chef'], ['criminoso', 'Criminoso'],
  ['cultista-arrependido', 'Cultista Arrependido'], ['desgarrado', 'Desgarrado'], ['engenheiro', 'Engenheiro'],
  ['executivo', 'Executivo'], ['investigador', 'Investigador'], ['lutador', 'Lutador'], ['magnata', 'Magnata'],
  ['mercenario', 'Mercenário'], ['militar', 'Militar'], ['operario', 'Operário'], ['policial', 'Policial'],
  ['religioso', 'Religioso'], ['servidor-publico', 'Servidor Público'],
  ['teorico-da-conspiracao', 'Teórico da Conspiração'], ['ti', 'T.I'], ['trabalhador-rural', 'Trabalhador Rural'],
  ['trambiqueiro', 'Trambiqueiro'], ['universitario', 'Universitário'], ['vitima', 'Vítima'],
  ['amigo-dos-animais', 'Amigo dos Animais'], ['astronauta', 'Astronauta'], ['chef-do-outro-lado', 'Chef do Outro Lado'],
  ['colegial', 'Colegial'], ['cosplayer', 'Cosplayer'], ['diplomata', 'Diplomata'], ['explorador', 'Explorador'],
  ['experimento', 'Experimento'], ['fanatico-por-criaturas', 'Fanático por Criaturas'], ['fotografo', 'Fotógrafo'],
  ['inventor-paranormal', 'Inventor Paranormal'], ['jovem-místico', 'Jovem Místico'],
  ['legista-do-turno-da-noite', 'Legista do Turno da Noite'], ['mateiro', 'Mateiro'], ['mergulhador', 'Mergulhador'],
  ['motorista', 'Motorista'], ['nerd-entusiasta', 'Nerd Entusiasta'], ['psicologo', 'Psicólogo'],
  ['profetizado', 'Profetizado'], ['reporter-investigativo', 'Repórter Investigativo'],
];

/** Patentes da RPGpédia: id, rótulo e limite de itens que a própria patente dá. */
export const PATENTES = [
  { id: 'semPatente', label: 'Sem Patente', limitItems: { i: 1, ii: 0, iii: 0, iv: 0 } },
  { id: 'recruta', label: 'Recruta', limitItems: { i: 2, ii: 0, iii: 0, iv: 0 } },
  { id: 'operador', label: 'Operador', limitItems: { i: 3, ii: 1, iii: 0, iv: 0 } },
  { id: 'agenteEspecial', label: 'Agente Especial', limitItems: { i: 3, ii: 2, iii: 1, iv: 0 } },
  { id: 'oficialDeOperacoes', label: 'Oficial de Operações', limitItems: { i: 3, ii: 3, iii: 2, iv: 1 } },
  { id: 'agenteDeElite', label: 'Agente de Elite', limitItems: { i: 3, ii: 3, iii: 3, iv: 2 } },
];

/** Categoria do CRIS ("0", "I"... "IV") -> número. */
export const CATEGORY = { '0': 0, I: 1, II: 2, III: 3, IV: 4 };

/** CRIS inventory[].type -> RPGpédia weaponType[] */
export const WEAPON_TYPE = {
  corpoacorpo: 'Corpo a Corpo',
  armadedisparo: 'Disparo', disparo: 'Disparo',
  armadefogo: 'Fogo', fogo: 'Fogo',
  arremesso: 'Arremesso', armadearremesso: 'Arremesso',
};

/** CRIS proficiencie -> RPGpédia proficiency */
export const PROFICIENCY = {
  armassimples: 'Simples', armastaticas: 'Táticas', armaspesadas: 'Pesadas',
};

/** CRIS tag (itens gerais) -> RPGpédia generalEquipmentType */
export const GENERAL_TYPE = {
  acessorios: 'Acessório', explosivos: 'Explosivo', itensoperacionais: 'Item Operacional',
  itensparanormais: 'Paranormal',
};

export const RITUAL_ELEMENTS = ['sangue', 'morte', 'conhecimento', 'energia', 'medo'];

export const CUSTOM_ICON = '/images/kits/ordem-paranormal/inventory/op-icon-misterio-custom.png';
