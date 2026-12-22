import test from 'node:test';
import assert from 'node:assert/strict';
import { ageGroup, aliasIndex, findLinks, linkTeams } from '../src/link.mjs';
import { detectEvents, buildMessages } from '../src/notify.mjs';
import { buildCalendars } from '../src/agenda.mjs';

const game = (id, home, away, extra = {}) => ({ id, ref: `R${id}`, week: 1, round: '1', date: '2027-01-10', time: '10:00', status: 'prevu', forfeit: null, home, away, hs: null, as: null, venue: null, ...extra });
const serie = (id, name, kind, games, ranking = []) => ({ id, ref: name, short: name, name, division: null, competitionId: 1, competition: null, kind, rankingUpdatedAt: null, calendarUpdatedAt: null, ranking: ranking.map((teamId, i) => ({ position: i + 1, teamId })), games });

test('catégorie d’âge d’une série', () => {
  assert.equal(ageGroup('Coupe équipes premières séniors'), 'sen');
  assert.equal(ageGroup('Coupe des équipes preminimes'), 'prem');
  assert.equal(ageGroup('Préminimes 2'), 'prem');
  assert.equal(ageGroup('Minimes Qualification Play-off B'), 'min');
  assert.equal(ageGroup('Vétérans 3B'), 'vet');
  assert.equal(ageGroup('U17 A (2e phase)'), 'u17');
  assert.equal(ageGroup('Division 1 Dames'), 'dames');
  assert.equal(ageGroup('Provinciale 2A'), 'sen');
});

const hainaut = () => ({
  id: 'hainaut',
  teams: {
    1: { name: 'BORUSSIA BOIS D HAINE', short: 'BORUSSIA BOIS D' }, 2: { name: 'ALFA LA HESTRE', short: 'ALFA LA HESTRE' },
    3: { name: 'SPORTING SOIGNIES', short: 'SPORTING SOIGNIE' }, 4: { name: 'SPORTING SOIGNIES', short: 'SPORTING SOIGNIE' },
    5: { name: 'RC DEUX', short: 'RC DEUX' }, 6: { name: 'RC DEUX B', short: 'RC DEUX' },
    // Numéros propres à la coupe (nom coupé à 16 lettres).
    101: { name: 'BORUSSIA BOIS D', short: 'BORUSSIA BOIS D' }, 102: { name: 'ALFA LA HESTRE', short: 'ALFA LA HESTRE' },
    103: { name: 'SPORTING SOIGNIE', short: 'SPORTING SOIGNIE' }, 104: { name: 'RC DEUX', short: 'RC DEUX' }, 105: { name: 'INCONNUE', short: 'INCONNUE' },
    106: { name: 'RC DEUX', short: 'RC DEUX' },
  },
  series: [
    serie(10, 'Provinciale 2A', 'championnat', [game(1, 1, 2), game(2, 3, 5), game(3, 6, 1)], [1, 2, 3, 5, 6]),
    serie(11, 'Vétérans', 'championnat', [game(4, 4, 4)], [4]),
    serie(20, 'Coupe R. et C. Dartevelle', 'coupe', [game(5, 101, 102), game(6, 103, 105), game(7, 104, 106)]),
  ],
});

test('coupe : même nom court et même catégorie d’âge → le numéro du championnat est écrit partout', () => {
  const p = hainaut();
  const links = findLinks(p);
  // Deux équipes seniors « RC DEUX » en championnat : le nom exact tranche pour 104… mais deux équipes de coupe le réclament : doute, rien.
  assert.deepEqual([...links].sort((a, b) => a[0] - b[0]), [[101, 1], [102, 2], [103, 3]]);
  const data = { provinces: [p] };
  assert.deepEqual(linkTeams(data), { hainaut: 3 });
  assert.deepEqual(p.series[2].games.map((g) => [g.home, g.away]), [[1, 2], [3, 105], [104, 106]]);
  assert.equal(p.teams[101], undefined);
  assert.equal(p.teams[1].name, 'BORUSSIA BOIS D HAINE');
  assert.deepEqual(p.aliases, { 101: 1, 102: 2, 103: 3 });
  // Même résultat au relevé suivant : les matchs relus portent de nouveau le numéro de coupe.
  const next = { provinces: [hainaut()] };
  linkTeams(next, data);
  assert.deepEqual(next.provinces[0].aliases, { 101: 1, 102: 2, 103: 3 });
  // Relevé sans la coupe (matchs gardés de la version précédente, déjà reliés) : les liens publiés restent.
  const kept = { provinces: [JSON.parse(JSON.stringify(p))] };
  delete kept.provinces[0].aliases;
  assert.deepEqual(linkTeams(kept, data), {});
  assert.deepEqual(kept.provinces[0].aliases, { 101: 1, 102: 2, 103: 3 });
});

test('coupe des vétérans : reliée à l’équipe vétérans, pas à l’équipe seniors du même club', () => {
  const p = hainaut();
  // Neuf équipes vétérans connues dans cette coupe : c'est une coupe de vétérans, même si son nom ne le dit pas.
  for (let i = 0; i < 4; i++) { p.teams[200 + i] = { name: `VET ${i}`, short: `VET ${i}` }; p.series[1].games.push(game(50 + i, 200 + i, 4)); }
  p.teams[107] = { name: 'SPORTING SOIGNIE', short: 'SPORTING SOIGNIE' };
  p.series.push(serie(21, 'Coupe M. Mons', 'coupe', [game(60, 200, 201), game(61, 202, 203), game(62, 107, 200)]));
  assert.equal(findLinks(p).get(107), 4);
});

test('équipe de championnat déjà dans la coupe sous son numéro : l’autre est une autre équipe', () => {
  const p = hainaut();
  p.series[2].games.push(game(8, 1, 105));
  assert.equal(findLinks(p).has(101), false);
});

const flanders = () => ({
  id: 'vl',
  teams: {
    1: { name: 'Salaam Mechelen A', short: 'Salaam Mechelen A' }, 2: { name: 'FT Galaxy-Aalst A', short: 'FT Galaxy-Aalst A' },
    3: { name: 'Racing Genk Futsal BL', short: 'x' }, 4: { name: 'Racing Genk Futsal WI', short: 'x' }, 5: { name: 'Salaam Mechelen A', short: 'Salaam Mechelen A' },
    11: { name: 'Salaam Mechelen A', short: 'Salaam Mechelen A' }, 12: { name: 'FT Galaxy-Aalst', short: 'FT Galaxy-Aalst' }, 13: { name: 'Racing Genk Futsal', short: 'x' },
    14: { name: 'Nieuwe Ploeg', short: 'x' }, 15: { name: 'Salaam Mechelen A', short: 'Salaam Mechelen A' },
  },
  series: [
    serie(98010, 'U17 A', 'championnat', [game(1, 1, 2, { date: '2026-10-04', status: 'joue', hs: 2, as: 1 }), game(2, 3, 4, { date: '2026-10-04' })], [1, 2, 3, 4]),
    serie(98030, 'U15 A', 'championnat', [game(3, 5, 5, { date: '2026-10-04' })], [5]),
    serie(98060, 'U17 A (2e phase)', 'championnat', [game(4, 11, 12), game(5, 13, 14)], [11, 12, 13, 14]),
    serie(98080, 'U15 A (2e phase)', 'championnat', [game(6, 15, 15)], [15]),
  ],
});

test('2e phase flamande : même équipe, même numéro qu’en 1re phase', () => {
  const p = flanders();
  const data = { version: 2, provinces: [p] };
  assert.deepEqual(linkTeams(data), { vl: 3 });
  // Même nom et même âge ; « X A » devenu « X » ; U15 reliée à l'équipe U15, pas à l'U17 du même nom.
  assert.deepEqual(p.aliases, { 11: 1, 12: 2, 15: 5 });
  // Racing Genk : deux équipes en 1re phase, une seule en 2e → on ne devine pas. Nouvelle équipe : inchangée.
  assert.deepEqual(p.series[2].games.map((g) => [g.home, g.away]), [[1, 2], [13, 14]]);
  assert.deepEqual(p.series[2].ranking.map((r) => r.teamId), [1, 2, 13, 14]);
  assert.equal(Object.keys(p.teams).length, 7);
  assert.deepEqual([...aliasIndex(data)], [[1, [11]], [2, [12]], [5, [15]]]);
});

test('notification et agenda : celui qui suivait l’ancien numéro reçoit toujours les nouvelles', () => {
  const prev = { version: 2, updatedAt: '2027-01-09T10:00:00Z', provinces: [flanders()] };
  linkTeams(prev);
  const next = JSON.parse(JSON.stringify(prev));
  next.updatedAt = '2027-01-10T12:00:00Z';
  Object.assign(next.provinces[0].series[2].games[0], { status: 'joue', hs: 3, as: 2 });
  const events = detectEvents(prev, next, new Date('2027-01-10T12:00:00Z'));
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].teams, [1, 2, 11, 12]);
  const subs = [{ token: 'ancien', teams: [12], prefs: { resultat: true } }, { token: 'actuel', teams: [1], prefs: { resultat: true } }, { token: 'autre', teams: [13], prefs: { resultat: true } }];
  assert.deepEqual(buildMessages(events, subs).map((m) => m.to), ['ancien', 'actuel']);
  const files = buildCalendars(next);
  assert.ok(files.has('1.ics') && files.has('11.ics'));
  assert.equal(files.get('11.ics'), files.get('1.ics'));
  assert.match(files.get('12.ics'), /Salaam Mechelen A 3–2 FT Galaxy-Aalst A/);
});
