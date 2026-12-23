import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNational } from '../src/rbfa.mjs';
import { applyLive, knownHalls, mergeKnownHalls, mergeSameAddress, spreadHomeVenues, spreadUsualHalls, usualHalls, venueLookupsDue, venueOf } from '../src/bfl.mjs';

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
  // was : le code que cette fiche donnerait sans la liste des salles connues.
  const own = venueOf({ name: 'Salle Omnisports THULIN', city: 'Thulin' }).code;
  assert.deepEqual(venueOf({ name: 'Salle Omnisports THULIN', city: 'Thulin' }, known), { code: 'THUL', venue: { name: 'Hall omnisports de Thulin', city: 'Thulin' }, was: own });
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
  // La fiche ne donnait pas d'adresse : la demande est notée (ad), elle ne sera pas refaite.
  assert.deepEqual(nat.venues.THUL, { name: 'Hall de Thulin', city: 'Thulin', ad: '2026-12-23' });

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

test('salle de la liste tenue à la main : jamais remplacée par la fiche, on n’y prend que l’adresse', async () => {
  const homes = { teams: { '2A|Thulin': 'NAT-THUL' } };
  const build = () => {
    const nat = buildNational([row()], [], NOW, homes);
    nat.venues['NAT-THUL'] = { name: 'Salle de la liste', city: 'Thulin' };
    return nat;
  };
  const known = knownHalls([['NAT-THUL', { name: 'Salle de la liste', city: 'Thulin' }]]);
  // La fiche nomme une salle d'une autre commune : rien n'est repris ; la demande est notée (ad) et n'est pas refaite.
  const nat = build();
  let asked = 0;
  const other = async () => { asked++; return sheet({ name: 'Autre salle', city: 'Mons', address: 'Rue de Mons 5', postalCode: '7000' }); };
  const first = await applyLive(nat, { '2A': [live()] }, null, { now: NOW, fetchGoals: other, venues: true, venueLookups: 5, knownVenues: known });
  assert.equal(asked, 1);
  assert.deepEqual(first.venuesOther, ['NAT-THUL « Salle de la liste » ≠ fiche « Autre salle », Mons']);
  assert.deepEqual([nat.series[0].games[0].venue, nat.series[0].games[0].vs], ['NAT-THUL', undefined]);
  assert.deepEqual(nat.venues, { 'NAT-THUL': { name: 'Salle de la liste', city: 'Thulin', ad: '2026-12-23' } });
  const again = await applyLive(nat, { '2A': [live()] }, null, { now: NOW, fetchGoals: other, venues: true, venueLookups: 5, knownVenues: known });
  assert.equal(asked, 1);
  assert.deepEqual(again.venuesOther, []);
  // Autre nom sur la fiche, même commune : c'est le match à domicile de l'équipe, l'adresse de sa fiche est gardée
  // (la salle de la liste reste), et l'écart est noté pour relire la liste.
  const town = build();
  const t = await applyLive(town, { '2A': [live()] }, null, { now: NOW, fetchGoals: async () => sheet({ name: 'Hall omnisports', city: 'THULIN', address: 'Rue du Hall 1', postalCode: '7350' }), venues: true, venueLookups: 5, knownVenues: known });
  assert.deepEqual([town.series[0].games[0].venue, town.series[0].games[0].vs], ['NAT-THUL', undefined]);
  assert.deepEqual(town.venues, { 'NAT-THUL': { name: 'Salle de la liste', city: 'Thulin', street: 'Rue du Hall 1', zip: '7350' } });
  assert.deepEqual(t.venuesOther, ['NAT-THUL « Salle de la liste » ≠ fiche « Hall omnisports », THULIN']);
  // La fiche nomme bien cette salle : son adresse est gardée, la salle et le match ne changent pas.
  const same = build();
  const r = await applyLive(same, { '2A': [live()] }, null, { now: NOW, fetchGoals: async () => sheet({ name: 'Salle de la Liste', city: 'Thulin', address: 'Rue du Hall 1', postalCode: '7350' }), venues: true, venueLookups: 5, knownVenues: known });
  assert.deepEqual([r.venuesAsked, r.venuesFound], [1, 1]);
  assert.deepEqual([same.series[0].games[0].venue, same.series[0].games[0].vs], ['NAT-THUL', undefined]);
  assert.deepEqual(same.venues, { 'NAT-THUL': { name: 'Salle de la liste', city: 'Thulin', street: 'Rue du Hall 1', zip: '7350' } });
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

test('salle d’une fiche : adresse gardée, étiquette « Cmp: » retirée, même salle reconnue malgré un nom écrit autrement', () => {
  // Adresse de la fiche : rue et numéro, code postal (4 chiffres).
  const plain = venueOf({ name: 'Salle Walraevens', city: 'Morlanwelz' });
  assert.deepEqual(venueOf({ name: 'Salle Walraevens', city: 'Morlanwelz', postalCode: '7140', address: "Rue de l'Enseignement 1", pitchCode: '1' }), {
    code: plain.code,
    venue: { name: 'Salle Walraevens', city: 'Morlanwelz' },
    address: { street: "Rue de l'Enseignement 1", zip: '7140' },
  });
  assert.deepEqual(venueOf({ name: 'X Arena', city: 'Mons', address: ' Rue  Y 2 ', postalCode: 'B-7000' }).address, { street: 'Rue Y 2' });
  assert.equal(plain.address, undefined);
  // « Cmp: » : retiré du nom publié ; le code reste celui du nom tel que la fédération l'écrit.
  const cmp = venueOf({ name: 'Cmp: Salle Omnisports', city: 'Hensies' });
  assert.equal(cmp.venue.name, 'Salle Omnisports');
  assert.notEqual(cmp.code, venueOf({ name: 'Salle Omnisports', city: 'Hensies' }).code);

  const known = knownHalls([
    ['NAT-HELX', { name: 'Sporthal De Helix', city: 'Maasmechelen' }],
    ['NAT-GARE', { name: 'Complexe sportif de la Garenne', city: 'Charleroi' }],
    ['NAT-ROOI', { name: 'Sporthal Het Rooi', city: 'Berchem' }],
    ['JETT', { name: 'Salle omnisports', city: 'Jette', street: 'Avenue du Comte de Jette 3', zip: '1090' }],
    ['SOI1', { name: 'Centre sportif', city: 'Auderghem', street: 'Chaussée de Wavre 2057', zip: '1160' }],
    ['SOI2', { name: 'Centre sportif (salle 2)', city: 'Auderghem', street: 'Chaussée de Wavre 2057', zip: '1160' }],
    ['VL-ABC', { name: 'Sporthal Kiel', city: 'Antwerpen 2' }],
  ]);
  // Nom de la commune dans le nom de la salle, deux mots collés par une faute de frappe.
  assert.equal(venueOf({ name: 'Sporthal Maasmechelen Helix', city: 'Maasmechelen' }, known).code, 'NAT-HELX');
  assert.equal(venueOf({ name: 'Cmp:Complexe Sportifla Garenne', city: 'Charleroi' }, known).code, 'NAT-GARE');
  assert.equal(venueOf({ name: 'Sporthal Het Rooi Berchem', city: 'Berchem' }, known).code, 'NAT-ROOI');
  // Une autre salle du même complexe reste à part.
  assert.match(venueOf({ name: 'Sporthal Het Rooi 2', city: 'Berchem' }, known).code, /^VL-/);
  // Nom différent mais même adresse (code postal, numéro, rue) : la salle connue, avec l'adresse de la fiche.
  assert.deepEqual(venueOf({ name: 'Salle Omnisports De Jette', city: 'Jette', address: 'Av. du Comte de Jette 3', postalCode: '1090' }, known), {
    code: 'JETT',
    venue: { name: 'Salle omnisports', city: 'Jette' },
    address: { street: 'Av. du Comte de Jette 3', zip: '1090' },
    was: venueOf({ name: 'Salle Omnisports De Jette', city: 'Jette' }).code,
  });
  // Autre numéro, ou deux salles connues à la même adresse : pas de fusion.
  assert.match(venueOf({ name: 'Salle Omnisports De Jette', city: 'Jette', address: 'Avenue du Comte de Jette 30', postalCode: '1090' }, known).code, /^VL-/);
  assert.match(venueOf({ name: 'C.Sp. Forêt De Soignes', city: 'Auderghem', address: 'Chaussée de Wavre 2057', postalCode: '1160' }, known).code, /^VL-/);
  // Une salle lue sur une fiche (code VL-…) ne sert jamais de référence par son nom.
  assert.notEqual(venueOf({ name: 'Sporthal Kiel', city: 'Antwerpen 2' }, known).code, 'VL-ABC');
});

test('adresse des salles : une fiche par salle sans adresse, puis plus jamais', async () => {
  const rows = [row({ DATE: '15/02/2027', MD: '14' }), row({ DATE: '22/02/2027', MD: '15' })];
  const site = [live({ id: '7546110', startTime: '2027-02-15T20:00:00' }), live({ id: '7546111', startTime: '2027-02-22T20:00:00' })];
  const pass = async (prev, location) => {
    const nat = buildNational(rows, [], NOW);
    const asked = [];
    const r = await applyLive(nat, { '2A': site }, prev, { now: NOW, fetchGoals: async (id) => { asked.push(id); return sheet(location); }, venues: true, venueLookups: 5 });
    spreadUsualHalls(nat);
    return { nat: JSON.parse(JSON.stringify(nat)), asked, r };
  };
  // Données publiées avant que le robot ne garde les adresses : salle lue sur la fiche du premier match, sans rue.
  const old = await pass(null, { name: 'Hall de Thulin', city: 'Thulin' });
  const code = old.nat.series[0].games[0].venue;
  assert.deepEqual(old.asked, ['7546110']);
  delete old.nat.venues[code].ad;
  // Passage suivant : la fiche du match le plus proche dans cette salle est relue une fois, pour l'adresse.
  const withStreet = await pass(old.nat, { name: 'Hall de Thulin', city: 'Thulin', address: 'Rue du Hall 12', postalCode: '7350' });
  assert.deepEqual(withStreet.asked, ['7546110']);
  assert.deepEqual(withStreet.nat.venues[code], { name: 'Hall de Thulin', city: 'Thulin', street: 'Rue du Hall 12', zip: '7350' });
  assert.deepEqual(withStreet.nat.series[0].games.map((g) => [g.venue, g.vh]), [[code, undefined], [code, 1]]);
  // Ensuite : l'adresse est gardée, plus aucune fiche.
  const after = await pass(withStreet.nat, { name: 'Hall de Thulin', city: 'Thulin' });
  assert.deepEqual(after.asked, []);
  assert.deepEqual(after.nat.venues[code], { name: 'Hall de Thulin', city: 'Thulin', street: 'Rue du Hall 12', zip: '7350' });
  // Fiche sans adresse : la demande est notée (ad) et n'est pas refaite au passage suivant.
  const none = await pass(old.nat, { name: 'Hall de Thulin', city: 'Thulin' });
  assert.deepEqual(none.asked, ['7546110']);
  assert.deepEqual(none.nat.venues[code], { name: 'Hall de Thulin', city: 'Thulin', ad: '2026-12-23' });
  assert.deepEqual((await pass(none.nat, { name: 'Hall de Thulin', city: 'Thulin' })).asked, []);
});

test('salle lue sur une fiche mais déjà connue sous un autre code : une seule salle', () => {
  const known = knownHalls([
    ['NAT-HELX', { name: 'Sporthal De Helix', city: 'Maasmechelen' }],
    ['JETT', { name: 'Salle omnisports', city: 'Jette', street: 'Avenue du Comte de Jette 3', zip: '1090' }],
  ]);
  const prov = {
    id: 'nat',
    venues: {
      'NAT-HELX': { name: 'Sporthal De Helix', city: 'Maasmechelen' },
      'VL-1': { name: 'Sporthal Maasmechelen Helix', city: 'Maasmechelen', street: 'Koninginnelaan 1', zip: '3630' },
      'VL-2': { name: 'Cmp: Salle Omnisports De Jette', city: 'Jette', street: 'Avenue du Comte de Jette 3', zip: '1090' },
      'VL-3': { name: 'Cmp: Salle Omnisports', city: 'Hensies' },
    },
    series: [{ games: [{ id: 1, venue: 'NAT-HELX' }, { id: 2, venue: 'VL-1', vs: '2026-12-23' }, { id: 3, venue: 'VL-1', vh: 1 }, { id: 4, venue: 'VL-2', vs: '2026-12-23' }, { id: 5, venue: 'VL-3' }, { id: 6, venue: null }] }],
  };
  // Deux salles réunies ; l'adresse lue suit ; la trace des anciens codes s'ajoute à celle déjà publiée.
  assert.equal(mergeKnownHalls(prov, known, { va: { 'VL-0': 'SOUM' } }), 2);
  assert.deepEqual(prov.series[0].games.map((g) => g.venue), ['NAT-HELX', 'NAT-HELX', 'NAT-HELX', 'JETT', 'VL-3', null]);
  assert.deepEqual(prov.venues, {
    'NAT-HELX': { name: 'Sporthal De Helix', city: 'Maasmechelen', street: 'Koninginnelaan 1', zip: '3630' },
    JETT: { name: 'Salle omnisports', city: 'Jette', street: 'Avenue du Comte de Jette 3', zip: '1090' },
    'VL-3': { name: 'Salle Omnisports', city: 'Hensies' },
  });
  assert.deepEqual(prov.va, { 'VL-0': 'SOUM', 'VL-1': 'NAT-HELX', 'VL-2': 'JETT' });
  // Passage suivant : plus rien à réunir, la trace reste.
  assert.equal(mergeKnownHalls(prov, known, { va: prov.va }), 0);
  assert.deepEqual(prov.va, { 'VL-0': 'SOUM', 'VL-1': 'NAT-HELX', 'VL-2': 'JETT' });
  // Sans salle connue : rien ne change, pas de trace.
  const alone = { venues: { 'VL-9': { name: 'Sporthal Kiel', city: 'Antwerpen 2' } }, series: [{ games: [{ id: 1, venue: 'VL-9' }] }] };
  assert.equal(mergeKnownHalls(alone, knownHalls([]), null), 0);
  assert.deepEqual([alone.va, alone.series[0].games[0].venue], [undefined, 'VL-9']);
});

test('deux salles à la même adresse sous deux codes : une seule salle, la même en Nationale et en Flandre', () => {
  const g = (id, venue) => ({ id, venue });
  const nat = {
    id: 'nat',
    venues: {
      'VL-STAD': { name: 'Sportcampus Stadspark Turnhout', city: 'Turnhout', street: 'Parklaan 54', zip: '2300' },
      'VL-SPOR': { name: 'Sportcampus Sportpark Turnhout', city: 'Turnhout', street: 'PARKLAAN, 54', zip: '2300' },
      'VL-KIEL': { name: 'Sporthal Kiel', city: 'Antwerpen 2', street: 'Emiel Vloorsstraat 2', zip: '2020' },
      'VL-NOAD': { name: 'Salle sans adresse', city: 'Turnhout' },
      'VL-NOZIP': { name: 'Zaal zonder postcode', city: 'Turnhout', street: 'Parklaan 54' },
      'VL-NR': { name: 'Zaal ander nummer', city: 'Turnhout', street: 'Parklaan 56', zip: '2300' },
    },
    series: [{ games: [g(1, 'VL-STAD'), g(2, 'VL-STAD'), g(3, 'VL-SPOR'), g(4, 'VL-KIEL'), g(5, 'VL-NOAD'), g(6, 'VL-NOZIP'), g(7, 'VL-NR'), g(8, null)] }],
  };
  const vl = {
    id: 'vl',
    venues: { 'VL-SPOR': { name: 'Sportcampus Sportpark Turnhout', city: 'Turnhout', street: 'Parklaan 54', zip: '2300' } },
    series: [{ games: [g(11, 'VL-SPOR'), g(12, 'VL-SPOR'), g(13, 'VL-SPOR')] }],
  };
  // « Sportpark » reçoit le plus de matchs (1 + 3 contre 2) : c'est elle qui reste, dans les deux provinces.
  assert.equal(mergeSameAddress([nat, vl]), 1);
  assert.deepEqual(nat.series[0].games.map((x) => x.venue), ['VL-SPOR', 'VL-SPOR', 'VL-SPOR', 'VL-KIEL', 'VL-NOAD', 'VL-NOZIP', 'VL-NR', null]);
  assert.deepEqual(Object.keys(nat.venues).sort(), ['VL-KIEL', 'VL-NOAD', 'VL-NOZIP', 'VL-NR', 'VL-SPOR']);
  assert.deepEqual(nat.va, { 'VL-STAD': 'VL-SPOR' });
  assert.deepEqual([vl.va, vl.series[0].games.map((x) => x.venue)], [undefined, ['VL-SPOR', 'VL-SPOR', 'VL-SPOR']]);
  // Passage suivant : rien à refaire. Une fiche renomme la salle « Stadspark » : elle revient, et repart vers la salle gardée
  // (celle qui a déjà servi de salle gardée, même si l'autre recevait plus de matchs).
  assert.equal(mergeSameAddress([nat, vl]), 0);
  nat.venues['VL-STAD'] = { name: 'Sportcampus Stadspark Turnhout', city: 'Turnhout', street: 'Parklaan 54', zip: '2300' };
  for (const x of nat.series[0].games.slice(0, 3)) x.venue = 'VL-STAD';
  vl.series[0].games.length = 0;
  delete vl.venues['VL-SPOR'];
  nat.venues['VL-SPOR'] = { name: 'Sportcampus Sportpark Turnhout', city: 'Turnhout', street: 'Parklaan 54', zip: '2300' };
  nat.series[0].games.push(g(9, 'VL-SPOR'));
  assert.equal(mergeSameAddress([nat, vl]), 1);
  assert.deepEqual([nat.series[0].games.slice(0, 3).map((x) => x.venue), nat.va, nat.venues['VL-STAD']], [['VL-SPOR', 'VL-SPOR', 'VL-SPOR'], { 'VL-STAD': 'VL-SPOR' }, undefined]);
});

test('même adresse qu’une salle déjà connue : la salle connue reste ; deux salles connues à la même adresse : on ne touche à rien', () => {
  const nat = {
    id: 'nat',
    venues: {
      SOUM: { name: 'Complexe sportif', city: 'Soumagne', street: 'Avenue de la Coopération 12', zip: '4630' },
      'VL-SOUM': { name: 'Hall De Soumagne', city: 'Soumagne', street: 'Av. de la Cooperation 12', zip: '4630' },
      SOI1: { name: 'Forêt de Soignes 1', city: 'Auderghem', street: 'Chaussée de Wavre 2057', zip: '1160' },
      SOI2: { name: 'Forêt de Soignes 2', city: 'Auderghem', street: 'Chaussée de Wavre 2057', zip: '1160' },
      'VL-SOI': { name: 'Centre sportif de la Forêt de Soignes', city: 'Auderghem', street: 'Chaussée de Wavre 2057', zip: '1160' },
    },
    series: [{ games: [{ id: 1, venue: 'SOUM' }, { id: 2, venue: 'VL-SOUM' }, { id: 3, venue: 'VL-SOUM' }, { id: 4, venue: 'SOI1' }, { id: 5, venue: 'SOI2' }, { id: 6, venue: 'VL-SOI' }] }],
    va: { 'VL-OLD': 'VL-SOUM' },
  };
  assert.equal(mergeSameAddress([nat, null]), 1);
  assert.deepEqual(nat.series[0].games.map((x) => x.venue), ['SOUM', 'SOUM', 'SOUM', 'SOI1', 'SOI2', 'VL-SOI']);
  // Trace : la chaîne est raccourcie (VL-OLD → VL-SOUM → SOUM).
  assert.deepEqual(nat.va, { 'VL-OLD': 'SOUM', 'VL-SOUM': 'SOUM' });
  assert.deepEqual(Object.keys(nat.venues).sort(), ['SOI1', 'SOI2', 'SOUM', 'VL-SOI']);
  // Un code redevenu une salle à part entière (autre adresse) sort de la trace.
  nat.venues['VL-OLD'] = { name: 'Autre salle', city: 'Soumagne', street: 'Rue Haute 1', zip: '4630' };
  nat.venues['VL-X'] = { name: 'Encore une autre', city: 'Soumagne', street: 'Rue Haute 1', zip: '4630' };
  nat.series[0].games.push({ id: 7, venue: 'VL-OLD' }, { id: 8, venue: 'VL-OLD' }, { id: 9, venue: 'VL-X' });
  assert.equal(mergeSameAddress([nat]), 1);
  assert.deepEqual(nat.va, { 'VL-SOUM': 'SOUM', 'VL-X': 'VL-OLD' });
});

test('salle déjà publiée, lue sur une fiche : une nouvelle fiche qui la nomme autrement, à la même adresse, la retrouve', () => {
  const published = [
    ['VL-WALR', { name: 'Salle Walraevens', city: 'Morlanwelz', street: "Rue de l'Enseignement 1", zip: '7140' }],
    ['VL-A', { name: 'Zaal A', city: 'Genk', street: 'Sportlaan 4', zip: '3600' }],
    ['VL-B', { name: 'Zaal B', city: 'Genk', street: 'Sportlaan 4', zip: '3600' }],
    ['VL-BAY', { name: 'Complex Sportif Lea Bayekula', city: 'Anderlecht', street: 'Rue du Bien-Etre 15', zip: '1070' }],
    ['BAYU', { name: 'Salle de sports Léa Bayukela', city: 'Anderlecht', street: 'Rue du Bien-Être 15', zip: '1070' }],
  ];
  const known = knownHalls(published);
  const at = (name, city, address, postalCode) => venueOf({ name, city, address, postalCode }, known);
  // Même adresse, autre nom : la salle déjà publiée, avec son nom.
  assert.deepEqual(at('Hall Omnisports Morlanwelz', 'Morlanwelz', "Rue de l'Enseignement, 1", '7140'), { code: 'VL-WALR', venue: { name: 'Salle Walraevens', city: 'Morlanwelz' }, address: { street: "Rue de l'Enseignement, 1", zip: '7140' }, was: venueOf({ name: 'Hall Omnisports Morlanwelz', city: 'Morlanwelz' }).code });
  // Jamais par son nom seul (pas d'adresse sur la fiche) : une salle lue sur une fiche n'est pas une référence par son nom.
  assert.equal(venueOf({ name: 'Salle Walraevens 2', city: 'Morlanwelz' }, known).code.startsWith('VL-'), true);
  assert.notEqual(venueOf({ name: 'Salle Walraevens 2', city: 'Morlanwelz' }, known).code, 'VL-WALR');
  // Deux salles publiées à la même adresse : dans le doute, aucune (elles sont réunies en fin de passage).
  assert.notEqual(at('Zaal C', 'Genk', 'Sportlaan 4', '3600').code, 'VL-A');
  assert.notEqual(at('Zaal C', 'Genk', 'Sportlaan 4', '3600').code, 'VL-B');
  // Une salle connue passe toujours devant une salle lue sur une fiche, quel que soit l'ordre de la liste.
  assert.equal(at('Sporthal X', 'Anderlecht', 'Rue du Bien-Etre 15', '1070').code, 'BAYU');
  assert.equal(venueOf({ name: 'Sporthal X', city: 'Anderlecht', address: 'Rue du Bien-Etre 15', postalCode: '1070' }, knownHalls([...published].reverse())).code, 'BAYU');
});

test('fiche qui nomme une salle déjà connue (même adresse) : le code sous lequel elle était publiée disparaît', async () => {
  const rows = [row({ DATE: '15/02/2027', MD: '14' }), row({ DATE: '22/02/2027', MD: '15' })];
  const site = [live({ id: '7546110', startTime: '2027-02-15T20:00:00' }), live({ id: '7546111', startTime: '2027-02-22T20:00:00' })];
  const known = knownHalls([['THUL', { name: 'Salle communale', city: 'Thulin', street: 'Rue du Hall 12', zip: '7350' }]]);
  const pass = async (prev, location) => {
    const nat = buildNational(rows, [], NOW);
    await applyLive(nat, { '2A': site }, prev, { now: NOW, fetchGoals: async () => sheet(location), venues: true, venueLookups: 5, knownVenues: known });
    spreadUsualHalls(nat);
    const merged = mergeKnownHalls(nat, known, prev);
    return { nat: JSON.parse(JSON.stringify(nat)), merged };
  };
  // Publié avant que le robot ne garde les adresses : la fiche ne donnait que le nom, écrit autrement que la salle connue.
  const old = await pass(null, { name: 'Hall de Thulin', city: 'Thulin' });
  const code = old.nat.series[0].games[0].venue;
  assert.match(code, /^VL-/);
  assert.deepEqual([old.merged, old.nat.va, old.nat.vaSeen], [0, undefined, undefined]);
  delete old.nat.venues[code].ad;
  // La fiche relue donne l'adresse : c'est la salle connue. Tous les matchs y passent, l'ancien code est tracé.
  const next = await pass(old.nat, { name: 'Hall de Thulin', city: 'Thulin', address: 'Rue du Hall, 12', postalCode: '7350' });
  assert.equal(next.merged, 1);
  assert.deepEqual(next.nat.series[0].games.map((g) => [g.venue, g.vh]), [['THUL', undefined], ['THUL', 1]]);
  assert.deepEqual(next.nat.venues, { THUL: { name: 'Salle communale', city: 'Thulin', street: 'Rue du Hall, 12', zip: '7350' } });
  assert.deepEqual([next.nat.va, next.nat.vaSeen], [{ [code]: 'THUL' }, undefined]);
  // Passage suivant : rien ne bouge, la trace reste.
  const after = await pass(next.nat, { name: 'Hall de Thulin', city: 'Thulin', address: 'Rue du Hall, 12', postalCode: '7350' });
  assert.deepEqual([after.merged, after.nat.va, after.nat.series[0].games.map((g) => g.venue)], [0, { [code]: 'THUL' }, ['THUL', 'THUL']]);
});
