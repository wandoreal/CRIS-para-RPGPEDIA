import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crisToRpgpedia, levelFromNex, attackFromWeapon, resolveImageUploads, crisImageUrl, ownImageUrl } from '../extension/src/mapper/crisToRpgpedia.js';
import { maxStat, norm, slugify, baseProgression } from '../extension/src/mapper/tables.js';
import { htmlToText } from '../extension/src/mapper/text.js';
import { unwrapFirestore, crisIdFromUrl } from '../extension/src/cris/firestore.js';

const load = (f) => JSON.parse(readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8'));
const cris = () => load('cris-LHc41.json');
const blank = () => load('rpgpedia-sheet-blank.json');
const ids = () => {
  let n = 0;
  return () => `uuid-${++n}`;
};
const run = (c = cris(), s = blank(), o = {}) => crisToRpgpedia(c, s, Object.assign({ uuid: ids() }, o));
const applied = (s, patch) => Object.assign({}, s, patch);

test('identidade, classe, origem, patente e NEX', () => {
  const { patch } = run();
  assert.equal(patch.characterName, 'Algo aqui');
  assert.equal(patch.playerName, 'Eu');
  assert.equal(patch.classe, 'especialista');
  assert.equal(patch.origem, 'academico');
  assert.equal(patch.patent, 'recruta');
  assert.equal(patch.nexValue, 5);
  assert.equal(patch.level, 1);
});

test('nível a partir do NEX', () => {
  assert.equal(levelFromNex(5), 1);
  assert.equal(levelFromNex(10), 2);
  assert.equal(levelFromNex(50), 10);
  assert.equal(levelFromNex(95), 19);
  assert.equal(levelFromNex(99), 20);
  assert.equal(levelFromNex(0), 1);
});

test('PV/SAN/PE/PD batem com o CRIS usando a fórmula da RPGpédia', () => {
  const s = blank();
  const { patch, warnings } = run(cris(), s);
  const next = applied(s, patch);
  assert.equal(maxStat(next, 'vida'), 17);
  assert.equal(maxStat(next, 'sanidade'), 16);
  assert.equal(maxStat(next, 'esforco'), 4);
  assert.equal(maxStat(next, 'determinacao'), 9);
  assert.equal(patch.progression.vidaOutros, 0);
  assert.equal(patch.stats.vidaAtual, 17);
  assert.equal(patch.stats.esforcoAtual, 4, 'PE 9/4 do CRIS é limitado ao máximo');
  assert.ok(warnings.some((w) => w.includes('PE atual')));
});

test('progressão por classe e NEX alto', () => {
  const c = cris();
  c.nex = '50%';
  c.className = 'Combatente';
  c.attributes = { str: 3, dex: 2, int: 1, pre: 1, con: 3 };
  c.maxPv = 20 + 3 + 9 * (4 + 3); // 86
  c.maxPe = 2 + 1 + 9 * (2 + 1); // 30
  c.maxSan = 12 + 9 * 3; // 39
  c.maxPd = 6 + 1 + 9 * (3 + 1); // 43
  const s = blank();
  const { patch, warnings } = run(c, s);
  const next = applied(s, patch);
  assert.equal(patch.level, 10);
  assert.equal(maxStat(next, 'vida'), 86);
  assert.equal(maxStat(next, 'esforco'), 30);
  assert.equal(maxStat(next, 'sanidade'), 39);
  assert.equal(maxStat(next, 'determinacao'), 43);
  assert.ok(!warnings.some((w) => w.includes('máximo no CRIS')));
});

test('diferença de máximo vai para "outros"', () => {
  const c = cris();
  c.maxPv = 20;
  const s = blank();
  const { patch } = run(c, s);
  assert.equal(patch.progression.vidaOutros, 3);
  assert.equal(maxStat(applied(s, patch), 'vida'), 20);
});

test('atributos', () => {
  const c = cris();
  c.attributes = { str: 2, dex: 3, int: 4, pre: 0, con: 1 };
  const { patch } = run(c);
  assert.deepEqual(patch.atributos, { for: 2, agi: 3, int: 4, pre: 0, vig: 1 });
});

test('perícias: mesma escala de treino, 28/28 casadas', () => {
  const { patch, warnings } = run();
  const p = Object.fromEntries(patch.pericias.map((x) => [x.id, x]));
  assert.equal(patch.pericias.length, 28);
  assert.equal(p.ciencias.trainingLevel, 5);
  assert.equal(p.investigacao.trainingLevel, 5);
  assert.equal(p.luta.trainingLevel, 0);
  assert.equal(p.ciencias.description, '(descrição)', 'descrição da RPGpédia preservada');
  assert.ok(!warnings.some((w) => w.startsWith('Perícia')));
});

test('defesa, esquiva e bloqueio exibidos iguais ao CRIS', () => {
  const s = blank();
  const { patch, summary } = run(cris(), s);
  const c = patch.combatStats;
  assert.equal(summary.defesa, 11);
  // Esquiva exibida = Reflexos (0) + esquiva + Defesa (11) = 11
  assert.equal(c.esquiva, 0);
  // Bloqueio exibido = Fortitude (0) + bloqueio = 4
  assert.equal(c.bloqueio, 4);
  assert.equal(c.deslocamento, '9');
  assert.equal(c.defesaTotal, 99, 'campos não mapeados preservados');
});

test('sem ajuste de defesa quando a opção está desligada', () => {
  const { patch } = run(cris(), blank(), { matchCrisDefense: false });
  assert.equal(patch.combatStats.esquiva, 0);
  assert.equal(patch.combatStats.bloqueio, 0);
});

test('habilidades', () => {
  const { patch } = run();
  assert.deepEqual(patch.habilidades.map((h) => h.name), ['Eclético', 'Perito (Fortitude, Reflexos)', 'Saber é Poder']);
  assert.ok(patch.habilidades.every((h) => h.id.startsWith('uuid-')));
});

test('modo anexar mantém o que existia', () => {
  const { patch } = run(cris(), blank(), { listMode: 'append' });
  assert.equal(patch.habilidades.length, 4);
  assert.equal(patch.habilidades[0].name, 'Ataque Especial');
});

test('rituais: sempre personalizados, com os valores do CRIS', () => {
  const { patch } = run();
  const [destino, memoria, espiral] = patch.rituais;
  assert.equal(destino.name, 'Alterar Destino');
  assert.ok(patch.rituais.every((r) => !('originalId' in r) && r.icon === ''));
  assert.equal(destino.circulo, 4);
  assert.equal(destino.elemento, 'energia');
  assert.equal(destino.execucao, 'reação');
  assert.equal(destino.alvo, 'você');
  assert.equal(memoria.resistencia, 'Vontade anula');
  assert.equal(memoria.rollNormal, '1d4');
  assert.equal(memoria.elemento, 'conhecimento');
  assert.equal(espiral.elemento, 'morte');
});

test('descrições: não copiadas por padrão, com um aviso; copiadas com a opção ligada', () => {
  const entries = (p) => [...p.habilidades, ...p.rituais, ...p.inventario];
  const off = run();
  assert.ok(entries(off.patch).every((x) => x.description === ''));
  assert.ok(off.patch.ataques.slice(1).every((x) => x.description === ''), 'nem nos ataques gerados pelas armas');
  assert.ok(!JSON.stringify(off.patch).includes('Texto fictício'));
  assert.equal(off.notices.filter((n) => n.level === 'info' && n.text.startsWith('8 descrição')).length, 1);
  assert.equal(off.patch.about.historico, 'sdfsdf', 'textos do personagem continuam');

  const on = run(cris(), blank(), { copyDescriptions: true });
  assert.ok(entries(on.patch).every((x) => x.description.startsWith('Texto fictício') && !x.description.includes('<')));
  assert.ok(!on.warnings.some((w) => w.includes('não foram copiadas')));
});

test('inventário: armas com valores do CRIS e ícone genérico', () => {
  const { patch } = run();
  const [acha, arco] = patch.inventario;
  assert.equal(acha.name, 'Acha');
  assert.equal(acha.type, 'weapon');
  assert.equal(acha.icon, '/images/kits/ordem-paranormal/inventory/op-icon-misterio-custom.png');
  assert.equal(acha.criticalMargin, 1);
  assert.equal(acha.criticalMultiplier, 3);
  assert.equal(acha.category, 1);
  assert.equal(acha.load, 2);
  assert.deepEqual(acha.weaponType, ['Corpo a Corpo']);
  assert.equal(acha.proficiency, 'Táticas');
  assert.equal(acha.range, undefined);
  assert.equal(arco.category, 0);
  assert.deepEqual(arco.weaponType, ['Disparo']);
  assert.equal(arco.ammunitionType, 'Flechas');
  assert.equal(arco.range, 'Médio');
  assert.equal(arco.proficiency, 'Simples');
});

test('margem de crítico = 21 - criticalRange', () => {
  const c = cris();
  c.inventory[0].criticalRange = 19;
  const { patch } = run(c);
  assert.equal(patch.inventario[0].criticalMargin, 2);
  assert.equal(patch.ataques.find((a) => a.ataquePrincipal.name === 'Acha').ataquePrincipal.margem, 2);
});

test('ataques: desarmado mantido, um por arma, ataque avulso do CRIS', () => {
  const { patch } = run();
  const names = patch.ataques.map((a) => a.ataquePrincipal.name);
  assert.deepEqual(names, ['Ataque Desarmado', 'Acha', 'Arco', 'Novo Ataque']);
  const acha = patch.ataques[1].ataquePrincipal;
  assert.equal(acha.pericia, 'luta');
  assert.equal(acha.atributoDano, 'for');
  assert.equal(acha.multiplicador, 3);
  assert.deepEqual(acha.danos.map((d) => [d.dano, d.tipoDano]), [['1d12', 'Corte']]);
  const arco = patch.ataques[2].ataquePrincipal;
  assert.equal(arco.pericia, 'pontaria');
  assert.equal(arco.atributoAtaque, 'agi');
  assert.equal(arco.atributoDano, null);
  const avulso = patch.ataques[3].ataquePrincipal;
  assert.equal(avulso.pericia, 'luta');
  assert.equal(avulso.atributoDano, 'for');
  assert.equal(avulso.danos.length, 1, 'extraDamage "0" ignorado');
});

test('ataque do CRIS com o mesmo nome de uma arma não duplica', () => {
  const c = cris();
  c.attacks.push(Object.assign({}, c.attacks[0], { name: 'Acha' }));
  const { patch } = run(c);
  assert.equal(patch.ataques.filter((a) => a.ataquePrincipal.name === 'Acha').length, 1);
});

test('attackFromWeapon replica o "Enviar para o combate" da RPGpédia', () => {
  const a = attackFromWeapon({ name: 'X', icon: 'i', description: 'd', weaponType: ['Corpo a Corpo', 'Arremesso'], handle: 'Leve', damage: '1d4', damageType: ['Corte'], criticalMargin: 2, criticalMultiplier: 2 }, ids());
  assert.equal(a.tipo, 'Corpo a Corpo, Arremesso');
  assert.equal(a.ataquePrincipal.pericia, 'luta');
});

test('itens personalizados, proteção e amaldiçoado', () => {
  const c = cris();
  c.inventory = [
    { name: 'Proteção Leve', itemType: 'protection', defense: 5, category: 'I', slots: 2, equipped: true },
    { name: 'Coisa Homebrew', itemType: 'misc', tag: 'Itens Operacionais', category: 'II', slots: 1, description: '<p>A <strong>coisa</strong></p>' },
    { name: 'Cabeça Petrificante', itemType: 'cursedItem', element: 'Conhecimento', category: 'II', slots: 1 },
  ];
  c.protectionDefense = 5;
  const { patch, summary, notices } = run(c, blank(), { copyDescriptions: true });
  const [prot, home, cursed] = patch.inventario;
  assert.equal(prot.type, 'protection');
  assert.equal(prot.isEquiped, true);
  assert.equal(prot.defense, 5);
  assert.equal(home.type, 'general');
  assert.equal(home.generalEquipmentType, 'Item Operacional');
  assert.equal(home.description, 'A *coisa*');
  assert.equal(home.category, 2);
  assert.equal(cursed.isCursed, true);
  assert.deepEqual(cursed.elements, ['conhecimento']);
  assert.equal(summary.defesa, 16);
  assert.equal(patch.combatStats.defesaBonus, 0, 'proteção equipada já conta na defesa');
  assert.ok(notices.some((n) => n.level === 'acao' && n.text.includes('penalidade de carga')));
});

test('investigação: aba Pessoal, about e página Anotações sem duplicar', () => {
  const s = blank();
  const { patch } = run(cris(), s);
  const pessoal = patch.investigation.find((p) => p.id === 'pessoal');
  const f = Object.fromEntries(pessoal.fields.map((x) => [x.id, x.content]));
  assert.deepEqual(f, { aparencia: 'dsikfjsdiff', personalidade: 'sdfsdfsd', objetivo: 'sdfsdf', historico: 'sdfsdf' });
  assert.equal(patch.about.aparencia, 'dsikfjsdiff');
  const notes = patch.investigation.filter((p) => p.title === 'Anotações');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].fields[0].content, 'Algo aqui');
  assert.equal(patch.investigation.length, 3, 'página Investigação existente preservada');
  // reimportar não cria outra página
  const again = run(cris(), applied(s, patch)).patch;
  assert.equal(again.investigation.filter((p) => p.title === 'Anotações').length, 1);
});

test('não altera a ficha recebida e só devolve chaves conhecidas', () => {
  const s = blank();
  const before = JSON.stringify(s);
  const { patch } = run(cris(), s);
  assert.equal(JSON.stringify(s), before);
  for (const k of ['id', 'uid', 'kitId', 'customization', 'privacySettings', 'rollsHistory', 'trilha']) {
    assert.ok(!(k in patch), `${k} não deve estar no patch`);
  }
});

test('limite de itens, carga, imagem e regras', () => {
  const { patch } = run();
  assert.deepEqual(patch.limitItems, { i: 0, ii: 0, iii: 0, iv: 0 });
  assert.equal(patch.cargaExtra, 0);
  assert.ok(!('profilePictureURL' in patch), 'nunca grava link do CRIS');
  assert.equal(patch.rules.withoutSanity, false);
  assert.equal(patch.rules.ammunitionCount, false);
});

test('origem composta e desconhecida', () => {
  const c = cris();
  c.backgroundName = 'Teórico da Conspiração';
  assert.equal(run(c).patch.origem, 'teorico-da-conspiracao');
  c.backgroundName = 'Jovem Místico';
  assert.equal(run(c).patch.origem, 'jovem-místico');
  c.backgroundName = 'Origem Homebrew';
  const r = run(c);
  assert.equal(r.patch.origem, 'origem-homebrew');
  assert.ok(r.warnings.some((w) => w.includes('Origem Homebrew')));
});

test('utilitários', () => {
  assert.equal(norm('Investigação'), 'investigacao');
  assert.equal(slugify('Agente de Saúde'), 'agente-de-saude');
  assert.equal(baseProgression('ocultista').sanidadeBase, 20);
  assert.equal(htmlToText('<p>Um <b>dois</b></p><p>três&nbsp;&amp; quatro</p>'), 'Um *dois*\n\ntrês & quatro');
  assert.equal(htmlToText('texto puro'), 'texto puro');
  assert.equal(crisIdFromUrl('https://crisordemparanormal.com/agente/LHc41PevufXbrpbF9sMC'), 'LHc41PevufXbrpbF9sMC');
  assert.equal(crisIdFromUrl('https://rpgpedia.com/'), null);
  assert.deepEqual(
    unwrapFirestore({ mapValue: { fields: { a: { integerValue: '3' }, b: { arrayValue: { values: [{ stringValue: 'x' }, { nullValue: null }] } }, c: { booleanValue: true } } } }),
    { a: 3, b: ['x', null], c: true },
  );
});

test('htmlToText: marcação simples e "<" ">" literais', () => {
  const cases = [
    ['<b>a</b> <strong>b</strong> <i>c</i> <em>d</em>', '*a* *b* _c_ _d_'],
    ['<p><span>Disfarce (Treinado).</span> Você muda.</p>', '_Disfarce (Treinado)._ Você muda.'],
    ['<em><span style="color: red">x</span></em>', '_x_'],
    ['<strong><span>x</span></strong>', '*_x_*'],
    ['um<b> dois </b>três', 'um *dois* três'],
    ['<b>a<br>b</b>', '*a*\n*b*'],
    ['<p>Lista:</p><ul><li>a</li><li><b>b</b></li></ul><p>fim</p>', 'Lista:\n\n- a\n- *b*\n\nfim'],
    ['<ul>\n <li><p>a</p></li>\n <li><p>b</p></li>\n</ul>', '- a\n- b'],
    ['<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>', '- a\n- b\n- c'],
    ['<a href="https://x.com/?a=1>2">link</a>', 'link'],
    ['dano < 5 e > 2', 'dano < 5 e > 2'],
    ['<p>PV <5 ou >10, <nome> e a<b</p>', 'PV <5 ou >10, <nome> e a<b'],
    ['<p>PV &lt; 5 e &lt;b&gt;</p>', 'PV < 5 e <b>'],
    ['<p>a</p><p></p><p><br></p><p>&nbsp;</p><p>b</p>', 'a\n\nb'],
    ['linha 1\nlinha 2', 'linha 1\nlinha 2'],
    ['<span></span>', ''],
    [null, ''],
  ];
  for (const [html, expected] of cases) assert.equal(htmlToText(html), expected, String(html));
});

import { verifyImport } from '../extension/src/mapper/verify.js';

test('verifyImport aponta divergências', () => {
  const s = blank();
  const { patch } = run(cris(), s);
  const after = JSON.parse(JSON.stringify(applied(s, patch)));
  assert.deepEqual(verifyImport(patch, after), []);
  after.classe = 'combatente';
  after.rituais.pop();
  const problems = verifyImport(patch, after).map((p) => p.campo);
  assert.deepEqual(problems, ['classe', 'rituais']);
});

test('verifyImport ignora a ordem das chaves (Firestore reordena maps)', () => {
  const s = blank();
  const { patch } = run(cris(), s);
  const after = JSON.parse(JSON.stringify(applied(s, patch)));
  after.atributos = { vig: 1, int: 1, pre: 1, for: 1, agi: 1 };
  after.progression = Object.fromEntries(Object.entries(after.progression).reverse());
  assert.deepEqual(verifyImport(patch, after), []);
});

const OWN_IMG = 'https://firebasestorage.googleapis.com/v0/b/cris/o/ritual.png';
const crisOwnRitual = () => {
  const c = cris();
  c.rituals[2].pictureURL = OWN_IMG;
  return c;
};

test('imagens: envia retrato e imagem própria; nunca a arte oficial do CRIS', () => {
  assert.deepEqual(run().uploads.map((u) => u.kind), ['profile']);
  const site = cris();
  site.sheetPictureURL = '/img/retrato-padrao.webp';
  assert.deepEqual(run(site).uploads, []);
  const { patch, uploads, summary } = run(crisOwnRitual());
  assert.equal(summary.imagens, 2);
  const profile = uploads.find((u) => u.kind === 'profile');
  assert.ok(profile.sourceUrl.startsWith('https://firebasestorage.googleapis.com/'));
  assert.deepEqual(profile.target, { key: 'profilePictureURL' });
  const rit = uploads.find((u) => u.kind === 'ritual');
  assert.equal(rit.sourceUrl, OWN_IMG);
  assert.equal(rit.target.id, patch.rituais[2].id);
  assert.ok(!JSON.stringify(patch).includes('crisordemparanormal'), 'nenhum link do CRIS no patch');
  assert.ok(!JSON.stringify(patch).includes('cris-ordem-paranormal'), 'nenhum link do Storage do CRIS no patch');
});

test('imagens: item homebrew com imagem atualiza item e ataque da arma', () => {
  const c = crisOwnRitual();
  c.inventory.push({ name: 'Lâmina Caseira', itemType: 'weapon', type: 'Corpo a Corpo', damage: '1d8', criticalRange: 19, criticalMult: 2, category: 'I', slots: 1, pictureURL: 'https://firebasestorage.googleapis.com/v0/b/cris/o/x.png' });
  const { patch, uploads } = run(c);
  const job = uploads.find((u) => u.kind === 'item');
  const item = patch.inventario.find((i) => i.name === 'Lâmina Caseira');
  const atk = patch.ataques.find((a) => a.ataquePrincipal.name === 'Lâmina Caseira');
  assert.equal(job.target.id, item.id);
  assert.deepEqual(job.target.attackIds, [atk.id]);
  const results = Object.fromEntries(uploads.map((u) => [u.id, 'https://firebasestorage.googleapis.com/v0/b/rpgpedia-global.appspot.com/o/images%2F' + u.kind]));
  const out = resolveImageUploads(patch, uploads, results);
  assert.deepEqual(out.warnings, []);
  assert.ok(out.patch.inventario.find((i) => i.id === item.id).icon.endsWith('images%2Fitem'));
  assert.ok(out.patch.ataques.find((a) => a.id === atk.id).icon.endsWith('images%2Fitem'));
  assert.ok(out.patch.profilePictureURL.endsWith('images%2Fprofile'));
  assert.ok(out.patch.rituais[2].icon.endsWith('images%2Fritual'));
  assert.equal(item.icon, '/images/kits/ordem-paranormal/inventory/op-icon-misterio-custom.png', 'patch original intacto');
});

test('imagens: falha no envio deixa o padrão e avisa; opção desligada não planeja nada', () => {
  const { patch, uploads } = run(crisOwnRitual());
  const out = resolveImageUploads(patch, uploads, {});
  assert.ok(!('profilePictureURL' in out.patch));
  assert.equal(out.patch.rituais[2].icon, '');
  assert.equal(out.warnings.length, 2);
  const off = run(cris(), blank(), { uploadImages: false });
  assert.deepEqual(off.uploads, []);
});

test('crisImageUrl', () => {
  assert.equal(crisImageUrl('/img/rituals/a.webp'), 'https://crisordemparanormal.com/img/rituals/a.webp');
  assert.equal(crisImageUrl('https://x.com/a.png'), 'https://x.com/a.png');
  assert.equal(crisImageUrl(''), '');
  assert.equal(crisImageUrl('images/abc'), '');
  assert.equal(ownImageUrl('/img/rituals/a.webp'), '');
  assert.equal(ownImageUrl('https://www.crisordemparanormal.com/img/a.webp'), '');
  assert.equal(ownImageUrl('https://x.com/a.png'), 'https://x.com/a.png');
});

// ---------------------------------------------------------------- prévia "atual → novo"
import { importDiff, describeSheet } from '../extension/src/mapper/diff.js';
import { crisIdFromInput } from '../extension/src/cris/firestore.js';

test('link ou id colado do CRIS', () => {
  assert.equal(crisIdFromInput('https://crisordemparanormal.com/agente/LHc41PevufXbrpbF9sMC'), 'LHc41PevufXbrpbF9sMC');
  assert.equal(crisIdFromInput('  LHc41PevufXbrpbF9sMC '), 'LHc41PevufXbrpbF9sMC');
  assert.equal(crisIdFromInput('https://outro.site/x'), null);
  assert.equal(crisIdFromInput(''), null);
});

test('prévia em ficha em branco: valores atual → novo, sem alerta de outro personagem', () => {
  const s = blank();
  const { patch, uploads } = run(cris(), s);
  const d = importDiff(s, patch, uploads);
  const row = (l) => d.rows.find((r) => r.label === l);
  assert.equal(row('Nome').before, 'Novo Agente');
  assert.equal(row('Nome').after, 'Algo aqui');
  assert.equal(row('Classe').after, 'Especialista');
  assert.equal(row('Origem').after, 'Acadêmico');
  assert.equal(row('Origem').changed, false);
  assert.equal(row('PV / SAN / PE / PD').after, '17 / 16 / 4 / 9');
  assert.equal(row('Defesa').after, '11');
  assert.equal(d.nameChange, null);
  // a habilidade padrão da ficha em branco sai no modo "Substituir"
  assert.deepEqual(d.removals.find((r) => r.label === 'Habilidades').names, ['Ataque Especial']);
  assert.ok(!d.removals.some((r) => r.label === 'Ataques'), 'Ataque Desarmado é mantido');
  assert.deepEqual(d.overwrites, []);
});

test('prévia em ficha de outro personagem: alerta, remoções e textos sobrescritos', () => {
  const s = blank();
  s.characterName = 'Fulano';
  s.rituais = [{ id: 'r1', name: 'Decadência' }];
  s.about = Object.assign({}, s.about, { historico: 'Era uma vez' });
  s.investigation[0].fields.find((f) => f.id === 'historico').content = 'Era uma vez';
  s.profilePictureURL = 'https://firebasestorage.googleapis.com/x.webp';
  const { patch, uploads } = run(cris(), s);
  const d = importDiff(s, patch, uploads);
  assert.deepEqual(d.nameChange, { from: 'Fulano', to: 'Algo aqui' });
  assert.deepEqual(d.removals.find((r) => r.label === 'Rituais').names, ['Decadência']);
  assert.ok(d.overwrites.includes('Histórico'));
  assert.ok(d.overwrites.includes('Retrato'));
});

test('prévia no modo anexar não remove nada das listas', () => {
  const s = blank();
  s.rituais = [{ id: 'r1', name: 'Decadência' }];
  const { patch } = run(cris(), s, { listMode: 'append' });
  assert.deepEqual(importDiff(s, patch).removals, []);
  assert.equal(describeSheet(Object.assign({}, s, patch)).rituais, 4);
});

// ---------------------------------------------------------------- avisos por prioridade
test('avisos têm prioridade e warnings continua com os mesmos textos', () => {
  const { notices, warnings } = run();
  assert.deepEqual(warnings, notices.map((n) => n.text));
  assert.ok(notices.every((n) => ['acao', 'ajuste', 'info'].includes(n.level)));
  const level = (frag) => (notices.find((n) => n.text.includes(frag)) || {}).level;
  assert.equal(level('trilha'), 'acao');
  assert.equal(level('PE atual'), 'ajuste');
  assert.equal(level('não foram copiadas'), 'info');
});

test('aviso da trilha cita a trilha que já está na ficha', () => {
  const s = blank();
  s.trilha = 'Aniquilador';
  const { notices } = run(cris(), s);
  const t = notices.find((n) => n.text.includes('trilha'));
  assert.equal(t.level, 'acao');
  assert.ok(t.text.includes('"Aniquilador"'));
});

// ---------------------------------------------------------------- todas as fichas da conta no CRIS
import { listCrisCharacters, ownerQuery, makeBackup, charactersFromJson, fetchCrisCharacter } from '../extension/src/cris/firestore.js';

const fakeRes = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

test('lista as fichas do dono com runQuery autenticado, da mais recente para a mais antiga', async () => {
  let call;
  const doc = (id, name, ts) => ({ document: { name: `projects/p/databases/(default)/documents/characters/${id}`, fields: { name: { stringValue: name }, timestamp: { timestampValue: ts } } } });
  const fetchImpl = async (url, init) => {
    call = { url, init };
    return fakeRes(200, [doc('a1', 'Antiga', '2025-01-01T00:00:00Z'), doc('b2', 'Nova', '2026-01-01T00:00:00Z'), { readTime: 'x' }]);
  };
  const list = await listCrisCharacters('uid-1', 'tok', fetchImpl);
  assert.deepEqual(list.map((c) => [c.id, c.name]), [['b2', 'Nova'], ['a1', 'Antiga']]);
  assert.ok(call.url.endsWith('/documents:runQuery'));
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(call.init.body), ownerQuery('uid-1'));
});

test('lista vazia e sessão recusada', async () => {
  assert.deepEqual(await listCrisCharacters('u', 't', async () => fakeRes(200, [{ readTime: 'x' }])), []);
  await assert.rejects(listCrisCharacters('u', 't', async () => fakeRes(403, {})), /recarregue/i);
  await assert.rejects(listCrisCharacters('', '', async () => fakeRes(200, [])), /Entre na sua conta/);
});

test('ficha privada: sem token pede login; com token manda Authorization', async () => {
  await assert.rejects(fetchCrisCharacter('x', async () => fakeRes(403, {})), /privada/);
  let headers;
  const data = await fetchCrisCharacter('x', async (url, init) => {
    headers = init.headers;
    return fakeRes(200, { name: 'projects/p/databases/(default)/documents/characters/x', fields: { name: { stringValue: 'P' } } });
  }, 'tok');
  assert.equal(headers.Authorization, 'Bearer tok');
  assert.equal(data.id, 'x');
});

test('backup com várias fichas e leitura de backup ou ficha solta', () => {
  const c = cris();
  const b = makeBackup([c, c], new Date('2026-12-13T00:00:00Z'));
  assert.equal(b.format, 'cris-backup');
  assert.equal(b.count, 2);
  assert.equal(charactersFromJson(JSON.parse(JSON.stringify(b))).length, 2);
  assert.equal(charactersFromJson(c).length, 1);
  assert.deepEqual(charactersFromJson({ foo: 1 }), []);
  assert.deepEqual(charactersFromJson(null), []);
});

// ---------------------------------------------------------------- marcação "já importada"
import { recordImportInto, forgetSheet, importsOf, crisIdInSheet } from '../extension/src/popup/importHistory.js';

test('histórico: registra, lista da mais recente e acha o que está em cada ficha', () => {
  let h = {};
  h = recordImportInto(h, 'crisA', { sheetId: 's1', sheetName: 'A', at: '2026-12-01T00:00:00Z' });
  h = recordImportInto(h, 'crisA', { sheetId: 's2', sheetName: 'A', at: '2026-12-02T00:00:00Z' });
  assert.deepEqual(importsOf(h, 'crisA').map((e) => e.sheetId), ['s2', 's1']);
  assert.equal(crisIdInSheet(h, 's1'), 'crisA');
  assert.deepEqual(importsOf(h, 'nada'), []);
  assert.equal(crisIdInSheet(h, 'sX'), null);
});

test('histórico: reimportar na mesma ficha não duplica; outra ficha do CRIS na mesma ficha tira a anterior', () => {
  let h = recordImportInto({}, 'crisA', { sheetId: 's1', at: '2026-12-01T00:00:00Z' });
  h = recordImportInto(h, 'crisA', { sheetId: 's1', at: '2026-12-03T00:00:00Z' });
  assert.equal(importsOf(h, 'crisA').length, 1);
  assert.equal(importsOf(h, 'crisA')[0].at, '2026-12-03T00:00:00Z');
  const before = h;
  h = recordImportInto(h, 'crisB', { sheetId: 's1', at: '2026-12-04T00:00:00Z' });
  assert.equal(crisIdInSheet(h, 's1'), 'crisB');
  assert.ok(!('crisA' in h));
  assert.equal(importsOf(before, 'crisA').length, 1, 'não altera o histórico recebido');
});

test('histórico: restaurar backup esquece a ficha', () => {
  let h = recordImportInto({}, 'crisA', { sheetId: 's1', at: '1' });
  h = recordImportInto(h, 'crisA', { sheetId: 's2', at: '2' });
  h = forgetSheet(h, 's1');
  assert.deepEqual(importsOf(h, 'crisA').map((e) => e.sheetId), ['s2']);
  assert.deepEqual(forgetSheet(h, 's2'), {});
});

// ---------------------------------------------------------------- remover fichas guardadas
import { removeFromLibrary, importedIds, nextActive } from '../extension/src/popup/library.js';

const lib = () => ({
  a: { data: { id: 'a', name: 'Bruna' } },
  b: { data: { id: 'b', name: 'Alice' } },
  c: { data: { id: 'c', name: 'Carlos' } },
});

test('biblioteca: remover não altera a original', () => {
  const l = lib();
  const next = removeFromLibrary(l, ['a', 'x']);
  assert.deepEqual(Object.keys(next).sort(), ['b', 'c']);
  assert.equal(Object.keys(l).length, 3);
  assert.deepEqual(removeFromLibrary(l, Object.keys(l)), {});
});

test('biblioteca: já importadas e próxima a escolher (não importada primeiro, por nome)', () => {
  const h = recordImportInto({}, 'b', { sheetId: 's1', at: '1' });
  assert.deepEqual(importedIds(lib(), h), ['b']);
  assert.equal(nextActive(lib(), h).data.id, 'a'); // Alice já importada -> Bruna
  assert.equal(nextActive(lib(), {}).data.id, 'b'); // nenhuma importada -> Alice
  const all = ['a', 'b', 'c'].reduce((acc, id, i) => recordImportInto(acc, id, { sheetId: 's' + i, at: String(i) }), {});
  assert.equal(nextActive(lib(), all).data.id, 'b'); // todas importadas -> primeira por nome
  assert.equal(nextActive({}, {}), null);
});
