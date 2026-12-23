import assert from 'node:assert/strict';
import test from 'node:test';
import { compactProvince } from '../src/compact.mjs';
import { buildMessages, detectEvents, sendAll } from '../src/notify.mjs';

const T = (id, name) => ({ id, name, short: name.slice(0, 3) });
const V = (short, name, city) => ({ short, name, city });
const G = (id, o) => ({ id, ref: `R${id}`, week: 1, round: '1', forfeit: null, homeScore: null, awayScore: null, venue: V('A', 'Salle A', 'Ixelles'), status: 'prevu', time: '20:30', home: T(10, 'Alpha'), away: T(20, 'Beta'), ...o });
const data = (games, updatedAt = PREV_AT) => ({ version: 2, updatedAt, provinces: [compactProvince({ id: 'bbw', name: 'BBW', series: [{ id: 1, short: 'P1', name: 'Provinciale 1', ranking: [], games }] })] });
const MORNING = new Date('2026-12-12T13:40:00Z'); // 14h40 à Bruxelles : rappel d'un match à 20h30 (prévu à 14h30)
const PREV_AT = '2026-12-12T13:25:00Z'; // relevé précédent : 14h25
const EVENING = new Date('2026-12-12T22:40:00Z'); // 23h40

test('rien au premier relevé ni si le format change', () => {
  assert.deepEqual(detectEvents(null, data([G(1, { date: '2026-12-12' })]), MORNING), []);
  assert.deepEqual(detectEvents({ version: 1 }, data([G(1, { date: '2026-12-12' })]), MORNING), []);
});

test('résultat, remise, horaire, salle, rappel du matin', () => {
  const prev = data([
    G(1, { date: '2026-12-11' }),
    G(2, { date: '2026-12-19' }),
    G(3, { date: '2026-12-19', time: '20:00' }),
    G(4, { date: '2026-12-19' }),
    G(5, { date: '2026-12-12' }),
    G(6, { date: '2026-12-01', status: 'joue', homeScore: 1, awayScore: 0 }),
  ]);
  const next = data([
    G(1, { date: '2026-12-11', status: 'joue', homeScore: 5, awayScore: 3 }),
    G(2, { date: '2026-12-19', status: 'remis' }),
    G(3, { date: '2026-12-20', time: '18:00' }),
    G(4, { date: '2026-12-19', venue: V('B', 'Hall B', 'Uccle') }),
    G(5, { date: '2026-12-12' }),
    G(6, { date: '2026-12-01', status: 'joue', homeScore: 1, awayScore: 0 }),
    G(7, { date: '2026-12-01', status: 'joue', homeScore: 9, awayScore: 9 }), // nouveau dans le relevé : pas de notification
  ]);
  const ev = detectEvents(prev, next, MORNING);
  assert.deepEqual(ev.map((e) => `${e.gameId}:${e.kind}`), ['1:resultat', '2:remise', '3:horaire', '4:salle', '5:rappel']);
  assert.equal(ev[0].title, 'Alpha 5–3 Beta');
  assert.equal(ev[2].body, 'Alpha – Beta : maintenant dim. 20/12 à 18h00 (avant : sam. 19/12 à 20h00).');
  assert.equal(ev[3].body, 'Alpha – Beta (sam. 19/12 à 20h30) : Hall B, Uccle.');
  assert.equal(ev[4].body, '20h30 · Alpha – Beta · Salle A');
  assert.deepEqual(detectEvents(prev, next, EVENING).map((e) => e.kind), ['resultat', 'remise', 'horaire', 'salle']);
});

test('textes en néerlandais pour les téléphones réglés en NL', () => {
  const prev = data([G(1, { date: '2026-12-11' }), G(2, { date: '2026-12-19' }), G(3, { date: '2026-12-19', time: '20:00' }), G(5, { date: '2026-12-12' })]);
  const next = data([
    G(1, { date: '2026-12-11', status: 'forfait', homeScore: 0, awayScore: 5 }),
    G(2, { date: '2026-12-19', status: 'remis' }),
    G(3, { date: '2026-12-20', time: '18:00' }),
    G(5, { date: '2026-12-12' }),
  ]);
  const ev = detectEvents(prev, next, MORNING);
  assert.deepEqual(ev[0].tr.nl, { title: 'Alpha 0–5 Beta', body: 'Forfait · Provinciale 1' });
  assert.deepEqual(ev[1].tr.nl, { title: 'Wedstrijd uitgesteld', body: 'Alpha – Beta (za. 19/12) : nieuwe datum nog te bevestigen.' });
  assert.equal(ev[2].tr.nl.title, 'Uur gewijzigd');
  assert.equal(ev[2].tr.nl.body, 'Alpha – Beta : nu zo. 20/12 om 18u00 (eerst : za. 19/12 om 20u00).');
  assert.deepEqual(ev[3].tr.nl, { title: 'Wedstrijd vandaag', body: '20u30 · Alpha – Beta · Salle A' });
  const subs = [
    { token: 'F', teams: [10], prefs: { ...PREFS, rappel: true } },
    { token: 'N', teams: [10], prefs: { ...PREFS, rappel: true }, lang: 'nl' },
  ];
  const m = buildMessages(ev, subs);
  assert.equal(m.find((x) => x.to === 'F' && x.data.kind === 'remise').title, 'Match remis');
  assert.equal(m.find((x) => x.to === 'N' && x.data.kind === 'remise').title, 'Wedstrijd uitgesteld');
  const recap = buildMessages([1, 2, 3, 4, 5].map((i) => ({ ...ev[0], gameId: i })), [subs[1]]);
  assert.equal(recap[0].title, '5 nieuwtjes voor je ploegen');
  assert.ok(recap[0].body.startsWith('Alpha 0–5 Beta'));
});

const PREFS = { resultat: true, horaire: true, salle: true, remise: true, rappel: false };
const ev = (gameId, kind, teams = [10, 20]) => ({ gameId, kind, teams, title: `T${gameId}`, body: 'b' });

test('destinataires : équipes suivies, préférences, sans doublon', () => {
  const subs = [
    { token: 'A', teams: [10, 20], prefs: PREFS },
    { token: 'B', teams: [99], prefs: PREFS },
    { token: 'C', teams: [20], prefs: { ...PREFS, resultat: false } },
  ];
  const m = buildMessages([ev(1, 'resultat'), ev(2, 'rappel'), ev(3, 'salle')], subs);
  assert.deepEqual(m.map((x) => `${x.to}:${x.data.matchId}`), ['A:m-1', 'A:m-3', 'C:m-3']);
});

test('récapitulatif au-delà de 4 nouvelles', () => {
  const m = buildMessages([1, 2, 3, 4, 5].map((i) => ev(i, 'resultat')), [{ token: 'A', teams: [10], prefs: PREFS }]);
  assert.equal(m.length, 1);
  assert.equal(m[0].title, '5 nouvelles pour vos équipes');
  assert.deepEqual(m[0].data, { kind: 'recap' });
});

test('envoi par lots de 100 et jetons refusés', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const batch = JSON.parse(init.body);
    calls.push(batch.length);
    return { ok: true, json: async () => ({ data: batch.map((x) => (x.to === 'T5' ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' })) }) };
  };
  const msgs = Array.from({ length: 150 }, (_, i) => ({ to: `T${i}`, title: 't', body: 'b' }));
  const r = await sendAll(msgs, { fetchImpl });
  assert.deepEqual(calls, [100, 50]);
  assert.deepEqual(r, { ok: 149, failed: 1, invalid: ['T5'], foreign: 0 });
});

test('jeton d’une autre application : retiré, le lot repart pour les autres', async () => {
  const refuse = (batch) => {
    const other = batch.filter((x) => x.to.startsWith('X')).map((x) => x.to);
    if (!other.length) return null;
    const mine = batch.filter((x) => !x.to.startsWith('X')).map((x) => x.to);
    return { ok: false, json: async () => ({ errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS', details: { '@moi/app': [...new Set(mine)], '@autre/app': [...new Set(other)] } }] }) };
  };
  const calls = [];
  const fetchImpl = async (url, init) => {
    const batch = JSON.parse(init.body);
    calls.push(batch.map((x) => x.to).join(','));
    return refuse(batch) ?? { ok: true, json: async () => ({ data: batch.map(() => ({ status: 'ok' })) }) };
  };
  // Le téléphone X1 (autre application) a deux messages, au milieu de trois vrais téléphones.
  const msgs = ['A', 'X1', 'B', 'X1', 'C'].map((to) => ({ to, title: 't', body: 'b' }));
  const r = await sendAll(msgs, { fetchImpl, experience: '@moi/app' });
  assert.deepEqual(calls, ['A,X1,B,X1,C', 'A,B,C']);
  assert.deepEqual(r, { ok: 3, failed: 2, invalid: ['X1'], foreign: 2 });

  // Nom de l'app inconnu : le groupe le plus nombreux reçoit ses messages, rien n'est retiré de la base.
  calls.length = 0;
  const r2 = await sendAll(msgs, { fetchImpl });
  assert.deepEqual(calls, ['A,X1,B,X1,C', 'A,B,C']);
  assert.deepEqual(r2, { ok: 3, failed: 2, invalid: [], foreign: 2 });

  // Nom donné mais absent de la réponse (mauvais réglage) : jamais de retrait.
  const r3 = await sendAll(msgs, { fetchImpl, experience: '@erreur/app' });
  assert.deepEqual(r3.invalid, []);

  // Lot fait seulement de téléphones d'une autre application : rien envoyé, tous retirés.
  calls.length = 0;
  const r4 = await sendAll([{ to: 'X1' }, { to: 'X2' }], { fetchImpl: async (url, init) => { calls.push(1); return { ok: false, json: async () => ({ errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS', details: { '@autre/app': ['X1'], '@encore/app': ['X2'] } }] }) }; }, experience: '@moi/app' });
  assert.deepEqual([calls.length, r4.ok, r4.invalid.length], [1, 0, 0]);
});

test('panne passagère d’Expo : une deuxième tentative, puis abandon du lot seulement', async () => {
  let n = 0;
  const fetchImpl = async (url, init) => {
    n++;
    const batch = JSON.parse(init.body);
    if (n === 1) return { ok: false, json: async () => ({ errors: [{ code: 'INTERNAL_SERVER_ERROR' }] }) };
    if (n === 2) return { ok: true, json: async () => ({ data: batch.map(() => ({ status: 'ok' })) }) };
    throw new Error('réseau coupé');
  };
  const msgs = Array.from({ length: 150 }, (_, i) => ({ to: `T${i}` }));
  const r = await sendAll(msgs, { fetchImpl, pause: 0 });
  // Lot 1 : refusé puis accepté. Lot 2 : réseau coupé deux fois, abandonné sans faire échouer le passage.
  assert.deepEqual([n, r.ok, r.failed], [4, 100, 50]);
});

test('rappel : 6 h avant le match, jamais avant 9 h, une seule fois, jamais la nuit', async () => {
  const { reminderAt, brusselsInstant } = await import('../src/notify.mjs');
  const kinds = (prevAt, now, g) => detectEvents(data([G(5, g)], prevAt), data([G(5, g)]), new Date(now)).map((e) => e.kind);
  const g = { date: '2026-12-12', time: '20:30' };
  // Minuit et matin : rien (c'était le problème : rappel reçu à 0 h).
  assert.deepEqual(kinds('2026-12-11T22:50:00Z', '2026-12-11T23:05:00Z', g), []);
  assert.deepEqual(kinds('2026-12-12T07:00:00Z', '2026-12-12T07:15:00Z', g), []);
  // 14h30 à Bruxelles (UTC+1 en hiver) : le relevé qui passe ce moment envoie le rappel, le suivant non.
  assert.equal(new Date(reminderAt(g)).toISOString(), '2026-12-12T13:30:00.000Z');
  assert.deepEqual(kinds('2026-12-12T13:25:00Z', '2026-12-12T13:40:00Z', g), ['rappel']);
  assert.deepEqual(kinds('2026-12-12T13:40:00Z', '2026-12-12T13:55:00Z', g), []);
  // Relevés espacés : rappel au premier relevé après 14h30, tant que le match n'a pas commencé.
  assert.deepEqual(kinds('2026-12-12T10:00:00Z', '2026-12-12T17:00:00Z', g), ['rappel']);
  assert.deepEqual(kinds('2026-12-12T10:00:00Z', '2026-12-12T19:45:00Z', g), []);
  // Match à 14h : rappel à 9 h (pas 8 h). Heure inconnue : 9 h.
  assert.equal(new Date(reminderAt({ date: '2026-12-12', time: '14:00' })).toISOString(), '2026-12-12T08:00:00.000Z');
  assert.equal(new Date(reminderAt({ date: '2026-12-12', time: null })).toISOString(), '2026-12-12T08:00:00.000Z');
  // Heure d'été (UTC+2).
  assert.equal(new Date(brusselsInstant('2027-04-10', '20:30')).toISOString(), '2027-04-10T18:30:00.000Z');
  // Sans heure du relevé précédent : pas de rappel (pas de doublon possible).
  assert.deepEqual(kinds(null, '2026-12-12T13:40:00Z', g), []);
});

const provisional = (d, ...ids) => {
  for (const g of d.provinces[0].series[0].games) if (ids.includes(g.id)) g.prov = 1;
  return d;
};

test('score provisoire : pas de « résultat » avant le score définitif, puis les corrections', () => {
  const now = new Date('2027-01-16T21:40:00Z'); // 22h40 à Bruxelles
  const others = (fix = {}) => [
    G(2, { date: '2027-01-09', status: 'joue', homeScore: 2, awayScore: 2, ...fix[2] }),
    G(3, { date: '2026-10-01', status: 'joue', homeScore: 1, awayScore: 0, ...fix[3] }),
  ];
  const d0 = data([G(1, { date: '2027-01-16' }), ...others()]);
  // Score provisoire (feuille pas clôturée sur le site) : rien. Il change encore : toujours rien.
  const d1 = provisional(data([G(1, { date: '2027-01-16', status: 'joue', homeScore: 3, awayScore: 2 }), ...others()]), 1);
  assert.deepEqual(detectEvents(d0, d1, now), []);
  const d2 = provisional(data([G(1, { date: '2027-01-16', status: 'joue', homeScore: 4, awayScore: 2 }), ...others()]), 1);
  assert.deepEqual(detectEvents(d1, d2, now), []);
  // Définitif : un seul résultat, avec le bon score.
  const d3 = data([G(1, { date: '2027-01-16', status: 'joue', homeScore: 4, awayScore: 2 }), ...others()]);
  assert.deepEqual(detectEvents(d2, d3, now).map((e) => [e.kind, e.title, e.body]), [['resultat', 'Alpha 4–2 Beta', 'Résultat · Provinciale 1']]);
  // Score définitif corrigé plus tard : « Score corrigé », dans les deux langues. Match de plus de 60 jours : rien.
  const d4 = data([G(1, { date: '2027-01-16', status: 'joue', homeScore: 4, awayScore: 2 }), ...others({ 2: { status: 'forfait', homeScore: 5, awayScore: 0 }, 3: { homeScore: 3 } })]);
  const fix = detectEvents(d3, d4, now);
  assert.deepEqual(fix.map((e) => [e.gameId, e.kind, e.title, e.body]), [[2, 'resultat', 'Alpha 5–0 Beta', 'Score corrigé (avant : 2–2) · Forfait · Provinciale 1']]);
  assert.equal(fix[0].tr.nl.body, 'Score aangepast (eerst : 2–2) · Forfait · Provinciale 1');
  // Ancienne règle : un score provisoire d'avant le 23/12/2026 est déjà parti comme résultat, pas de deuxième envoi.
  const old = (p) => (p ? provisional : (x) => x)(data([G(1, { date: '2026-12-20', status: 'joue', homeScore: 3, awayScore: 2 })]), 1);
  assert.deepEqual(detectEvents(old(true), old(false), now), []);
});

test('heures calmes : rien entre 0 h 30 et 7 h, tout part au premier relevé du matin', async () => {
  const { planEvents } = await import('../src/notify.mjs');
  const { decide, isQuiet } = await import('../src/gate.mjs');
  // Hiver : Bruxelles = UTC + 1. Été : UTC + 2.
  const quiet = (t) => isQuiet(new Date(t));
  assert.deepEqual(['2027-01-16T23:29:00Z', '2027-01-16T23:30:00Z', '2027-01-17T05:59:00Z', '2027-01-17T06:00:00Z'].map(quiet), [false, true, true, false]);
  assert.deepEqual(['2027-06-16T22:29:00Z', '2027-06-16T22:30:00Z', '2027-06-17T04:59:00Z', '2027-06-17T05:00:00Z'].map(quiet), [false, true, true, false]);
  const at = (t) => new Date(t);
  const d0 = data([G(1, { date: '2027-01-16' }), G(2, { date: '2027-01-20' }), G(3, { date: '2027-01-21' })], '2027-01-16T23:20:00Z');
  // 1 h 45 : un score arrive, un match est remis. Rien ne part ; l'état d'avant la nuit est gardé.
  const d1 = data([G(1, { date: '2027-01-16', status: 'joue', homeScore: 3, awayScore: 2 }), G(2, { date: '2027-01-20', status: 'remis' }), G(3, { date: '2027-01-21' })], '2027-01-17T00:45:00Z');
  const p1 = planEvents(d0, d1, at('2027-01-17T00:45:00Z'));
  assert.deepEqual(p1.events, []);
  assert.deepEqual(p1.hold.games, { 1: { s: 'prevu', d: '2027-01-16', t: '20:30', h: null, a: null, v: 'A' }, 2: { s: 'prevu', d: '2027-01-20', t: '20:30', h: null, a: null, v: 'A' } });
  d1.hold = p1.hold;
  // 3 h : le score est corrigé, le match remis reçoit déjà sa nouvelle date. Toujours rien, même état gardé.
  const night = [G(1, { date: '2027-01-16', status: 'joue', homeScore: 4, awayScore: 2 }), G(2, { date: '2027-01-27', time: '21:00' }), G(3, { date: '2027-01-21' })];
  const d2 = data(night, '2027-01-17T02:00:00Z');
  const p2 = planEvents(d1, d2, at('2027-01-17T02:00:00Z'));
  assert.deepEqual(p2.events, []);
  assert.deepEqual(p2.hold, p1.hold);
  d2.hold = p2.hold;
  // Le robot ne repasse pas exprès pendant la nuit, mais dès 7 h.
  assert.equal(decide(d2, at('2027-01-17T02:10:00Z')).go, false);
  const g = decide(d2, at('2027-01-17T06:05:00Z'));
  assert.deepEqual([g.go, g.held], [true, 2]);
  // 7 h 05 : une notification par match, avec le dernier état (le bon score, la nouvelle date).
  const d3 = data(night, '2027-01-17T06:05:00Z');
  const p3 = planEvents(d2, d3, at('2027-01-17T06:05:00Z'));
  assert.equal(p3.hold, null);
  assert.deepEqual(p3.events.map((e) => [e.gameId, e.kind, e.title]), [[1, 'resultat', 'Alpha 4–2 Beta'], [2, 'horaire', "Changement d'horaire"]]);
  assert.equal(p3.events[1].body, 'Alpha – Beta : maintenant mer. 27/01 à 21h00 (avant : mer. 20/01 à 20h30).');
  // Relevé suivant : plus rien à dire.
  assert.deepEqual(planEvents(d3, data(night, '2027-01-17T06:20:00Z'), at('2027-01-17T06:20:00Z')), { events: [], hold: null });
  // Un changement annulé pendant la nuit : rien au matin.
  const d4 = data([G(1, { date: '2027-01-16' }), G(2, { date: '2027-01-20' }), G(3, { date: '2027-01-21' })], '2027-01-17T06:05:00Z');
  assert.deepEqual(planEvents(d2, d4, at('2027-01-17T06:05:00Z')), { events: [], hold: null });
});

test('première salle d’un match (il n’en avait pas) : aucune notification', () => {
  // Les salles des matchs nationaux arrivent d'un coup (lues sur les fiches officielles) : ce n'est pas un changement.
  const prev = data([G(1, { date: '2026-12-19', venue: null }), G(2, { date: '2026-12-26', venue: null })]);
  const next = data([G(1, { date: '2026-12-19', venue: V('B', 'Hall B', 'Uccle') }), G(2, { date: '2026-12-26', venue: V('C', 'Hall C', 'Mons') })]);
  assert.deepEqual(detectEvents(prev, next, MORNING), []);
  assert.deepEqual(detectEvents(prev, next, EVENING), []);
  // Une vraie salle qui change reste annoncée.
  assert.deepEqual(detectEvents(next, data([G(1, { date: '2026-12-19', venue: V('D', 'Hall D', 'Uccle') }), G(2, { date: '2026-12-26', venue: V('C', 'Hall C', 'Mons') })]), MORNING).map((e) => `${e.gameId}:${e.kind}`), ['1:salle']);
});

test('salle habituelle seulement supposée : pas d’annonce tant que la fiche du match ne l’a pas confirmée', () => {
  const guess = (d) => {
    d.provinces[0].series[0].games[0].vh = 1;
    return d;
  };
  const prev = guess(data([G(1, { date: '2026-12-26' })])); // salle A, supposée (salle habituelle de l'équipe)
  // La salle habituelle de l'équipe change : la supposition change, rien n'est annoncé.
  assert.deepEqual(detectEvents(prev, guess(data([G(1, { date: '2026-12-26', venue: V('B', 'Hall B', 'Uccle') })])), MORNING), []);
  // La fiche du match confirme la salle supposée : rien.
  assert.deepEqual(detectEvents(prev, data([G(1, { date: '2026-12-26' })]), MORNING), []);
  // La fiche du match donne une autre salle : annoncée.
  assert.deepEqual(detectEvents(prev, data([G(1, { date: '2026-12-26', venue: V('B', 'Hall B', 'Uccle') })]), MORNING).map((e) => e.kind), ['salle']);
});

test('même salle sous un nouveau code (salle déjà connue reconnue après coup) : aucune annonce', () => {
  const alias = (d, va) => {
    d.provinces[0].va = va;
    return d;
  };
  const prev = data([G(1, { date: '2026-12-26', venue: V('VL-1', 'Sporthal Maasmechelen Helix', 'Maasmechelen') })]);
  const next = () => data([G(1, { date: '2026-12-26', venue: V('NAT-HELX', 'Sporthal De Helix', 'Maasmechelen') })]);
  // Le robot a réuni les deux codes : ce n'est pas un changement de salle.
  assert.deepEqual(detectEvents(prev, alias(next(), { 'VL-1': 'NAT-HELX' }), MORNING), []);
  // Sans cette trace, ou vers une autre salle que celle de la trace : c'est un vrai changement.
  assert.deepEqual(detectEvents(prev, next(), MORNING).map((e) => e.kind), ['salle']);
  assert.deepEqual(detectEvents(prev, alias(next(), { 'VL-1': 'JETT' }), MORNING).map((e) => e.kind), ['salle']);
});

test('championnat suivi : résultats de la série seulement, sans doublon avec une équipe suivie', () => {
  const events = [
    { ...ev(1, 'resultat', [10, 20]), series: 77 },
    { ...ev(2, 'resultat', [30, 40]), series: 77 },
    { ...ev(3, 'rappel', [30, 40]), series: 77 },
    { ...ev(4, 'resultat', [50, 60]), series: 88 },
  ];
  const subs = [
    { token: 'S', teams: [], series: [77], prefs: { ...PREFS, rappel: true } },
    { token: 'B', teams: [10], series: [77], prefs: PREFS },
    { token: 'O', teams: [], series: [77], prefs: { ...PREFS, resultat: false } },
    { token: 'A', teams: [50], prefs: PREFS },
  ];
  const m = buildMessages(events, subs);
  assert.deepEqual(m.filter((x) => x.to === 'S').map((x) => x.data.matchId), ['m-1', 'm-2']);
  assert.deepEqual(m.filter((x) => x.to === 'B').map((x) => x.data.matchId), ['m-1', 'm-2']);
  assert.equal(m.filter((x) => x.to === 'O').length, 0);
  assert.deepEqual(m.filter((x) => x.to === 'A').map((x) => x.data.matchId), ['m-4']);
});
