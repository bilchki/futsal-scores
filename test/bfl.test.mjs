import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNational } from '../src/rbfa.mjs';
import { applyLive, cardsOf, goalsOf, matricule, missingGoals, recentWindow, seasonWindows, shortName } from '../src/bfl.mjs';

const row = (o) => ({ DIV: '2A', DATE: '16/12/2026', HOUR: '22:00', HOME: 'Thulin', AWAY: 'Dendermonde', RH: '', RA: '', STATUS: '', MD: '10', REGNUMBERHOME: '27605', REGNUMBERAWAY: '27699', ...o });
const team = (mat) => ({ id: 't', name: 'x', logo: `https://belgianfootball.s3.eu-central-1.amazonaws.com/s3fs-public/rbfa/img/logos/clubs/${mat}.jpg` });
const live = (o) => ({
  id: '7546004', state: 'finished', startTime: '2026-12-16T22:00:00', homeTeam: team('27605'), awayTeam: team('27699'),
  outcome: { status: 'finished', homeTeamGoals: 9, awayTeamGoals: 12, subscript: null }, ...o,
});
const NOW = '2026-12-17T23:00:00.000Z';
const nat = (rows) => buildNational(rows, [], NOW);
const game = (n) => n.series[0].games[0];
// Feuille complète et cohérente avec le score 9-12.
const SHEET = Array.from({ length: 21 }, (_, i) => [i + 1, i < 9 ? 0 : 1, 'X. Y']);
const DETAIL = {
  events: [
    { minute: 5, home: [{ firstName: 'Rafael', lastName: 'Sanna Morais De Assis', kind: 'goal' }], away: [{ firstName: 'Mohamed', lastName: 'Chouaa', kind: 'goal' }] },
    { minute: 2, home: [], away: [{ firstName: 'Jamal', lastName: 'El Madani', kind: 'yellow' }, { firstName: '', lastName: 'Shkodra', kind: 'ownGoal' }] },
  ],
};

test('matricule, nom court, buts d\'une fiche', () => {
  assert.equal(matricule(team('09668')), '09668');
  assert.equal(matricule({ logo: null }), null);
  assert.equal(shortName('rafael', ' Sanna  Morais '), 'R. Sanna Morais');
  assert.equal(shortName('', 'Shkodra'), 'Shkodra');
  assert.deepEqual(goalsOf(DETAIL), [[2, 1, 'Shkodra', 1], [5, 0, 'R. Sanna Morais De Assis'], [5, 1, 'M. Chouaa']]);
});

test('périodes demandées au site', () => {
  assert.deepEqual(seasonWindows('2026-2027', NOW), [['2026/07/01', '2026/09/30'], ['2026/10/01', '2026/12/18']]);
  assert.equal(seasonWindows('2026-2027', '2027-08-01T00:00:00Z').at(-1)[1], '2027/06/30');
  assert.deepEqual(recentWindow(NOW), [['2026/12/07', '2026/12/18']]);
});

test('score en avance sur les fichiers, puis buts de la fiche', async () => {
  const n = nat([row()]);
  const asked = [];
  const r = await applyLive(n, { '2A': [live()] }, null, {
    now: NOW, season: '2026-2027',
    fetchGoals: async (id) => { asked.push(id); return Array.from({ length: 21 }, (_, i) => [i + 1, i < 9 ? 0 : 1, i < 9 ? 'A. Un' : 'B. Deux']); },
  });
  assert.equal(r.scores, 1);
  assert.deepEqual(asked, ['7546004']);
  const g = game(n);
  assert.deepEqual([g.status, g.hs, g.as], ['joue', 9, 12]);
  assert.equal(g.goals.length, 21);
  // Tous les matchs joués de la série ont leurs buts : meilleurs buteurs.
  assert.deepEqual(n.series[0].scorers.rows.map((x) => [x[0], x[1], x[4]]), [[1, 'B. Deux', 12], [2, 'A. Un', 9]]);
  assert.equal(n.series[0].scorers.source.label, 'Belgian Futsal League (RBFA)');
});

test('les fichiers font foi ; match reporté, mention ou forfait : rien', async () => {
  const fetchGoals = async () => [];
  let n = nat([row({ RH: '3', RA: '3' })]);
  await applyLive(n, { '2A': [live()] }, null, { now: NOW, fetchGoals });
  assert.deepEqual([game(n).hs, game(n).as], [3, 3]);
  for (const m of [live({ state: 'postponed' }), live({ outcome: { status: 'finished', homeTeamGoals: 5, awayTeamGoals: 0, subscript: 'FF' } })]) {
    n = nat([row()]);
    await applyLive(n, { '2A': [m] }, null, { now: NOW, fetchGoals });
    assert.equal(game(n).hs, null);
  }
  n = nat([row({ STATUS: 'F1', RH: '5', RA: '0' })]);
  await applyLive(n, { '2A': [live()] }, null, { now: NOW, fetchGoals });
  assert.deepEqual([game(n).status, game(n).hs, game(n).goals], ['forfait', 5, undefined]);
});

test('match déplacé : retrouvé par l\'affiche ; inconnu : compté', async () => {
  const n = nat([row()]);
  const r = await applyLive(n, { '2A': [live({ startTime: '2026-12-20T20:00:00' }), live({ homeTeam: team('11111') })] }, null, { now: NOW, fetchGoals: async () => [] });
  assert.equal(game(n).hs, 9);
  assert.equal(r.unmatched, 1);
});

test('site muet : score et buts du passage précédent gardés, aucune fiche relue', async () => {
  const first = nat([row()]);
  await applyLive(first, { '2A': [live()] }, null, { now: NOW, fetchGoals: async () => SHEET });
  const prev = JSON.parse(JSON.stringify(first));
  const n = nat([row()]);
  let asked = 0;
  const r = await applyLive(n, { '2A': null }, prev, { now: NOW, fetchGoals: async () => { asked++; return []; } });
  assert.deepEqual([game(n).hs, game(n).as, game(n).goals.length, r.kept, asked], [9, 12, 21, 1, 0]);
  // Score corrigé dans les fichiers : les buts sont relus.
  const fixed = nat([row({ RH: '9', RA: '11' })]);
  await applyLive(fixed, { '2A': [live()] }, prev, { now: NOW, fetchGoals: async () => { asked++; return Array(20).fill([1, 0, 'X. Y']); } });
  assert.deepEqual([game(fixed).as, game(fixed).goals.length, asked], [11, 20, 1]);
});

test('fiche incomplète : réessayée tant que le match a moins de 3 jours', async () => {
  const n = nat([row()]);
  await applyLive(n, { '2A': [live()] }, null, { now: NOW, fetchGoals: async () => [[1, 0, 'X. Y']] });
  assert.equal(game(n).goals, undefined);
  const later = nat([row()]);
  await applyLive(later, { '2A': [live()] }, null, { now: '2026-12-21T12:00:00Z', fetchGoals: async () => [[1, 0, 'X. Y']] });
  assert.equal(game(later).goals.length, 1);
  assert.equal(later.series[0].scorers.rows[0][4], 1);
});

test('limite de fiches par passage et arrêt à la première erreur', async () => {
  const rows = [row(), row({ DATE: '09/12/2026', AWAY: 'Sint-Niklaas', REGNUMBERAWAY: '20169' })];
  const n = nat(rows);
  const matches = [live(), live({ id: '2', startTime: '2026-12-09T21:30:00', awayTeam: team('20169'), outcome: { status: 'finished', homeTeamGoals: 0, awayTeamGoals: 0, subscript: null } })];
  const r = await applyLive(n, { '2A': matches }, null, { now: NOW, maxDetails: 1, fetchGoals: async () => { throw new Error('HTTP 502'); } });
  assert.equal(r.error, 'HTTP 502');
  assert.equal(r.waiting, 1);
  assert.equal(n.series[0].scorers, undefined);
});

test('numéro du match sur le site gardé : fiche lue au passage suivant sans le calendrier', async () => {
  const first = nat([row()]);
  await applyLive(first, { '2A': [live()] }, null, { now: NOW, maxDetails: 0, fetchGoals: async () => [] });
  assert.equal(game(first).rid, '7546004');
  assert.equal(game(first).goals, undefined);
  const prev = JSON.parse(JSON.stringify(first));
  const n = nat([row()]);
  const asked = [];
  await applyLive(n, { '2A': [] }, prev, { now: NOW, fetchGoals: async (id) => { asked.push(id); return Array(21).fill([1, 0, 'X. Y']); } });
  assert.deepEqual([asked, game(n).rid, game(n).goals.length], [['7546004'], '7546004', 21]);
});

test('meilleurs buteurs : un match introuvable sur le site et daté dans le futur ne bloque pas la série', async () => {
  const n = nat([row()]);
  await applyLive(n, { '2A': [live()] }, null, { now: NOW, fetchGoals: async () => SHEET });
  const s = n.series[0];
  s.games.push({ id: 99, date: '2027-01-08', time: '20:00', status: 'joue', hs: 0, as: 2, home: s.games[0].home, away: s.games[0].away });
  delete s.scorers;
  await applyLive(n, { '2A': [live()] }, JSON.parse(JSON.stringify(n)), { now: NOW, fetchGoals: async () => [] });
  assert.ok(n.series[0].scorers, 'classement présent');
});

const CARD_DETAIL = {
  lineup: [{ home: { firstName: 'Ali', lastName: 'Ben' }, away: { firstName: 'Jamal', lastName: 'El Madani' } }],
  substitutes: [{ home: { firstName: 'Tom', lastName: 'Peeters' }, away: null }],
  events: [
    { minute: 30, home: [{ firstName: 'Tom', lastName: 'Peeters', kind: 'yellowred' }], away: [] },
    { minute: 12, home: [{ firstName: 'Karim', lastName: 'Coach', kind: 'yellow' }], away: [{ firstName: 'Jamal', lastName: 'El Madani', kind: 'yellow' }] },
    { minute: 20, home: [{ firstName: 'Ali', lastName: 'Ben', kind: 'red' }, { firstName: 'Ali', lastName: 'Ben', kind: 'goal' }], away: [] },
  ],
};

test('cartons d\'une fiche : joueurs seulement, entraîneur ignoré', () => {
  assert.deepEqual(cardsOf(CARD_DETAIL), [[12, 1, 'J. El Madani', 'Y'], [20, 0, 'A. Ben', 'R'], [30, 0, 'T. Peeters', 'YR']]);
  assert.deepEqual(cardsOf({}), []);
});

test('cartons : gardés par match et totalisés par joueur et par équipe (seniors)', async () => {
  const n = nat([row()]);
  const cards = cardsOf(CARD_DETAIL);
  const r = await applyLive(n, { '2A': [live()] }, null, { now: NOW, season: '2026-2027', fetchGoals: async () => ({ goals: Array(21).fill([1, 0, 'X. Y']), cards }) });
  const s = n.series[0];
  assert.deepEqual(game(n).cards, cards);
  assert.deepEqual(r.cards, [s.short]);
  assert.deepEqual(s.cards.rows.map((x) => [x[0], x[3], x[4]]), [['A. Ben', 0, 1], ['T. Peeters', 0, 1], ['J. El Madani', 1, 0]]);
  // Fair-play : la visiteuse (1 jaune = 1 point) avant la visitée (2 rouges = 6 points).
  assert.deepEqual(s.cards.teams.map((t) => [t[0], t[2], t[3]]), [[game(n).away, 1, 0], [game(n).home, 0, 2]]);
});

test('cartons : fiche déjà lue pour les buts, relue une fois pour les cartons', async () => {
  const first = nat([row()]);
  await applyLive(first, { '2A': [live()] }, null, { now: NOW, fetchGoals: async () => SHEET });
  const prev = JSON.parse(JSON.stringify(first));
  for (const g of prev.series[0].games) delete g.cards;
  delete prev.series[0].cards;
  assert.equal(missingGoals(prev), 1, 'fiche à relire pour les cartons');
  const n = nat([row()]);
  const asked = [];
  const r = await applyLive(n, { '2A': [] }, prev, { now: NOW, fetchGoals: async (id) => { asked.push(id); return { goals: [], cards: [[3, 1, 'J. El Madani', 'Y']] }; } });
  assert.deepEqual([asked, game(n).goals.length, game(n).cards.length, r.cardsRead], [['7546004'], 21, 1, 1]);
});

test('cartons : rien pour les jeunes (joueurs mineurs)', async () => {
  const n = nat([row({ DIV: '17A' })]);
  await applyLive(n, { '17A': [live()] }, null, { now: NOW, fetchGoals: async () => ({ goals: Array(21).fill([1, 0, 'X. Y']), cards: [[3, 1, 'J. El Madani', 'Y']] }) });
  assert.equal(game(n).goals.length, 21);
  assert.equal(game(n).cards, undefined);
  assert.equal(n.series[0].cards, undefined);
});

test('classement complété avec les scores du direct (une seule fois par match)', async () => {
  const { addToRanking } = await import('../src/bfl.mjs');
  const row = (teamId, position, points, played, wins) => ({ position, teamId, played, wins, draws: 0, losses: played - wins, goalsFor: 10, goalsAgainst: 10, points, form: [] });
  const g = { id: 1, date: '2026-12-18', time: '21:15', status: 'joue', home: 'A', away: 'B', hs: 4, as: 8 };
  const old = { id: 2, date: '2026-12-01', status: 'joue', home: 'A', away: 'B', hs: 1, as: 0 };
  const s = { ranking: [row('C', 1, 16, 2, 5), row('A', 2, 15, 2, 5), row('B', 3, 3, 1, 1)], games: [old, g] };
  // A a déjà ses 2 matchs dans le classement : rien n'est ajouté à A, donc rien du tout (match à deux équipes).
  assert.equal(addToRanking(s, [g]), 0);
  s.ranking[1].played = 1;
  assert.equal(addToRanking(s, [g]), 1);
  const b = s.ranking.find((r) => r.teamId === 'B');
  assert.deepEqual([b.points, b.played, b.wins, b.goalsFor, b.goalsAgainst], [6, 2, 2, 18, 14]);
  assert.deepEqual(s.ranking.map((r) => [r.teamId, r.position]), [['C', 1], ['A', 2], ['B', 3]]);
  // Deuxième passage : classement déjà complet, rien de plus.
  assert.equal(addToRanking(s, [g]), 0);
});

test('classement du site RBFA à la place de celui des fichiers', async () => {
  const { useLiveRanking } = await import('../src/bfl.mjs');
  const logo = (m) => `https://x/logos/clubs/${m}.jpg`;
  const site = [
    { position: 1, name: 'UNION OASIS FOREST', logo: logo('27768'), points: 18, matchesPlayed: 10, matchesWon: 6, matchesDrawn: 0, matchesLost: 4, goalsFor: 55, goalsAgainst: 38 },
    { position: 2, name: 'F.T. DE GEMEENSCHAP SINT-NIKLAAS', logo: logo('20169'), points: 6, matchesPlayed: 10, matchesWon: 2, matchesDrawn: 0, matchesLost: 8, goalsFor: 37, goalsAgainst: 67 },
  ];
  const s = { ranking: [{ position: 1, teamId: 'S', points: 6, played: 9 }, { position: 2, teamId: 'F', points: 15, played: 9 }], games: [{ home: 'S', away: 'F' }] };
  const mats = new Map([['S', '20169'], ['F', '27768']]);
  assert.equal(useLiveRanking(s, site, mats, () => ''), true);
  assert.deepEqual(s.ranking.map((r) => [r.position, r.teamId, r.points, r.played]), [[1, 'F', 18, 10], [2, 'S', 6, 10]]);
  // Une équipe du site inconnue : on garde le classement actuel.
  const before = JSON.stringify(s.ranking);
  assert.equal(useLiveRanking(s, [...site, { position: 3, name: 'X', logo: null, points: 0 }], mats, () => ''), false);
  assert.equal(JSON.stringify(s.ranking), before);
  // Deux équipes du même club : reconnues par le nom.
  const s2 = { ranking: [], games: [{ home: 'A', away: 'B' }] };
  const m2 = new Map([['A', '1'], ['B', '1']]);
  const names = { A: 'Club A', B: 'Club B' };
  assert.equal(useLiveRanking(s2, [{ position: 1, name: 'CLUB B', logo: logo('1') }, { position: 2, name: 'Club A', logo: logo('1') }], m2, (id) => names[id]), true);
  assert.deepEqual(s2.ranking.map((r) => r.teamId), ['B', 'A']);
});

test('sans le site : classement déjà publié, jamais celui des fichiers', async () => {
  const { keepPreviousRanking } = await import('../src/bfl.mjs');
  const rows = (p) => [{ teamId: 'A', played: p, points: 3 * p }, { teamId: 'B', played: p, points: 0 }];
  const s = { ranking: rows(11), rankingUpdatedAt: 'fichiers', games: [] };
  assert.equal(keepPreviousRanking(s, { ranking: rows(10), rankingUpdatedAt: 'site' }), true);
  assert.deepEqual([s.ranking[0].played, s.rankingUpdatedAt], [10, 'site']);
  // Rien de publié avant : dernier recours, les fichiers.
  const s2 = { ranking: rows(11), games: [] };
  assert.equal(keepPreviousRanking(s2, null), false);
  assert.equal(s2.ranking[0].played, 11);
  // Équipes différentes (nouvelle saison) : jamais l'ancien.
  assert.equal(keepPreviousRanking({ ranking: [{ teamId: 'C', played: 1 }], games: [] }, { ranking: rows(10) }), false);
});

test('composition d\'un match : joueurs alignés et remplaçants, sans doublon, sans staff', async () => {
  const { lineupOf } = await import('../src/bfl.mjs');
  const detail = {
    lineup: [
      { home: { firstName: 'Rafael', lastName: 'Sanna  Morais', shirtNumber: '10', badges: '(C)' }, away: { firstName: 'Mohamed', lastName: 'Chouaa', shirtNumber: 7, badges: '(GK)' } },
      { home: { firstName: 'Rafael', lastName: 'Sanna Morais', shirtNumber: '10' }, away: null },
    ],
    substitutes: [{ home: null, away: { firstName: '', lastName: 'Shkodra', shirtNumber: '' } }],
    staffLineup: [{ home: { firstName: 'Coach', lastName: 'X', function: 'T1' } }],
  };
  assert.deepEqual(lineupOf(detail), [[0, 'R. Sanna Morais', 10, 0], [1, 'M. Chouaa', 7, 1], [1, 'Shkodra', null, 0]]);
  // Gardien et capitaine à la fois.
  assert.equal(lineupOf({ lineup: [{ home: { firstName: 'A', lastName: 'Un', badges: '(GK) (C)' } }] })[0][3], 1);
});

test('marque « gardien » : rattrapage dans un passage, buts et cartons intacts, arrêt si le site refuse', async () => {
  const first = nat([row()]);
  await applyLive(first, { '2A': [live()] }, null, { now: NOW, fetchGoals: async () => ({ goals: SHEET, cards: [[3, 1, 'J. El Madani', 'Y']], lineup: [[0, 'A. Ben', 1, 1], [1, 'J. El Madani', 9, 0]] }) });
  const prev = JSON.parse(JSON.stringify(first));
  // Données publiées avant la marque : compositions à 3 éléments.
  for (const g of prev.series[0].games) g.lineup = g.lineup.map((e) => e.slice(0, 3));
  const run = async (fetchGoals, opts = {}) => {
    const n = nat([row()]);
    const asked = [];
    const r = await applyLive(n, { '2A': [] }, prev, { now: NOW, keeperPause: 0, ...opts, fetchGoals: async (id) => { asked.push(id); return fetchGoals(id); } });
    return { n, r, asked };
  };
  const ok = await run(async () => ({ goals: [], cards: [], lineup: [[0, 'A. Ben', 1, 1], [1, 'J. El Madani', 9, 0]] }));
  assert.deepEqual([ok.asked, ok.r.keepersRead, ok.r.keepersWaiting], [['7546004'], 1, 0]);
  assert.deepEqual(game(ok.n).lineup, [[0, 'A. Ben', 1, 1], [1, 'J. El Madani', 9, 0]]);
  assert.deepEqual([game(ok.n).goals.length, game(ok.n).cards.length], [21, 1], 'buts et cartons déjà publiés gardés');
  // Déjà relue : plus aucune demande au passage suivant.
  const again = nat([row()]);
  let asked = 0;
  await applyLive(again, { '2A': [] }, JSON.parse(JSON.stringify(ok.n)), { now: NOW, keeperPause: 0, fetchGoals: async () => { asked++; return SHEET; } });
  assert.equal(asked, 0);
  // Le site refuse : rien n'est perdu, la fiche attend un prochain passage.
  const ko = await run(async () => { throw new Error('HTTP 403'); });
  assert.deepEqual([ko.r.keepersRead, ko.r.keepersWaiting, ko.r.keeperError], [0, 1, 'HTTP 403']);
  assert.deepEqual(game(ko.n).lineup, [[0, 'A. Ben', 1], [1, 'J. El Madani', 9]]);
  // Limite à zéro : aucune lecture.
  assert.equal((await run(async () => SHEET, { keeperReads: 0 })).asked.length, 0);
});

test('marque « gardien » : feuilles déjà publiées relues une seule fois, sans rien perdre', async () => {
  const { withKeepers, keeperUnread } = await import('../src/bfl.mjs');
  const old = [[0, 'A. Un', 1], [0, 'B. Deux', 7], [1, 'C. Trois', null]];
  assert.equal(keeperUnread({ lineup: old }), true);
  const done = withKeepers(old, [[0, 'A. Un', 12, 1], [0, 'B. Deux', 7, 0], [1, 'Z. Autre', 3, 1]]);
  // Mêmes joueurs et mêmes numéros ; le joueur absent de la feuille relue reste inconnu (null).
  assert.deepEqual(done, [[0, 'A. Un', 1, 1], [0, 'B. Deux', 7, 0], [1, 'C. Trois', null, null]]);
  assert.equal(keeperUnread({ lineup: done }), false);
  // Feuille vide à la relecture : rien n'est perdu, et on ne relit plus.
  assert.deepEqual(withKeepers(old, []), old.map((e) => [...e, null]));
  assert.equal(keeperUnread({ lineup: [] }), false);
  assert.equal(keeperUnread({}), false);
});

test('match à venir avec un score (arrêté puis reprogrammé) : remis à jouer, sans feuille', async () => {
  const { dropFutureScores } = await import('../src/bfl.mjs');
  const data = { provinces: [{ series: [{ games: [
    { date: '2027-01-11', status: 'joue', hs: 0, as: 2, goals: [[10, 1, 'J. X']], cards: [], lineup: [], gk: '2026-12-19' },
    { date: '2026-12-19', status: 'joue', hs: 3, as: 1 },
    { date: '2027-01-12', status: 'prevu', hs: null, as: null },
    { date: '2026-09-10', status: 'joue', hs: 11, as: -1 },
  ] }] }] };
  assert.equal(dropFutureScores(data, '2026-12-20'), 2);
  const neg = data.provinces[0].series[0].games[3];
  assert.deepEqual([neg.status, neg.hs, neg.as], ['a-confirmer', null, null]);
  const [a, b] = data.provinces[0].series[0].games;
  assert.deepEqual([a.status, a.hs, a.as, a.goals, a.cards, a.lineup, a.gk], ['prevu', null, null, undefined, undefined, undefined, undefined]);
  assert.equal(b.status, 'joue');
});

test('score affiché mais pas encore « terminé » : repris (provisoire), corrigé au passage suivant', async () => {
  const fetchGoals = async () => [];
  const notFinished = (h, a, o = {}) => live({ state: 'live', outcome: { status: 'live', homeTeamGoals: h, awayTeamGoals: a, subscript: null }, ...o });
  // Plus d'1 h après le coup d'envoi (16/12 22:00, maintenant 18/12 00:00 à Bruxelles) : repris, marqué provisoire.
  const n = nat([row()]);
  const r = await applyLive(n, { '2A': [notFinished(4, 2)] }, null, { now: NOW, fetchGoals });
  assert.equal(r.scores, 1);
  assert.deepEqual([game(n).status, game(n).hs, game(n).as, game(n).prov], ['joue', 4, 2, 1]);
  // Passage suivant : le site a changé le score → corrigé, toujours provisoire.
  const n2 = nat([row()]);
  const r2 = await applyLive(n2, { '2A': [notFinished(4, 3)] }, n, { now: NOW, fetchGoals });
  assert.deepEqual([game(n2).hs, game(n2).as, game(n2).prov], [4, 3, 1]);
  assert.equal(r2.changed, 1);
  // Site muet : on garde le provisoire.
  const n3 = nat([row()]);
  await applyLive(n3, { '2A': null }, n2, { now: NOW, fetchGoals });
  assert.deepEqual([game(n3).hs, game(n3).as, game(n3).prov], [4, 3, 1]);
  // Marqué terminé : plus provisoire.
  const n4 = nat([row()]);
  await applyLive(n4, { '2A': [live({ outcome: { status: 'finished', homeTeamGoals: 4, awayTeamGoals: 3, subscript: null } })] }, n3, { now: NOW, fetchGoals });
  assert.deepEqual([game(n4).hs, game(n4).as, game(n4).prov], [4, 3, undefined]);
  // Les fichiers arrivent : ils font foi.
  const n5 = nat([row({ RH: '5', RA: '3' })]);
  await applyLive(n5, { '2A': [notFinished(4, 3)] }, n3, { now: NOW, fetchGoals });
  assert.deepEqual([game(n5).hs, game(n5).as, game(n5).prov], [5, 3, undefined]);
});

test('score affiché trop tôt, match prévu ou mention : rien', async () => {
  const fetchGoals = async () => [];
  const early = '2026-12-16T21:30:00.000Z'; // 22:30 à Bruxelles : 30 min après le coup d'envoi
  let n = nat([row()]);
  await applyLive(n, { '2A': [live({ state: 'live', outcome: { status: 'live', homeTeamGoals: 2, awayTeamGoals: 1, subscript: null } })] }, null, { now: early, fetchGoals });
  assert.equal(game(n).hs, null);
  for (const m of [
    live({ state: 'planned', outcome: { status: 'planned', homeTeamGoals: 0, awayTeamGoals: 0, subscript: null } }),
    live({ state: 'live', outcome: { status: 'live', homeTeamGoals: 3, awayTeamGoals: 0, subscript: 'Arrêté' } }),
    live({ state: 'live', showScore: false, outcome: { status: 'live', homeTeamGoals: 3, awayTeamGoals: 0, subscript: null } }),
  ]) {
    n = nat([row()]);
    await applyLive(n, { '2A': [m] }, null, { now: NOW, fetchGoals });
    assert.equal(game(n).hs, null);
  }
});

test('match joué que le site laisse « planned » : score du calendrier, sinon de la fiche, puis corrigé', async () => {
  const none = { status: 'planned', homeTeamGoals: null, awayTeamGoals: null, subscript: null };
  const planned = (o = none, x = {}) => live({ state: 'planned', outcome: o, ...x });
  const run = async (m, detail, prev = null, now = NOW) => {
    const n = nat([row()]);
    await applyLive(n, { '2A': [m] }, prev, { now, fetchGoals: async () => detail });
    return n;
  };
  const got = (n) => [game(n).status, game(n).hs, game(n).as, game(n).prov];
  const goals = [[11, 1, 'A. Un'], [11, 1, 'B. Deux']];
  // Score sur le calendrier, match encore « planned ».
  assert.deepEqual(got(await run(planned({ ...none, homeTeamGoals: 0, awayTeamGoals: 2 }), { goals: [] })), ['joue', 0, 2, 1]);
  // Rien sur le calendrier : score de la fiche, sinon compte des buts (contre son camp = l'autre équipe).
  assert.deepEqual(got(await run(planned(), { state: 'planned', outcome: { ...none, homeTeamGoals: 3, awayTeamGoals: 2 }, goals: [] })), ['joue', 3, 2, 1]);
  const first = await run(planned(), { state: 'planned', outcome: none, goals });
  assert.deepEqual(got(first), ['joue', 0, 2, 1]);
  assert.deepEqual(got(await run(planned(), { goals: [...goals, [30, 1, 'C. Trois', 1]] }, first)), ['joue', 1, 2, 1]);
  // 0-0 « planned », fiche vide, mention, arrêté, score caché, ou moins d'1 h de jeu : rien.
  const zero = { ...none, homeTeamGoals: 0, awayTeamGoals: 0 };
  assert.equal(game(await run(planned(zero), { state: 'planned', outcome: zero, goals: [] })).hs, null);
  assert.equal(game(await run(planned({ ...none, subscript: 'FF' }), { goals })).hs, null);
  assert.equal(game(await run(planned(), { state: 'stopped', outcome: none, goals })).hs, null);
  assert.equal(game(await run(live({ state: 'stopped', outcome: { ...none, homeTeamGoals: 4, awayTeamGoals: 1 } }), { goals })).hs, null);
  assert.equal(game(await run(planned(none, { showScore: false }), { goals })).hs, null);
  assert.equal(game(await run(planned(), { goals }, null, '2026-12-16T21:30:00.000Z')).hs, null);
});

test('chaîne complète : calendrier du site puis score provisoire, puis score final', async () => {
  const { useSiteCalendar } = await import('../src/sitecal.mjs');
  const pass = async (m, prev) => {
    const n = nat([row()]);
    const r = useSiteCalendar(n, n.series[0], '2A', [m]);
    assert.equal(r.skipped, undefined);
    await applyLive(n, { '2A': [m] }, prev, { now: NOW, fetchGoals: async () => ({ goals: [] }) });
    return n;
  };
  const named = (o) => live({ homeTeam: { ...team('27605'), name: 'Thulin' }, awayTeam: { ...team('27699'), name: 'Dendermonde' }, ...o });
  const a = await pass(named({ state: 'planned', outcome: { status: 'planned', homeTeamGoals: 0, awayTeamGoals: 2, subscript: null } }), null);
  assert.deepEqual([game(a).status, game(a).hs, game(a).as, game(a).prov], ['joue', 0, 2, 1]);
  const b = await pass(named({ outcome: { status: 'finished', homeTeamGoals: 1, awayTeamGoals: 2, subscript: null } }), a);
  assert.deepEqual([game(b).status, game(b).hs, game(b).as, game(b).prov], ['joue', 1, 2, undefined]);
});

test('composition avant le match : D1 et D2 seulement, à partir de 75 min avant, jamais effacée', async () => {
  const line = [[0, 'A. Un', 1], [1, 'B. Deux', 2]];
  const m = live({ state: 'planned', outcome: { status: 'planned', homeTeamGoals: null, awayTeamGoals: null } });
  const run = async (now, lineup, prev = null, div = '2A') => {
    const n = nat([row({ DIV: div })]);
    let asked = 0;
    await applyLive(n, { [div]: [m] }, prev, { now, fetchGoals: async () => { asked++; return { goals: [], cards: [], lineup }; } });
    return { n, asked, g: game(n) };
  };
  // Match à 22 h à Bruxelles (21 h UTC).
  const early = await run('2026-12-16T19:30:00.000Z', line);
  assert.deepEqual([early.asked, early.g.lineup], [0, undefined]);
  const before = await run('2026-12-16T20:00:00.000Z', line);
  assert.deepEqual([before.asked, before.g.lineup, before.g.status, before.g.hs], [1, line, 'prevu', null]);
  // Feuille vide ensuite : gardée. Feuille modifiée : la nouvelle.
  assert.deepEqual((await run('2026-12-16T20:30:00.000Z', [], before.n)).g.lineup, line);
  assert.deepEqual((await run('2026-12-16T20:30:00.000Z', [...line, [0, 'C. Trois', 3]], before.n)).g.lineup.length, 3);
  // Rien d'encodé : rien de publié. U21 : pas demandé.
  assert.equal((await run('2026-12-16T20:30:00.000Z', [])).g.lineup, undefined);
  assert.equal((await run('2026-12-16T20:30:00.000Z', line, null, 'U21/1')).asked, 0);
});
