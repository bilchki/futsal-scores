import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNational } from '../src/rbfa.mjs';
import { applyLive, knownHalls, spreadHomeVenues, spreadUsualHalls, usualHalls, venueLookupsDue, venueOf } from '../src/bfl.mjs';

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

test('salles à lire : une fiche par équipe sans salle, les matchs proches, jamais la liste tenue à la main', () => {
  const g = (o) => ({ status: 'prevu', rid: '1', date: '2026-12-27', time: '20:00', venue: null, home: 'A', ...o });
  const games = [
    g({ id: 1, home: 'B', date: '2027-03-01' }), // équipe B sans salle, match lointain : son match le plus proche, à lire
    g({ id: 14, home: 'B', date: '2027-03-15' }), // équipe B, match suivant : il recevra la salle lue pour le 1
    g({ id: 15, date: '2027-03-01' }), // équipe A, lointain : un de ses matchs proches est déjà à lire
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
  assert.deepEqual(venueLookupsDue({ id: 'nat', series: [{ id: 1, games }] }, '2026-12-23').map((x) => x.id), [2, 4, 6, 8, 1]);
  // Équipe B déjà connue avec une salle dans les données publiées : plus aucune fiche lointaine pour elle.
  const prev = { id: 'nat', series: [{ id: 1, games: [{ id: 99, home: 'B', venue: 'VL-B' }] }] };
  assert.deepEqual(venueLookupsDue({ id: 'nat', series: [{ id: 1, games }] }, '2026-12-23', prev).map((x) => x.id), [2, 4, 6, 8]);
  // La même équipe dans une autre série (ses U21, par exemple) garde sa propre fiche.
  const other = { id: 'nat', series: [{ id: 2, games: [{ id: 99, home: 'B', venue: 'VL-B' }] }] };
  assert.deepEqual(venueLookupsDue({ id: 'nat', series: [{ id: 1, games }] }, '2026-12-23', other).map((x) => x.id), [2, 4, 6, 8, 1]);
  // En Flandre, l'équipe est reconnue par son nom seul (un id par phase).
  assert.deepEqual(venueLookupsDue({ id: 'vl', series: [{ id: 1, games }] }, '2026-12-23', { ...other, id: 'vl' }).map((x) => x.id), [2, 4, 6, 8]);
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
  // Une équipe différente à chaque match : chacune a besoin de sa fiche.
  const g = (o) => ({ status: 'prevu', rid: '1', date: '2027-03-01', time: '20:00', venue: null, home: `T${o.id}`, ...o });
  const nat = {
    id: 'nat',
    series: [
      { id: 1, name: 'U17', games: [g({ id: 1 }), g({ id: 2, date: '2026-12-27' })] },
      { id: 2, name: 'Division 1 Dames', games: [g({ id: 3, date: '2027-02-01' })] },
      { id: 3, name: 'Coupe de Belgique', games: [g({ id: 4, date: '2027-01-20' })] },
      { id: 4, name: 'Division 2B', games: [g({ id: 5, date: '2027-04-01' }), g({ id: 6, date: '2027-01-15' })] },
      { id: 5, name: 'Division 2A', games: [g({ id: 7, date: '2027-01-15', time: '19:00' }), g({ id: 8, date: '2027-01-10' })] },
      { id: 6, name: 'U21 Division 2A', games: [g({ id: 9, date: '2027-01-15' })] },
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

test('une seule fiche par équipe, puis sa salle habituelle sur tous ses matchs à domicile', async () => {
  // D2A : Thulin reçoit le 15/01, le 12/02 et le 12/03 ; Dendermonde le 22/01 et le 19/02. Tous à plus de 21 jours.
  const fixtures = [
    ['15/01/2027', 'Thulin', 'Dendermonde', '27605', '27699', '13', '7546200'],
    ['22/01/2027', 'Dendermonde', 'Thulin', '27699', '27605', '14', '7546201'],
    ['12/02/2027', 'Thulin', 'Dendermonde', '27605', '27699', '15', '7546202'],
    ['19/02/2027', 'Dendermonde', 'Thulin', '27699', '27605', '16', '7546203'],
    ['12/03/2027', 'Thulin', 'Dendermonde', '27605', '27699', '17', '7546204'],
  ];
  const iso = (d) => d.split('/').reverse().join('-');
  const rows = fixtures.map(([DATE, HOME, AWAY, REGNUMBERHOME, REGNUMBERAWAY, MD]) => row({ DATE, HOME, AWAY, REGNUMBERHOME, REGNUMBERAWAY, MD }));
  const site = fixtures.map(([d, , , h, a, , id]) => live({ id, startTime: `${iso(d)}T20:00:00`, homeTeam: team(h), awayTeam: team(a) }));
  const THULIN = { name: 'Hall omnisports de Thulin', city: 'Thulin' };
  const DENDER = { name: 'Sporthal Sint-Gillis', city: 'Dendermonde' };
  const HENSIES = { name: 'Salle de Hensies', city: 'Hensies' };
  const halls = { 7546200: THULIN, 7546201: DENDER, 7546202: HENSIES, 7546203: DENDER, 7546204: HENSIES };
  const asked = [];
  const fetchGoals = async (id) => { asked.push(id); return sheet(halls[id]); };
  const pass = async (now, prev) => {
    const nat = buildNational(rows, [], now);
    asked.length = 0;
    await applyLive(nat, { '2A': site }, prev, { now, fetchGoals, venues: true, venueLookups: 40 });
    const spread = spreadUsualHalls(nat);
    return { nat, spread, view: nat.series[0].games.map((g) => [nat.venues[g.venue]?.city ?? null, g.vs ?? null, g.vh ?? null]), published: JSON.parse(JSON.stringify(nat)) };
  };

  // Premier passage : une fiche par équipe (son match à domicile le plus proche), pas cinq.
  const p1 = await pass(NOW, null);
  assert.deepEqual(asked, ['7546200', '7546201']);
  assert.equal(p1.spread, 3);
  assert.deepEqual(p1.view, [['Thulin', '2026-12-23', null], ['Dendermonde', '2026-12-23', null], ['Thulin', null, 1], ['Dendermonde', null, 1], ['Thulin', null, 1]]);

  // Passage suivant : plus aucune fiche à lire, les mêmes salles (recalculées, pas recopiées).
  const p2 = await pass(NOW, p1.published);
  assert.deepEqual(asked, []);
  assert.deepEqual(p2.view, p1.view);

  // Le 25/01 : le match du 12/02 approche (18 jours), sa fiche est lue ; il est déplacé à Hensies.
  // Un seul match déplacé ne change pas la salle habituelle : le 12/03 reste à Thulin.
  const p3 = await pass('2027-01-25T08:00:00.000Z', p2.published);
  assert.deepEqual(asked, ['7546202']);
  assert.deepEqual(p3.view.slice(2), [['Hensies', '2027-01-25', null], ['Dendermonde', null, 1], ['Thulin', null, 1]]);

  // Le 25/02 : le 12/03 approche, lui aussi à Hensies. Deux des trois derniers matchs : la salle habituelle change.
  const p4 = await pass('2027-02-25T08:00:00.000Z', p3.published);
  assert.deepEqual(asked, ['7546204']);
  assert.equal(p4.nat.venues[usualHalls(p4.nat).get(`${p4.nat.series[0].id}|thulin`)].city, 'Hensies');
  assert.equal(p4.nat.venues[usualHalls(p4.nat).get(`${p4.nat.series[0].id}|dendermonde`)].city, 'Dendermonde');
});

test('salle de la liste tenue à la main ou fiche lue sans salle : jamais remplacée par la salle habituelle', () => {
  const g = (o) => ({ status: 'prevu', rid: '1', date: '2027-02-01', time: '20:00', venue: null, home: 'A', ...o });
  const nat = {
    id: 'nat',
    teams: { A: { name: 'Thulin' } },
    venues: { 'VL-X': { name: 'Hall', city: 'Thulin' }, 'NAT-Y': { name: 'Salle de la liste', city: 'Mons' } },
    series: [{ id: 1, games: [g({ id: 1, venue: 'VL-X', vs: '2026-12-23' }), g({ id: 2, venue: 'NAT-Y' }), g({ id: 3, vs: '2026-12-23' }), g({ id: 4 }), g({ id: 5, home: 'B' })] }],
  };
  assert.equal(spreadUsualHalls(nat), 1);
  assert.deepEqual(nat.series[0].games.map((x) => [x.venue, x.vh ?? null]), [['VL-X', null], ['NAT-Y', null], [null, null], ['VL-X', 1], [null, null]]);
});
