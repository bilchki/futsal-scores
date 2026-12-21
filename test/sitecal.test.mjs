import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usePreviousCalendar, useSiteCalendar } from '../src/sitecal.mjs';

const logo = (m) => `https://x/logos/clubs/${m}.jpg`;
const team = (name, m) => ({ id: name, name: name.toUpperCase(), logo: logo(m) });
const fileGame = (id, home, away, date, o = {}) => ({ id, ref: 'RBFA D2A J1', week: 1, round: '1', date, time: '20:00', status: 'prevu', forfeit: null, home, away, hs: null, as: null, venue: 'X', ...o });
const site = (id, h, a, start, state = 'planned', hg = null, ag = null) => ({ id, state, startTime: start, homeTeam: team(h, h === 'Forest' ? '27768' : '20169'), awayTeam: team(a, a === 'Forest' ? '27768' : '20169'), outcome: { status: state, homeTeamGoals: hg, awayTeamGoals: ag } });
const setup = (games) => {
  const nat = { updatedAt: '2026-12-19T20:00:00Z', teams: { F: { name: 'Forest' }, S: { name: 'Sint-Niklaas' } }, keys: new Map(), mats: new Map([['F', '27768'], ['S', '20169']]) };
  const s = { short: 'D2A', games, ranking: [] };
  return { nat, s };
};

test('calendrier du site : mêmes numéros de match, date, heure, score et état du site', () => {
  const { nat, s } = setup([fileGame(1, 'S', 'F', '2026-12-18', { goals: [[1, 0, 'X']] }), fileGame(2, 'F', 'S', '2027-02-01')]);
  const r = useSiteCalendar(nat, s, '2A', [
    site(10, 'Sint-Niklaas', 'Forest', '2026-12-18T21:15:00', 'finished', 4, 8),
    site(11, 'Forest', 'Sint-Niklaas', '2027-02-05T20:30:00', 'postponed'),
  ]);
  assert.equal(r.added, 0);
  const [a, b] = s.games;
  assert.deepEqual([a.id, a.time, a.status, a.hs, a.as, a.rid, a.venue, a.week], [1, '21:15', 'joue', 4, 8, '10', 'X', 1]);
  assert.equal(a.goals, undefined); // score changé : buts relus
  assert.deepEqual([b.id, b.date, b.status], [2, '2027-02-05', 'remis']);
  assert.deepEqual(nat.keys.get(1), { code: '2A', date: '2026-12-18', mh: '20169', ma: '27768' });
});

test('forfaits du site', () => {
  const { nat, s } = setup([fileGame(1, 'S', 'F', '2026-10-01'), fileGame(2, 'F', 'S', '2027-01-10'), fileGame(3, 'S', 'F', '2027-03-01')]);
  useSiteCalendar(nat, s, '2A', [
    site(10, 'Sint-Niklaas', 'Forest', '2026-10-01T20:00:00', 'forfeitByOneTeam', 0, 5),
    site(11, 'Forest', 'Sint-Niklaas', '2027-01-10T20:00:00', 'generalForfeit'),
    site(12, 'Sint-Niklaas', 'Forest', '2027-03-01T20:00:00', 'forfeitByBothTeams'),
  ]);
  assert.deepEqual(s.games.map((g) => [g.status, g.forfeit, g.hs, g.as]), [['forfait', 'home', 0, 5], ['forfait', null, null, null], ['forfait', 'both', null, null]]);
});

test('match « à jouer » à une date passée sur le site mais reprogrammé dans les fichiers : date des fichiers', () => {
  const { nat, s } = setup([fileGame(1, 'S', 'F', '2027-01-10')]);
  useSiteCalendar(nat, s, '2A', [site(10, 'Sint-Niklaas', 'Forest', '2026-09-13T15:00:00')]);
  assert.equal(s.games[0].date, '2027-01-10');
});

test('équipes non reconnues : la série garde les fichiers', () => {
  const files = [1, 2, 3, 4, 5].map((i) => fileGame(i, 'S', 'F', `2026-10-0${i}`));
  const { nat, s } = setup(files);
  const r = useSiteCalendar(nat, s, '2A', [1, 2, 3, 4, 5].map((i) => ({ ...site(i, 'Sint-Niklaas', 'Forest', `2026-10-0${i}T20:00:00`), homeTeam: { name: 'Inconnu', logo: null } })));
  assert.ok(r.skipped);
  assert.equal(s.games, files);
});

test('site sans réponse : matchs déjà publiés', () => {
  const { nat, s } = setup([fileGame(1, 'S', 'F', '2026-12-18')]);
  const prev = { games: [fileGame(1, 'S', 'F', '2026-12-18', { status: 'joue', hs: 4, as: 8, goals: [] })] };
  assert.equal(usePreviousCalendar(nat, s, '2A', prev, {}), true);
  assert.deepEqual([s.games[0].hs, s.games[0].as], [4, 8]);
  assert.equal(nat.keys.get(1).code, '2A');
});

test('coupe : matchs pris du site, équipes reconnues dans les séries seniors, petit club ajouté, tirs au but', () => {
  const d2 = { short: 'D2A', games: [fileGame(1, 'S', 'F', '2026-12-18')], ranking: [] };
  const nat = { updatedAt: '2026-12-19T20:00:00Z', teams: { F: { name: 'Forest' }, S: { name: 'Sint-Niklaas A' } }, keys: new Map([[1, { code: '2A' }]]), mats: new Map([['F', '27768'], ['S', '20169']]) };
  const cup = { short: 'Coupe', kind: 'coupe', games: [], ranking: [] };
  nat.series = [d2, cup];
  const small = { id: 'W', name: 'FT WINTERSLAG', logo: logo('5507') };
  const r = useSiteCalendar(nat, cup, 'CUP', [
    { id: 20, state: 'finished', startTime: '2026-12-11T21:00:00', homeTeam: small, awayTeam: team('Forest', '27768'), outcome: { homeTeamGoals: 0, awayTeamGoals: 13 } },
    { id: 21, state: 'finished', startTime: '2026-12-12T20:00:00', homeTeam: { id: 'S', name: 'SINT-NIKLAAS', logo: logo('20169') }, awayTeam: team('Forest', '27768'), outcome: { homeTeamGoals: 3, awayTeamGoals: 3, homeTeamPenaltiesScored: 4, awayTeamPenaltiesScored: 2 } },
  ], { cup: true });
  assert.equal(r.added, 2);
  const [a, b] = cup.games;
  assert.equal(a.away, 'F');
  assert.notEqual(a.home, 'F');
  assert.equal(nat.teams[a.home].name, 'FT WINTERSLAG');
  assert.deepEqual([a.hs, a.as, a.pens, a.rid, a.ref], [0, 13, undefined, '20', 'RBFA Coupe']);
  assert.equal(b.home, 'S'); // « Sint-Niklaas » sur le site = « Sint-Niklaas A » en championnat
  assert.deepEqual([b.hs, b.as, b.pens], [3, 3, [4, 2]]);
  assert.equal(nat.keys.get(a.id).code, 'CUP');
});
