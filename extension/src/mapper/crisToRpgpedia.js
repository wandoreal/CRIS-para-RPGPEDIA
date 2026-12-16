// Função pura: (fichaCRIS, fichaRPGpédiaAtual, opções) => { patch, warnings, notices, summary }
//
// `notices` são os avisos com prioridade ({ level, text }); `warnings` traz só os textos, na mesma ordem.
//   acao   = precisa de ação: a ficha fica incompleta ou errada até a pessoa conferir/corrigir
//   ajuste = ajuste automático: a extensão mudou um valor para bater com o CRIS
//   info   = informativo: nada a fazer
//
// `patch` contém só chaves de primeiro nível de `sheet` que devem ser substituídas. Cada valor já vem
// mesclado com o que existia na ficha atual (campos que o CRIS não tem são preservados), então o
// importador só precisa fazer `store.sheet[k] = patch[k]` e chamar `saveSheet()`.

import {
  norm, slugify, ATTR_KEYS, ATTR_BY_NAME, CLASSES, baseProgression, maxStat, ORIGENS, PATENTES,
  CATEGORY, WEAPON_TYPE, PROFICIENCY, GENERAL_TYPE, RITUAL_ELEMENTS, CUSTOM_ICON,
} from './tables.js';
import { htmlToText } from './text.js';

export const DEFAULT_OPTIONS = {
  listMode: 'replace', // 'replace' | 'append' para habilidades, rituais, inventário e ataques
  keepUnarmedAttack: true, // mantém o "Ataque Desarmado" da ficha atual ao substituir ataques
  matchCrisTotals: true, // ajusta *Outros da progressão para PV/SAN/PE/PD máximos iguais aos do CRIS
  matchCrisDefense: true, // ajusta bônus de defesa/esquiva/bloqueio para os valores mostrados no CRIS
  uploadImages: true, // envia retrato e imagens próprias de itens/rituais ao servidor da RPGpédia (o CRIS vai fechar)
  copyDescriptions: false, // copia as descrições de habilidades, rituais e itens (podem conter texto oficial do livro)
};

const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const str = (v) => (v == null ? '' : String(v));
const nonZeroStr = (v) => (v == null || v === '' || String(v).trim() === '0' ? '' : String(v));

const CRIS_ORIGIN = 'https://crisordemparanormal.com';

/** URL absoluta de uma imagem do CRIS ("/img/rituals/x.webp" -> https://crisordemparanormal.com/img/rituals/x.webp). */
export function crisImageUrl(u) {
  const v = str(u).trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  if (v.startsWith('/')) return CRIS_ORIGIN + v;
  return '';
}

/**
 * Imagem enviada por uma pessoa ao CRIS. As hospedadas no próprio site (/img/...) são arte oficial:
 * nunca são copiadas para a RPGpédia.
 */
export function ownImageUrl(u) {
  const url = crisImageUrl(u);
  return /^https?:\/\/(www\.)?crisordemparanormal\.com(?=[/:?#]|$)/i.test(url) ? '' : url;
}

function defaultUuid() {
  return globalThis.crypto.randomUUID();
}

/** Parte numérica de um bônus em texto ("+2", "1d4+3" -> 3), como a RPGpédia faz em perícias. */
function flatBonus(v) {
  const parts = String(v == null ? '' : v).replace(/\s/g, '').match(/-?\d*d?\d+/g) || [];
  return parts.filter((p) => !p.includes('d')).reduce((a, p) => a + Number(p), 0);
}

function flatResultBonus(sheet) {
  const m = sheet.modificadorDePericias || {};
  let total = flatBonus(m.valorBonus);
  for (const macro of m.macros || []) if (macro.isEnabled) total += flatBonus(macro.valorBonus);
  return total;
}

function skillTotal(sheet, pericias, id) {
  const p = pericias.find((x) => x.id === id);
  if (!p) return 0;
  return flatResultBonus(sheet) + num(p.trainingLevel) + flatBonus(p.bonus);
}

function parseNex(nex) {
  const m = /(\d+)/.exec(str(nex));
  return m ? Math.max(0, Math.min(99, Number(m[1]))) : 0;
}

/** NEX -> nível da RPGpédia (a tela mostra NEX = min(99, nível * 5)). */
export function levelFromNex(nex) {
  if (nex >= 99) return 20;
  return Math.max(1, Math.min(20, Math.round(nex / 5)));
}

function findByName(list, name, key = 'name') {
  const n = norm(name);
  if (!n) return null;
  return list.find((x) => norm(x[key]) === n) || null;
}

// ---------------------------------------------------------------- inventário

function crisItemType(it) {
  switch (it.itemType) {
    case 'weapon': return 'weapon';
    case 'protection': return 'protection';
    case 'ammunition': return 'ammunition';
    default: return 'general'; // misc, cursedItem e homebrew
  }
}

function mapInventoryItem(it, uuid, warn, uploads, describe) {
  const type = crisItemType(it);
  const out = {
    icon: CUSTOM_ICON,
    isCursed: false,
    type,
    id: uuid(),
    name: str(it.name),
    description: describe(it.description),
    load: num(it.slots),
    category: num(CATEGORY[str(it.category)]),
    modifiers: [],
  };

  if (type === 'weapon') {
    const wt = WEAPON_TYPE[norm(it.type)];
    out.damage = str(it.damage);
    out.criticalMargin = it.criticalRange != null ? Math.max(1, 21 - num(it.criticalRange, 20)) : 1;
    out.criticalMultiplier = num(it.criticalMult, 2);
    out.damageType = it.damageType ? String(it.damageType).split(/\s*,\s*/).filter(Boolean) : [];
    out.proficiency = PROFICIENCY[norm(it.proficiencie)] || str(it.proficiencie).replace(/^Armas\s+/i, '');
    out.handle = str(it.handling);
    out.weaponType = [wt || 'Corpo a Corpo'];
    if (it.range && it.range !== '-') out.range = str(it.range);
    if (it.ammunitionName) out.ammunitionType = str(it.ammunitionName);
    if (!wt) warn('acao', `Arma "${it.name}": tipo "${str(it.type)}" desconhecido; usei Corpo a Corpo.`);
  } else if (type === 'protection') {
    out.defense = num(it.defense);
    out.loadPenalty = 0;
    out.isEquiped = !!it.equipped;
    warn('acao', `Proteção "${it.name}": a penalidade de carga não é importada; preencha na ficha se houver.`);
  } else if (type === 'ammunition') {
    warn('acao', `Munição "${it.name}": a quantidade ou duração em cenas não é importada; preencha na ficha.`);
  } else if (type === 'general') {
    out.generalEquipmentType = GENERAL_TYPE[norm(it.tag)] || (it.itemType === 'cursedItem' ? 'Amaldiçoado' : str(it.tag) || 'Acessório');
    if (it.itemType === 'cursedItem') {
      out.isCursed = true;
      if (it.element) out.elements = [norm(it.element)];
    }
  }
  const pic = ownImageUrl(it.pictureURL);
  if (pic && uploads) {
    uploads.push({ id: uuid(), kind: 'item', sourceUrl: pic, label: `Item "${it.name}"`, target: { list: 'inventario', id: out.id, attackIds: [] } });
  }
  return out;
}

/** Mesma conversão que o botão "Enviar para o combate" da RPGpédia faz com uma arma do inventário. */
export function attackFromWeapon(w, uuid) {
  const melee = (w.weaponType || []).includes('Corpo a Corpo');
  const types = (w.weaponType || []).join(', ');
  return {
    id: uuid(),
    icon: w.icon || '',
    description: w.description || '',
    tipo: types,
    alcance: w.range || '',
    municao: w.ammunitionType || '',
    empunhadura: w.handle || '',
    tipoDeArma: types,
    ataquePrincipal: {
      id: uuid(),
      name: w.name,
      margem: w.criticalMargin,
      multiplicador: w.criticalMultiplier,
      pericia: melee ? 'luta' : 'pontaria',
      atributoAtaque: melee ? 'for' : 'agi',
      dadoBonusAtaque: 0,
      atributoDano: melee ? 'for' : null,
      danos: [{ id: uuid(), dano: w.damage, tipoDano: (w.damageType || []).join(',') }],
    },
    ataques: [],
    modifiers: [],
  };
}

function mapCrisAttack(a, pericias, uuid, warn) {
  const skill = findByName(pericias, a.skillUsed);
  const pericia = skill ? skill.id : 'luta';
  if (!skill && a.skillUsed) warn('acao', `Ataque "${a.name}": perícia "${a.skillUsed}" não encontrada; usei Luta.`);
  const melee = pericia === 'luta';
  const atributoAtaque = skill ? skill.atributo : 'for';
  const atributoDano = a.damageAttribute ? ATTR_BY_NAME[norm(a.damageAttribute)] || null : null;
  const danos = [{ id: uuid(), dano: str(a.damage), tipoDano: str(a.damageType) }];
  const extra = nonZeroStr(a.extraDamage);
  if (extra) danos.push({ id: uuid(), dano: extra, tipoDano: str(a.damageType) });
  const tipo = melee ? 'Corpo a Corpo' : 'Disparo';
  return {
    id: uuid(),
    icon: CUSTOM_ICON,
    description: '',
    tipo,
    alcance: a.range && a.range !== '-' ? str(a.range) : '',
    municao: '',
    empunhadura: '',
    tipoDeArma: tipo,
    ataquePrincipal: {
      id: uuid(),
      name: str(a.name),
      margem: Math.max(1, 21 - num(a.criticalRange, 20)),
      multiplicador: num(a.criticalMult, 2),
      pericia,
      atributoAtaque,
      bonusAtaque: nonZeroStr(a.attackBonus),
      dadoBonusAtaque: 0,
      atributoDano,
      danos,
    },
    ataques: [],
    modifiers: [],
  };
}

// ---------------------------------------------------------------- rituais

function mapRitual(r, uuid, warn, uploads, describe) {
  let elemento = norm(r.element);
  if (!RITUAL_ELEMENTS.includes(elemento)) {
    if (r.element) warn('acao', `Ritual "${r.name}": elemento "${r.element}" desconhecido; marcado como personalizado.`);
    elemento = 'custom';
  }
  const out = {
    id: uuid(),
    name: str(r.name),
    icon: '',
    description: describe(r.description),
    circulo: num(r.circle, 1),
    elemento,
    execucao: str(r.execution),
    duracao: str(r.duration),
    alcance: str(r.range),
  };
  if (r.target) out.alvo = str(r.target);
  if (r.area) out.area = str(r.area);
  if (r.effect) out.efeito = str(r.effect);
  if (r.save) out.resistencia = str(r.save);
  if (r.normalDice) out.rollNormal = str(r.normalDice);
  if (r.discenteDice) out.rollDiscente = str(r.discenteDice);
  if (r.verdadeiroDice) out.rollVerdadeiro = str(r.verdadeiroDice);
  const pic = ownImageUrl(r.pictureURL);
  if (pic && uploads) uploads.push({ id: uuid(), kind: 'ritual', sourceUrl: pic, label: `Ritual "${r.name}"`, target: { list: 'rituais', id: out.id } });
  return out;
}

// ---------------------------------------------------------------- principal

/**
 * @param {object} cris    documento characters/<id> do CRIS, já desembrulhado
 * @param {object} current `store.sheet` atual da RPGpédia (cópia simples)
 * @param {object} [opts]  ver DEFAULT_OPTIONS; aceita também `uuid` (gerador de ids)
 */
export function crisToRpgpedia(cris, current, opts = {}) {
  const o = Object.assign({}, DEFAULT_OPTIONS, opts);
  const uuid = o.uuid || defaultUuid;
  const notices = [];
  const warn = (level, text) => notices.push({ level, text });
  const uploads = o.uploadImages ? [] : null;
  const sheet = clone(current) || {};
  const patch = {};
  const set = (k, v) => {
    patch[k] = v;
    sheet[k] = v;
  };
  const append = o.listMode === 'append';
  let skippedDescriptions = 0;
  const describe = (html) => {
    const t = htmlToText(html);
    if (o.copyDescriptions || !t) return t;
    skippedDescriptions++;
    return '';
  };

  // --- identidade
  set('characterName', str(cris.name) || sheet.characterName);
  set('playerName', str(cris.player));
  set('prestigio', num(cris.prestigePoints));

  const patent = findByName(PATENTES, cris.patent, 'label');
  if (patent) set('patent', patent.id);
  else if (cris.patent) warn('acao', `Patente "${cris.patent}" não reconhecida; mantive a atual.`);

  const nex = parseNex(cris.nex);
  set('nexValue', nex);
  set('level', levelFromNex(nex));
  if (cris.isNexLevelOn) warn('acao', 'O CRIS usa a regra de nível por NEX ligada; a RPGpédia foi configurada só pelo NEX. Confira a regra "NEX e XP" nas configurações da ficha.');

  const classId = CLASSES.find((c) => c === norm(cris.className)) || CLASSES.find((c) => c === norm(cris.statsClass));
  if (classId) set('classe', classId);
  else warn('acao', `Classe "${cris.className}" não reconhecida; mantive a atual.`);

  const origem = findByName(ORIGENS.map(([id, name]) => ({ id, name })), cris.backgroundName);
  if (origem) set('origem', origem.id);
  else if (cris.backgroundName) {
    set('origem', slugify(cris.backgroundName));
    warn('acao', `Origem "${cris.backgroundName}" não está na lista da RPGpédia; gravei "${slugify(cris.backgroundName)}", que pode aparecer em branco.`);
  }
  warn('acao', sheet.trilha
    ? `O CRIS não guarda a trilha; a ficha mantém "${sheet.trilha}". Confira se é a trilha deste personagem.`
    : 'O CRIS não guarda a trilha; preencha o campo Trilha manualmente se houver.');

  // --- atributos
  const atributos = Object.assign({}, sheet.atributos);
  for (const [k, v] of Object.entries(ATTR_KEYS)) atributos[v] = num((cris.attributes || {})[k], num(atributos[v]));
  set('atributos', atributos);

  // --- regras
  const rules = Object.assign({}, sheet.rules);
  if (cris.isPdOn != null) rules.withoutSanity = !!cris.isPdOn;
  set('rules', rules);

  // --- progressão (os totais exibidos são recalculados pela RPGpédia a partir daqui)
  const progression = Object.assign({}, sheet.progression, classId ? baseProgression(classId) : {});
  set('progression', progression);
  const totals = {};
  const pairs = [['vida', 'maxPv', 'PV'], ['sanidade', 'maxSan', 'SAN'], ['esforco', 'maxPe', 'PE'], ['determinacao', 'maxPd', 'PD']];
  for (const [stat, crisKey, label] of pairs) {
    let total = maxStat(sheet, stat);
    if (o.matchCrisTotals && cris[crisKey] != null) {
      const diff = num(cris[crisKey]) - total;
      if (diff !== 0) {
        progression[stat + 'Outros'] = diff;
        total += diff;
        warn('ajuste', `${label} máximo no CRIS (${cris[crisKey]}) difere do cálculo da RPGpédia; ajuste de ${diff > 0 ? '+' : ''}${diff} em "outros".`);
      }
    }
    totals[stat] = total;
  }

  // --- status atuais
  const clamp = (v, max) => Math.max(0, Math.min(num(v, max), max));
  const stats = Object.assign({}, sheet.stats);
  stats.vidaTotal = totals.vida;
  stats.vidaAtual = clamp(cris.currentPv, totals.vida);
  stats.sanidadeTotal = totals.sanidade;
  stats.sanidadeAtual = clamp(cris.currentSan, totals.sanidade);
  stats.esforcoTotal = totals.esforco;
  stats.esforcoAtual = clamp(cris.currentPe, totals.esforco);
  if (num(cris.currentPe) > totals.esforco) warn('ajuste', `PE atual no CRIS (${cris.currentPe}) passa do máximo (${totals.esforco}); limitado ao máximo.`);
  stats.determinacaoTotal = totals.determinacao;
  stats.determinacaoAtual = clamp(cris.currentPd, totals.determinacao);
  if (Array.isArray(cris.deathMarks)) stats.marcadoresDeMorte = cris.deathMarks.slice(0, 3).map(Boolean);
  if (Array.isArray(cris.madnessMarks)) stats.marcadoresDeEnlouquecimento = cris.madnessMarks.slice(0, 3).map(Boolean);
  stats.isMorrendo = !!cris.deathMode;
  stats.isEnlouquecendo = !!cris.madnessMode;
  set('stats', stats);

  // --- perícias
  const skills = Array.isArray(cris.skills) ? cris.skills : [];
  const pericias = (sheet.pericias || []).map((p) => {
    const s = skills.find((x) => norm(x.name) === norm(p.name)) || skills.find((x) => norm(x.name) === norm(p.id));
    if (!s) return p;
    return Object.assign({}, p, { trainingLevel: num(s.trainingDegree), bonus: nonZeroStr(s.otherBonus) });
  });
  for (const s of skills) {
    if (!pericias.some((p) => norm(p.name) === norm(s.name) || norm(p.id) === norm(s.name))) {
      warn('acao', `Perícia "${s.name}" do CRIS não existe na RPGpédia; ignorada.`);
    }
  }
  set('pericias', pericias);
  set('proficiencias', str(cris.proficiencies));

  // --- habilidades (poderes)
  const powers = (cris.powers || []).map((p) => ({ id: uuid(), name: str(p.name), description: describe(p.description) }));
  if ((cris.powers || []).some((p) => p.hasAutomation)) warn('info', 'Automações de poderes do CRIS não têm equivalente e foram descartadas.');
  set('habilidades', append ? (sheet.habilidades || []).concat(powers) : powers);

  // --- rituais
  const rituals = (cris.rituals || []).map((r) => mapRitual(r, uuid, warn, uploads, describe));
  set('rituais', append ? (sheet.rituais || []).concat(rituals) : rituals);

  // --- inventário
  const items = (cris.inventory || []).map((it) => mapInventoryItem(it, uuid, warn, uploads, describe));
  if (skippedDescriptions) {
    warn('info', `${skippedDescriptions} descrição(ões) de habilidades, rituais e itens não foram copiadas; cole os textos na ficha ou ligue "Copiar descrições".`);
  }
  set('inventario', append ? (sheet.inventario || []).concat(items) : items);

  // limite de itens: na RPGpédia `limitItems` é somado ao limite da patente
  if (cris.itemsLimit) {
    const base = (findByName(PATENTES, cris.patent, 'label') || PATENTES[0]).limitItems;
    const extra = {};
    for (const k of ['i', 'ii', 'iii', 'iv']) extra[k] = Math.max(0, num(cris.itemsLimit[k.toUpperCase()]) - base[k]);
    set('limitItems', extra);
  }
  if (cris.maxLoad != null) {
    const forca = num(atributos.for);
    const baseLoad = forca > 0 ? forca * 5 : 2;
    set('cargaExtra', num(cris.maxLoad) - baseLoad);
  }

  // --- ataques: um por arma do inventário + ataques avulsos do CRIS
  const weaponAttacks = items.filter((i) => i.type === 'weapon').map((w) => {
    const atk = attackFromWeapon(w, uuid);
    const job = (uploads || []).find((u) => u.target.list === 'inventario' && u.target.id === w.id);
    if (job) job.target.attackIds.push(atk.id); // o ataque usa o mesmo ícone da arma
    return atk;
  });
  const weaponNames = new Set(items.filter((i) => i.type === 'weapon').map((w) => norm(w.name)));
  const crisAttacks = (cris.attacks || [])
    .filter((a) => !weaponNames.has(norm(a.name)))
    .map((a) => mapCrisAttack(a, pericias, uuid, warn));
  let ataques;
  if (append) ataques = (sheet.ataques || []).concat(weaponAttacks, crisAttacks);
  else {
    const kept = o.keepUnarmedAttack
      ? (sheet.ataques || []).filter((a) => a.ataquePrincipal && norm(a.ataquePrincipal.name) === 'ataquedesarmado')
      : [];
    ataques = kept.concat(weaponAttacks, crisAttacks);
  }
  set('ataques', ataques);

  // --- combate
  const combat = Object.assign({}, sheet.combatStats);
  combat.deslocamento = cris.movement != null ? String(cris.movement) : combat.deslocamento;
  combat.protecao = str(cris.currentProtection || combat.protecao);
  const resist = [];
  if (cris.resistances) resist.push(str(cris.resistances));
  for (const [k, v] of Object.entries(cris.resistencias || {})) if (v) resist.push(`${k} ${v}`);
  if ((cris.imunidades || []).length) resist.push('Imunidades: ' + cris.imunidades.join(', '));
  if ((cris.vulnerabilidades || []).length) resist.push('Vulnerabilidades: ' + cris.vulnerabilidades.join(', '));
  combat.resistencia = resist.join('; ');
  if (cris.peTurn != null) {
    combat.peTurnoTotal = num(cris.peTurn, combat.peTurnoTotal);
    combat.peTurnoAtual = combat.peTurnoTotal;
  }

  // Defesa na RPGpédia = 10 + AGI + proteções equipadas + defesaBonus
  const equippedProt = items.filter((i) => i.type === 'protection' && i.isEquiped).reduce((a, i) => a + num(i.defense), 0);
  combat.defesaBonus = num(cris.bonusDefense) + Math.max(0, num(cris.protectionDefense) - equippedProt);
  const defesa = 10 + num(atributos.agi) + equippedProt + combat.defesaBonus;
  if (o.matchCrisDefense) {
    // Bloqueio = Fortitude + bloqueio; Esquiva = Reflexos + esquiva + Defesa
    combat.bloqueio = cris.block != null ? num(cris.block) - skillTotal(sheet, pericias, 'fortitude') : 0;
    combat.esquiva = cris.evade != null ? num(cris.evade) - skillTotal(sheet, pericias, 'reflexos') - defesa : 0;
    if (combat.bloqueio !== 0) warn('ajuste', `Bloqueio do CRIS (${cris.block}) é diferente do cálculo da RPGpédia; bônus de ${combat.bloqueio > 0 ? '+' : ''}${combat.bloqueio} aplicado.`);
    if (combat.esquiva !== 0) warn('ajuste', `Esquiva do CRIS (${cris.evade}) é diferente do cálculo da RPGpédia; bônus de ${combat.esquiva > 0 ? '+' : ''}${combat.esquiva} aplicado.`);
  } else {
    combat.bloqueio = 0;
    combat.esquiva = 0;
  }
  set('combatStats', combat);

  // --- descrição
  const d = cris.description || {};
  const aboutMap = { aparencia: d.physical, personalidade: d.personal, objetivo: d.goal, historico: d.history };
  const about = Object.assign({}, sheet.about);
  for (const [k, v] of Object.entries(aboutMap)) about[k] = htmlToText(v);
  set('about', about);

  const investigation = clone(sheet.investigation) || [];
  let pessoal = investigation.find((p) => p.id === 'pessoal');
  if (!pessoal) {
    pessoal = {
      id: 'pessoal', title: 'Pessoal', readonlyTitles: true, fields: [
        { id: 'aparencia', title: 'Aparência', content: '', column: 0 },
        { id: 'personalidade', title: 'Personalidade', content: '', column: 1 },
        { id: 'objetivo', title: 'Objetivo', content: '', column: 1 },
        { id: 'historico', title: 'Histórico', content: '', column: 2 },
      ],
    };
    investigation.unshift(pessoal);
  }
  for (const f of pessoal.fields) if (Object.prototype.hasOwnProperty.call(about, f.id)) f.content = about[f.id];

  const notes = htmlToText(d.anotation);
  if (notes) {
    let page = investigation.find((p) => p.title === 'Anotações');
    if (!page) {
      page = { id: uuid(), title: 'Anotações', fields: [{ id: uuid(), title: 'Anotações', content: '', column: 0 }] };
      investigation.push(page);
    }
    page.fields[0].content = notes;
  }
  set('investigation', investigation);

  // --- imagens: nunca gravamos links do CRIS (o site vai fechar). Elas são enviadas ao servidor da RPGpédia
  // pelo uploader do próprio site e trocadas no patch por resolveImageUploads().
  const profile = ownImageUrl(cris.sheetPictureURL);
  if (uploads && profile) {
    uploads.push({ id: uuid(), kind: 'profile', sourceUrl: profile, label: 'Retrato', target: { key: 'profilePictureURL' } });
  }
  const alternatives = ['sheetPictureHurtURL', 'sheetPictureDyingURL', 'sheetPictureDisturbedURL', 'sheetPictureCrazyURL'].filter((k) => cris[k]);
  if (alternatives.length) {
    warn('info', `O CRIS tem ${alternatives.length} retrato(s) alternativo(s) (ferido, morrendo etc.); a RPGpédia só tem um retrato, então eles não foram importados.`);
  }

  const summary = {
    nome: patch.characterName,
    classe: patch.classe || sheet.classe,
    origem: patch.origem || sheet.origem,
    nex,
    nivel: patch.level,
    pv: totals.vida, san: totals.sanidade, pe: totals.esforco, pd: totals.determinacao,
    defesa,
    habilidades: patch.habilidades.length,
    rituais: patch.rituais.length,
    inventario: patch.inventario.length,
    ataques: patch.ataques.length,
    imagens: uploads ? uploads.length : 0,
  };
  return { patch, warnings: notices.map((n) => n.text), notices, summary, uploads: uploads || [] };
}

/**
 * Troca no patch os destinos das imagens enviadas pelas URLs da RPGpédia.
 * `results`: { [upload.id]: url } — id ausente ou vazio = envio falhou (o campo fica com o padrão do site).
 * Devolve { patch, warnings } sem alterar os argumentos.
 */
export function resolveImageUploads(patch, uploads, results) {
  const next = clone(patch);
  const warnings = [];
  for (const u of uploads || []) {
    const url = results && results[u.id];
    if (!url) {
      warnings.push(`${u.label}: não foi possível enviar a imagem para a RPGpédia; ficou a imagem padrão.`);
      continue;
    }
    const t = u.target;
    if (t.key) next[t.key] = url;
    if (t.list && next[t.list]) {
      const entry = next[t.list].find((x) => x.id === t.id);
      if (entry) entry.icon = url;
    }
    for (const aid of t.attackIds || []) {
      const atk = (next.ataques || []).find((a) => a.id === aid);
      if (atk) atk.icon = url;
    }
  }
  return { patch: next, warnings };
}
