import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNational } from '../src/rbfa.mjs';
import { applyLive, knownHalls, spreadHomeVenues, venueLookupsDue, venueOf } from '../src/bfl.mjs';

const row = (o) => ({ DIV: '2A', DATE: '27/12/2026', HOUR: '20:00', HOME: 'Thulin', AWAY: 'Dendermonde', RH: '', RA: '', STATUS: '', MD: '11', REGNUMBERHOME: '27605', REGNUMBERAWAY: '27699', ...o });
const team = (mat) => ({ id: 't', name: 'x', logo: `https://belgianfootball.s3.eu-central-1.amazonaws.com/s3fs-public/rbfa/img/logos/clubs/${mat}.jpg` });
const live = (o) => ({ id: '7546100', state: 'planned', startTime: '2026-12-27T20:00:00', homeTeam: team('27605'), awayTeam: team('27699'), outcome: { status: 'planned', homeTeamGoals: null, awayTeamGoals: null, subscript: null }, ...o });
const NOW = '2026-12-23T08:00:00.000Z';
const sheet = (location) => ({ goals: [], cards: [], lineup: [], location, state: 'planned', outcome: null });

test('salle déjà connue : pas créée une deuxième fois', () => {
  const known = knownHalls([
    ['THUL', { name: 'Hall omnisports de Thulin', city: 'Thulin' }],
    ['AAA1', { name: 'Hall omnisports', city: 'Jumet' }],
    ['AAA2', { name: 'Complexe sportif', city: 'Jumet' }],
    ['FLOR', { name: 'Centre sportif P. Rolin', city: 'Florennes' }],
    ['FLOR', { name: 'Centre sportif', city: 'Florenville' }],
    ['BBB1', { name: 'Salle Lotto Arena', city: 'Mons' }],
    ['BBB2', { name: 'Hall Lotto Arena', city: 'Mons' }],
  ]);
  // Même salle écrite autrement par la RBFA (mots généraux, accents, majuscules).
  assert.deepEqual(venueOf({ name: 'Salle Omnisports THULIN', city: 'Thulin' }, known), { code: 'THUL', venue: { name: 'Hall omnisports de Thulin', city: 'Thulin' } });
  assert.equal(venueOf({ name: 'Centre Sportif P. Rolin', city: 'Florennes' }, known).code, 'FLOR');
  // Nom fait seulement de mots généraux, autre commune, deux salles connues au même nom : nouvelle salle.
  assert.match(venueOf({ name: 'Hall omnisports', city: 'Jumet' }, known).code, /^VL-/);
  assert.match(venueOf({ name: 'Hall omnisports de Thulin', city: 'Hensies' }, known).code, /^VL-/);
  assert.match(venueOf({ name: 'Lotto Arena', city: 'Mons' }, known).code, /^VL-/);
  // Sans liste : comme avant.
  assert.match(venueOf({ name: 'Hall omnisports de Thulin', city: 'Thulin' }).code, /^VL-/);
});

test('salles à lire : les matchs à venir les plus proches, jamais la liste tenue à la main', () => {
  const g = (o) => ({ status: 'prevu', rid: '1', date: '2026-12-27', time: '20:00', venue: null, ...o });
  const games = [
    g({ id: 1, date: '2027-03-01' }), // loin, sans salle : à lire (après les plus proches)
    g({ id: 2 }), // proche, sans salle
    g({ id: 3, venue: 'NAT-BONN' }), // liste tenue à la main : jamais
    g({ id: 4, venue: 'VL-ABC' }), // salle habituelle supposée, match dans 4 jours : à vérifier
    g({ id: 5, venue: 'VL-ABC', date: '2027-03-01' }), // supposée, mais match lointain : plus tard
    g({ id: 6, venue: 'VL-ABC', vs: '2026-12-10' }), // lue il y a 13 jours, match proche : à relire
    g({ id: 7, venue: 'VL-ABC', vs: '2026-12-20' }), // lue il y a 3 jours : pas encore
    g({ id: 8, vs: '2026-12-20' }), // fiche sans salle il y a 3 jours, match proche : à relire
    g({ id: 9, vs: '2026-12-22' }), // fiche sans salle hier : pas encore
    g({ id: 10, rid: null }), // pas de numéro sur le site
    g({ id: 11, status: 'joue', hs: 1, as: 0 }), // déjà joué
    g({ id: 12, date: '2026-12-20' }), // date passée
    g({ id: 13, status: 'remis' }),
  ];
  assert.deepEqual(venueLookupsDue({ series: [{ games }] }, '2026-12-23').map((x) => x.id), [2, 4, 6, 8, 1]);
});

test('salle lue sur la fiche officielle d’un match à venir, puis gardée', async () => {
  const rows = [row(), row({ DATE: '03/01/2027', MD: '12', HOME: 'Dendermonde', AWAY: 'Thulin', REGNUMBERHOME: '27699', REGNUMBERAWAY: '27605' }), row({ DATE: '10/01/2027', MD: '13' })];
  const site = [live(), live({ id: '7546101', startTime: '2027-01-03T20:00:00', homeTeam: team('27699'), awayTeam: team('27605') }), live({ id: '7546102', startTime: '2027-01-10T20:00:00' })];
  const nat = buildNational(rows, [], NOW);
  const asked = [];
  const fetchGoals = async (id) => { asked.push(id); return sheet(id === '7546101' ? null : { name: 'Hall omnisports de Thulin', city: 'Thulin' }); };
  const known = knownHalls([['THUL', { name: 'Hall de Thulin', city: 'Thulin' }]]);
  const r = await applyLive(nat, { '2A': site }, null, { now: NOW, fetchGoals, venues: true, venueLookups: 2, knownVenues: known });
  // Deux fiches par passage, les matchs les plus proches d'abord ; la deuxième ne donne pas de salle.
  assert.deepEqual(asked, ['7546100', '7546101']);
  assert.deepEqual([r.venuesAsked, r.venuesFound], [2, 1]);
  const [g1, g2, g3] = nat.series[0].games;
  assert.deepEqual([g1.venue, g1.vs, g2.venue, g2.vs, g3.venue, g3.vs], ['THUL', '2026-12-23', null, '2026-12-23', null, undefined]);
  assert.deepEqual(nat.venues.THUL, { name: 'Hall de Thulin', city: 'Thulin' });

  // Passage suivant, le même jour : les salles lues sont gardées, seul le troisième match est demandé.
  const prev = JSON.parse(JSON.stringify(nat));
  const next = buildNational(rows, [], NOW);
  asked.length = 0;
  await applyLive(next, { '2A': site }, prev, { now: NOW, fetchGoals, venues: true, venueLookups: 2, knownVenues: known });
  assert.deepEqual(asked, ['7546102']);
  assert.deepEqual(next.series[0].games.map((g) => [g.venue, g.vs]), [['THUL', '2026-12-23'], [null, '2026-12-23'], ['THUL', '2026-12-23']]);

  // Sans l'option (passage « scores ») : aucune fiche demandée, les salles déjà lues restent.
  const quick = buildNational(rows, [], NOW);
  asked.length = 0;
  const q = await applyLive(quick, { '2A': site }, JSON.parse(JSON.stringify(next)), { now: NOW, fetchGoals, venues: true });
  assert.deepEqual([asked.length, q.venuesAsked], [0, 0]);
  assert.equal(quick.series[0].games[0].venue, 'THUL');
});

test('salle de la liste tenue à la main : jamais remplacée par la fiche', async () => {
  const homes = { teams: { '2A|Thulin': 'NAT-THUL' } };
  const nat = buildNational([row()], [], NOW, homes);
  nat.venues['NAT-THUL'] = { name: 'Salle de la liste', city: 'Thulin' };
  let asked = 0;
  await applyLive(nat, { '2A': [live()] }, null, { now: NOW, fetchGoals: async () => { asked++; return sheet({ name: 'Autre salle', city: 'Mons' }); }, venues: true, venueLookups: 5 });
  assert.equal(asked, 0);
  assert.equal(nat.series[0].games[0].venue, 'NAT-THUL');
});

test('salle habituelle : une salle lue sur la fiche d’un match à venir sert aussi de source', () => {
  const nat = buildNational([row(), row({ DATE: '10/01/2027', MD: '13' })], [], NOW);
  const [g1, g2] = nat.series[0].games;
  nat.venues = { 'VL-X': { name: 'Salle', city: 'Thulin' } };
  Object.assign(g1, { venue: 'VL-X', vs: '2026-12-23' });
  assert.equal(spreadHomeVenues(nat, null), 1);
  assert.equal(g2.venue, 'VL-X');
});

test('salles à lire : matchs proches d’abord, puis la D2, puis dames et coupe, puis les jeunes', () => {
  const g = (o) => ({ status: 'prevu', rid: '1', date: '2027-03-01', time: '20:00', venue: null, ...o });
  const nat = {
    series: [
      { name: 'U17', games: [g({ id: 1 }), g({ id: 2, date: '2026-12-27' })] },
      { name: 'Division 1 Dames', games: [g({ id: 3, date: '2027-02-01' })] },
      { name: 'Coupe de Belgique', games: [g({ id: 4, date: '2027-01-20' })] },
      { name: 'Division 2B', games: [g({ id: 5, date: '2027-04-01' }), g({ id: 6, date: '2027-01-15' })] },
      { name: 'Division 2A', games: [g({ id: 7, date: '2027-01-15', time: '19:00' }), g({ id: 8, date: '2027-01-10' })] },
      { name: 'U21 Division 2A', games: [g({ id: 9, date: '2027-01-15' })] },
    ],
  };
  // Le 23/12 : les matchs jusqu'au 13/01 (21 jours) passent d'abord, quelle que soit la série (2 et 8).
  // Ensuite la D2 (7, 6, 5), puis dames et coupe (4, 3), puis les jeunes (9, 1) ; par date dans chaque groupe.
  assert.deepEqual(venueLookupsDue(nat, '2026-12-23').map((x) => x.id), [2, 8, 7, 6, 5, 4, 3, 9, 1]);
});

test('premier remplissage : plus de fiches par passage tant que beaucoup de matchs attendent leur salle', async () => {
  const rows = [row(), row({ DATE: '03/01/2027', MD: '12', HOME: 'Dendermonde', AWAY: 'Thulin', REGNUMBERHOME: '27699', REGNUMBERAWAY: '27605' }), row({ DATE: '10/01/2027', MD: '13' })];
  const site = [live(), live({ id: '7546101', startTime: '2027-01-03T20:00:00', homeTeam: team('27699'), awayTeam: team('27605') }), live({ id: '7546102', startTime: '2027-01-10T20:00:00' })];
  const run = async (opts) => {
    const nat = buildNational(rows, [], NOW);
    let asked = 0;
    const r = await applyLive(nat, { '2A': site }, null, { now: NOW, fetchGoals: async () => { asked++; return sheet({ name: 'Hall omnisports de Thulin', city: 'Thulin' }); }, venues: true, ...opts });
    return [asked, r.venuesAsked, r.venuesWaiting];
  };
  assert.deepEqual(await run({ venueLookups: 2 }), [2, 2, 1]); // rythme normal : 2 fiches, 1 en attente
  assert.deepEqual(await run({ venueLookups: 2, venueCatchup: 3 }), [3, 3, 0]); // 3 fiches jamais lues, plus que 2 : rattrapage
  assert.deepEqual(await run({ venueLookups: 2, venueCatchup: 1 }), [2, 2, 1]); // jamais moins que le rythme normal
  assert.deepEqual(await run({ venueLookups: 3, venueCatchup: 50 }), [3, 3, 0]); // rien en retard : rythme normal
  assert.deepEqual(await run({ venueLookups: 0, venueCatchup: 50 }), [0, 0, 0]); // passage « scores » : aucune fiche
});
