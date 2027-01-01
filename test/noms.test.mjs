import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLive, sheetOf } from '../src/bfl.mjs';
import { isCalm } from '../src/gate.mjs';
import { HIDDEN, hidePlayers, parseHidden } from '../src/hide.mjs';
import { baseName, learn, nameIn, namesakes, registry } from '../src/noms.mjs';

// Noms inventés.
const p = (firstName, lastName, shirtNumber, badges = '') => ({ firstName, lastName, shirtNumber, badges });
const detail = (home, away = [], events = []) => ({ lineup: [...home.map((h) => ({ home: h })), ...away.map((a) => ({ away: a }))], substitutes: [], events });
const goal = (minute, firstName, lastName) => ({ minute, home: [{ kind: 'goal', firstName, lastName }] });
const card = (minute, firstName, lastName) => ({ minute, home: [{ kind: 'yellow', firstName, lastName }] });

test('homonymes : deux frères oui ; même personne écrite deux fois non', () => {
  assert.deepEqual(namesakes(detail([p('Johan', 'Exemple', 4), p('Jan', 'Exemple', 9), p('Karim', 'Exemple', 2)])), [[0, 'Exemple', ['Johan', 'Jan']]]);
  assert.deepEqual(namesakes(detail([p('José', 'Exemple', 4), p('Jose', 'EXEMPLE', 9)])), [], 'accents et majuscules');
  assert.deepEqual(namesakes(detail([p('Jo', 'Exemple', 4), p('Johan', 'Exemple', '4')])), [], 'même maillot');
  assert.deepEqual(namesakes(detail([p('Johan', 'Exemple', 4)], [p('Jan', 'Exemple', 4)])), [], 'deux équipes');
});

test('noms affichés : le moins de lettres possible, et toujours le même nom', () => {
  const reg = registry(null);
  assert.equal(learn(reg, 1, 'Exemple', ['Johan', 'Jan']), true);
  assert.deepEqual(['Johan', 'JAN', 'Johan'].map((f) => nameIn(reg, 1, f, 'Exemple')), ['Jo. Exemple', 'Ja. Exemple', 'Jo. Exemple']);
  assert.equal(nameIn(reg, 2, 'Johan', 'Exemple'), 'J. Exemple', 'autre équipe');
  assert.equal(nameIn(reg, 1, 'Johan', 'Autre'), 'J. Autre');
  assert.equal(nameIn(reg, 1, '', 'Exemple'), 'Exemple');
  assert.equal(learn(reg, 1, 'Exemple', ['Jan', 'Johan']), false, 'déjà connus : rien ne change');
  assert.equal(reg.v, 1);
  // Un troisième : les deux premiers gardent leur nom.
  learn(reg, 1, 'Exemple', ['Johan', 'Jef']);
  assert.deepEqual(['Johan', 'Jan', 'Jef'].map((f) => nameIn(reg, 1, f, 'Exemple')), ['Jo. Exemple', 'Ja. Exemple', 'Je. Exemple']);
  // « Jo. » ne suffit plus.
  learn(reg, 1, 'Exemple', ['Johan', 'Jonas']);
  assert.deepEqual(['Johan', 'Jonas', 'Jan', 'Jef'].map((f) => nameIn(reg, 1, f, 'Exemple')), ['Joh. Exemple', 'Jon. Exemple', 'Ja. Exemple', 'Je. Exemple']);
  // Prénom court contenu dans l'autre, prénom en majuscules.
  learn(reg, 3, 'El Exemple', ['ALI', 'ALINE']);
  assert.deepEqual(['ALI', 'ALINE'].map((f) => nameIn(reg, 3, f, 'El Exemple')), ['Ali. El Exemple', 'Alin. El Exemple']);
});

test('nom de base', () => {
  assert.deepEqual(['Jo. Exemple', 'J. Exemple', 'Exemple', 'Jean Pi. Van D. Berg', 'J. St. Exemple'].map(baseName), ['J. Exemple', 'J. Exemple', 'Exemple', 'J. Van D. Berg', 'J. St. Exemple']);
});

const NOW = '2026-12-18T20:00:00Z';
const world = (games) => ({
  id: 'nat', teams: { 1: { name: 'FC Alpha' }, 2: { name: 'FC Bêta' } }, mats: new Map(),
  keys: new Map(games.map((g) => [g.id, { code: '2A', date: g.date, mh: '1', ma: '2' }])),
  series: [{ id: 1, name: 'Division 2A', short: 'D2A', games: games.map((g) => ({ ...g })) }],
});
const base = (id, date, hs) => ({ id, date, time: '20:00', status: 'joue', home: 1, away: 2, hs, as: 0 });
const SHEETS = {
  a: detail([p('Johan', 'Exemple', 4), p('Jan', 'Exemple', 9)], [], [goal(3, 'Johan', 'Exemple'), goal(8, 'Jan', 'Exemple'), card(9, 'Jan', 'Exemple')]),
  b: detail([p('Johan', 'Exemple', 4), p('Karim', 'Autre', 5)], [], [goal(5, 'Johan', 'Exemple')]),
};
const games = [base(10, '2026-12-01', 2), base(11, '2026-12-10', 1)];
/** Ce que le robot publiait avant : les deux frères confondus, le deuxième absent de la composition. */
const before = () => {
  const n = world(games);
  const [x, y] = n.series[0].games;
  Object.assign(x, { rid: 'a', goals: [[3, 0, 'J. Exemple'], [8, 0, 'J. Exemple']], cards: [[9, 0, 'J. Exemple', 'Y']], lineup: [[0, 'J. Exemple', 4, 0]] });
  Object.assign(y, { rid: 'b', goals: [[5, 0, 'J. Exemple']], cards: [], lineup: [[0, 'J. Exemple', 4, 0], [0, 'K. Autre', 5, 0]] });
  return n;
};
const pass = async (prev, opts = {}) => {
  const n = world(games);
  const asked = [];
  const r = await applyLive(n, { '2A': [] }, prev && JSON.parse(JSON.stringify(prev)), { now: NOW, keeperPause: 0, fetchGoals: async (id) => { asked.push(id); return sheetOf(SHEETS[id]); }, ...opts });
  return { n, r, asked, g: n.series[0].games };
};

test('feuilles déjà publiées : relues, corrigées partout, puis plus jamais relues', async () => {
  const one = await pass(before());
  // La plus récente (b) est lue avant que les frères soient connus : relue une deuxième fois, seulement elle.
  assert.deepEqual(one.asked, ['b', 'a', 'b']);
  assert.deepEqual(one.g[0].lineup.map((e) => e[1]), ['Jo. Exemple', 'Ja. Exemple']);
  assert.deepEqual(one.g[0].goals, [[3, 0, 'Jo. Exemple'], [8, 0, 'Ja. Exemple']]);
  assert.deepEqual(one.g[0].cards, [[9, 0, 'Ja. Exemple', 'Y']]);
  assert.deepEqual(one.g[1].lineup.map((e) => e[1]), ['Jo. Exemple', 'K. Autre']);
  assert.deepEqual(one.n.series[0].scorers.rows.map((x) => [x[1], x[4]]), [['Jo. Exemple', 2], ['Ja. Exemple', 1]]);
  assert.deepEqual(one.n.series[0].cards.rows.map((x) => x[0]), ['Ja. Exemple']);
  assert.ok(!/Johan|"Jan/.test(JSON.stringify(one.n)), 'aucun prénom entier publié');
  const two = await pass(one.n);
  assert.deepEqual(two.asked, []);
  assert.deepEqual([two.g, two.n.twins], [one.g, one.n.twins]);
});

test('feuilles relues en plusieurs passages, et site qui refuse : rien n\'est perdu', async () => {
  let prev = before();
  const all = [];
  for (let i = 0; i < 5; i++) { const x = await pass(prev, { nameReads: 1 }); all.push(...x.asked); prev = x.n; }
  assert.deepEqual(all, ['b', 'a', 'b']);
  assert.equal(prev.series[0].games[1].goals[0][2], 'Jo. Exemple');
  const ko = await pass(before(), { fetchGoals: async () => { throw new Error('HTTP 403'); } });
  const old = before().series[0].games;
  assert.deepEqual(ko.g.map((g) => [g.goals, g.cards, g.lineup]), old.map((g) => [g.goals, g.cards, g.lineup]));
  assert.equal(ko.r.namesWaiting, 2);
});

test('feuille qui a changé entre-temps ou vide : buts et composition publiés gardés', async () => {
  const x = await pass(before(), { fetchGoals: async () => sheetOf(detail([], [], [])) });
  const old = before().series[0].games;
  assert.deepEqual(x.g.map((g) => [g.goals, g.cards, g.lineup]), old.map((g) => [g.goals, g.cards, g.lineup]));
});

test('joueur masqué : « J. Exemple » cache les deux frères, « Jo. Exemple » seulement lui', async () => {
  const names = (n) => JSON.stringify([n.series, n.twins]);
  const all = { provinces: [(await pass(before())).n] };
  hidePlayers(all, parseHidden('J. Exemple | alpha'));
  assert.ok(!names(all.provinces[0]).includes('. Exemple'));
  const one = { provinces: [(await pass(before())).n] };
  hidePlayers(one, parseHidden('Jo. Exemple'));
  assert.ok(!names(one.provinces[0]).includes('Jo. Exemple'));
  assert.deepEqual(one.provinces[0].series[0].games[0].goals.map((g) => g[2]), [HIDDEN, 'Ja. Exemple']);
  // Passages suivants : il ne réapparaît pas.
  const next = { provinces: [(await pass(one.provinces[0])).n] };
  hidePlayers(next, parseHidden('Jo. Exemple'));
  assert.ok(!/Jo\. Exemple|J\. Exemple/.test(names(next.provinces[0])));
});

test('calme : aucun match commencé sans score', () => {
  const at = (date, time, status = 'prevu') => ({ provinces: [{ id: 'bbw', series: [{ games: [{ date, time, status, hs: null, as: null }] }] }] });
  const now = new Date('2027-01-02T20:00:00Z'); // 21 h à Bruxelles
  assert.equal(isCalm(at('2027-01-02', '20:45'), now), false, 'en cours');
  assert.equal(isCalm(at('2027-01-01', '21:00'), now), false, 'hier, toujours sans score');
  assert.equal(isCalm(at('2027-01-02', '22:00'), now), true, 'pas commencé');
  assert.equal(isCalm(at('2026-12-28', '21:00'), now), true, 'trop ancien');
  assert.equal(isCalm(null, now), true);
});

test('équipe à deux numéros : les frères sont reconnus sous les deux', async () => {
  const prev = { ...before(), aliases: { 1: 77 }, twins: { v: 1, t: { 77: { 'J. Exemple': ['Ja. Exemple', 'Jo. Exemple'] } } } };
  const x = await pass(prev);
  assert.equal(x.g[1].goals[0][2], 'Jo. Exemple');
  assert.deepEqual(Object.keys(x.n.twins.t), ['77']);
});

test('un match attend son score : aucune relecture, la feuille attend', async () => {
  const x = await pass(before(), { nameReads: 0 });
  assert.deepEqual([x.asked, x.r.namesWaiting], [[], 2]);
  assert.deepEqual(x.g[0].goals, before().series[0].games[0].goals);
});
