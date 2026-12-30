import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, minutesSinceKickoff, minutesSinceVoteEnd } from '../src/gate.mjs';

// 16 décembre 2026, 22 h 30 à Bruxelles (heure d'hiver = UTC+1).
const NOW = new Date('2026-12-16T21:30:00Z');
const data = (games, updatedMinAgo) => ({ updatedAt: new Date(NOW.getTime() - updatedMinAgo * 60000).toISOString(), provinces: [{ series: [{ games }] }] });
const g = (date, time, status = 'prevu', hs = null) => ({ date, time, status, hs, as: hs });

test('minutes depuis le coup d’envoi, heure de Bruxelles', () => {
  assert.equal(minutesSinceKickoff(g('2026-12-16', '21:00'), NOW), 90);
  assert.equal(minutesSinceKickoff(g('2026-12-15', '22:30'), NOW), 1440);
  assert.equal(minutesSinceKickoff(g('2026-12-17', '20:00'), NOW), -1290);
  assert.equal(minutesSinceKickoff({ date: '2026-12-16' }, NOW), null);
});

test('match fini depuis peu sans score : toutes les 15 min le soir, à partir d’1 h après le coup d’envoi', () => {
  assert.equal(decide(data([g('2026-12-16', '21:00')], 13), NOW).go, true);
  assert.equal(decide(data([g('2026-12-16', '21:00')], 10), NOW).go, false);
  // Après minuit : toutes les 30 min.
  const late = new Date('2026-12-16T23:30:00Z');
  assert.equal(decide({ ...data([g('2026-12-16', '22:00')], 0), updatedAt: new Date(late.getTime() - 20 * 60000).toISOString() }, late).need, 25);
  // Coup d’envoi à 22 h, il est 22 h 30 : le match se joue encore, pas de relevé.
  const r = decide(data([g('2026-12-16', '22:00')], 200), NOW);
  assert.equal(r.recent, 0);
  assert.equal(r.go, false);
  // Coup d’envoi à 21 h 30 : 1 h plus tard, on commence à regarder.
  assert.equal(decide(data([g('2026-12-16', '21:30')], 30), NOW).recent, 1);
});

test('soir sans match (ou scores déjà là) : seulement le rattrapage de 14 h', () => {
  const none = decide(data([g('2026-12-16', '21:00', 'joue', 5), g('2026-12-18', '20:00')], 200), NOW);
  assert.equal(none.need, 840);
  assert.equal(none.go, false);
  assert.equal(decide(data([], 900), NOW).go, true);
});

test('match d’hier toujours sans score : toutes les 2 h en journée, pas la nuit', () => {
  const day = new Date('2026-12-17T09:00:00Z'); // 10 h à Bruxelles
  const d = { updatedAt: new Date(day.getTime() - 130 * 60000).toISOString(), provinces: [{ series: [{ games: [g('2026-12-16', '21:00')] }] }] };
  assert.equal(decide(d, day).need, 120);
  assert.equal(decide(d, day).go, true);
  const night = new Date('2026-12-17T02:00:00Z'); // 3 h
  assert.equal(decide({ ...d, updatedAt: new Date(night.getTime() - 130 * 60000).toISOString() }, night).need, 840);
});

test('matchs remis, forfaits et anciens matchs sans score ne déclenchent rien', () => {
  const r = decide(data([g('2026-12-16', '21:00', 'remis'), g('2026-12-16', '21:00', 'forfait'), g('2026-12-10', '21:00')], 60), NOW);
  assert.equal(r.recent + r.old, 0);
  assert.equal(r.go, false);
});

test('pas de données publiées : relevé', () => {
  assert.equal(decide(null, NOW).go, true);
});

import { pendingByProvince } from '../src/gate.mjs';
import { merge } from '../src/merge.mjs';

test('mode « scores » si des matchs attendent et que le dernier relevé complet a moins de 20 h', () => {
  const d = data([g('2026-12-16', '21:00')], 30);
  assert.equal(decide({ ...d, completeAt: new Date(NOW.getTime() - 3 * 3600000).toISOString() }, NOW).mode, 'scores');
  assert.equal(decide({ ...d, completeAt: new Date(NOW.getTime() - 21 * 3600000).toISOString() }, NOW).mode, 'complet');
  assert.equal(decide(d, NOW).mode, 'complet'); // jamais de relevé complet connu
  assert.equal(decide({ ...data([], 900), completeAt: NOW.toISOString() }, NOW).mode, 'complet');
});

test('provinces à relire : matchs terminés sans score, hors national', () => {
  const d = {
    provinces: [
      { id: 'nat', series: [{ games: [{ id: 1, ...g('2026-12-16', '20:00') }] }] },
      { id: 'bbw', series: [{ games: [{ id: 2, ...g('2026-12-16', '20:00') }, { id: 3, ...g('2026-12-16', '22:00') }, { id: 4, ...g('2026-12-16', '20:00', 'joue', 3) }] }] },
      { id: 'namur', series: [{ games: [{ id: 5, ...g('2026-12-16', '20:00', 'joue', 1) }] }] },
    ],
  };
  const p = pendingByProvince(d, NOW);
  assert.deepEqual(Object.keys(p), ['bbw']);
  assert.deepEqual([...p.bbw], [2]);
});

test('fusion : province sautée gardée telle quelle, date du dernier relevé complet conservée', () => {
  const first = merge(null, { bbw: { ok: true, series: [{ id: 7, name: 'P1', short_name: 'P1' }], weekGames: [{ id: 70, serie_id: 7, date: '2026-12-16', time: '20:00:00', home_team_id: 1, away_team_id: 2 }], rankings: {}, fullGames: {} } }, 'T1');
  assert.equal(first.data.completeAt, 'T1');
  const second = merge(first.data, { bbw: { skipped: true } }, 'T2', { complete: false });
  assert.equal(second.data.completeAt, 'T1');
  assert.equal(second.data.updatedAt, 'T2');
  assert.deepEqual(second.data.provinces.find((p) => p.id === 'bbw'), first.data.provinces.find((p) => p.id === 'bbw'));
  assert.match(second.report.join('\n'), /bbw: aucun match en attente de score, inchangé/);
});

test('rattrapage des buteurs nationaux : un passage toutes les 30 min, même la nuit', async () => {
  const { decide } = await import('../src/gate.mjs');
  const played = (n, goals) => Array.from({ length: n }, (_, i) => ({ id: i, date: '2026-11-01', time: '20:00', status: 'joue', hs: 1, as: 0, ...(goals ? { goals: [[1, 0, 'X. Y']] } : {}) }));
  const at = (games) => ({ updatedAt: '2026-12-18T00:00:00Z', completeAt: '2026-12-17T20:00:00Z', provinces: [{ id: 'nat', series: [{ games }] }, { id: 'vl', series: [] }] });
  const night = new Date('2026-12-18T00:35:00Z'); // 1h35 à Bruxelles
  assert.deepEqual([decide(at(played(30)), night).go, decide(at(played(30)), night).need], [true, 30]);
  assert.equal(decide(at([...played(30, true), ...played(5)]), night).go, false);
});

test('rattrapage des cartons seuls (fiches déjà lues pour les buts) : à chaque passage de 15 min', async () => {
  const { decide } = await import('../src/gate.mjs');
  const games = Array.from({ length: 30 }, (_, i) => ({ id: i, rid: String(i), date: '2026-11-01', time: '20:00', status: 'joue', hs: 1, as: 0, goals: [[1, 0, 'X. Y']] }));
  const d = { updatedAt: '2026-12-18T00:22:00Z', completeAt: '2026-12-17T20:00:00Z', provinces: [{ id: 'nat', series: [{ name: 'Division 1', games }] }, { id: 'vl', series: [] }] };
  const r = decide(d, new Date('2026-12-18T00:37:00Z'));
  assert.deepEqual([r.catchup, r.need, r.go], [true, 12, true]);
  // Cartons tous relus : fin du rattrapage, retour au rythme normal.
  for (const g of games) g.cards = [];
  assert.equal(decide(d, new Date('2026-12-18T00:37:00Z')).catchup, false);
});

test('score provisoire (RBFA) : relu comme un score attendu', async () => {
  const { decide } = await import('../src/gate.mjs');
  const now = new Date('2026-12-21T21:40:00Z'); // 22:40 à Bruxelles
  const g = { date: '2026-12-21', time: '20:15', status: 'joue', hs: 3, as: 2, prov: 1 };
  const data = { updatedAt: '2026-12-21T21:20:00Z', provinces: [{ id: 'nat', series: [{ games: [g] }] }, { id: 'vl', series: [] }] };
  assert.equal(decide(data, now).recent, 1);
  assert.equal(decide(data, now).go, true);
  delete g.prov;
  assert.equal(decide(data, now).recent, 0);
});

test('compositions D1 / D2 : relevé court avant le match tant qu’elles manquent', () => {
  const make = (name, game, id = 'nat') => ({ updatedAt: new Date(NOW.getTime() - 13 * 60000).toISOString(), completeAt: new Date(NOW.getTime() - 22 * 3600000).toISOString(), provinces: [{ id, series: [{ name, games: [game] }] }, { id: 'vl', series: [] }] });
  const soon = g('2026-12-16', '23:15'); // dans 45 min
  const r = decide(make('Division 2A', soon), NOW);
  assert.deepEqual([r.go, r.lineups, r.mode], [true, 1, 'scores']);
  assert.equal(decide(make('Division 1', { ...soon, lineup: [[0, 'A. Un', 1]] }), NOW).go, true); // une seule équipe
  assert.equal(decide(make('Division 1', { ...soon, lineup: [[0, 'A. Un', 1], [1, 'B. Deux', 2]] }), NOW).go, false);
  assert.equal(decide(make('Division 1 Dames', soon), NOW).go, false);
  assert.equal(decide(make('U21 Division 1', soon), NOW).go, false);
  assert.equal(decide(make('Division 1', g('2026-12-17', '20:00')), NOW).go, false);
});

test('fin d’un vote du Goal du mois (20 h) : un seul relevé tout de suite, même sans match', () => {
  const at = (iso, updated) => decide({ updatedAt: updated, completeAt: '2026-12-31T12:03:00Z', provinces: [{ series: [{ games: [] }] }] }, new Date(iso));
  // 31 décembre 2026, aucun match, dernier relevé à 13 h 03 : rien avant 20 h, relevé à 20 h 03.
  assert.equal(at('2026-12-31T18:48:00Z', '2026-12-31T12:03:00Z').go, false);
  const r = at('2026-12-31T19:03:00Z', '2026-12-31T12:03:00Z');
  assert.deepEqual([r.go, r.voteEnded, r.mode], [true, true, 'scores']);
  // Relevé juste avant 20 h : il faut quand même repasser après.
  assert.equal(at('2026-12-31T19:03:10Z', '2026-12-31T18:59:50Z').go, true);
  // Déjà passé après 20 h : plus rien, ni le soir ni la nuit.
  assert.equal(at('2026-12-31T19:18:00Z', '2026-12-31T19:03:40Z').go, false);
  assert.equal(at('2027-01-01T03:03:00Z', '2026-12-31T19:03:40Z').go, false);
});

test('calendrier des votes : le même que goal_round_ends dans la base de l’app', () => {
  // Fins de janvier 2027 lues dans la base : les 3, 10, 17, 24 et 31 à 20 h (19 h UTC).
  for (const day of ['03', '10', '17', '24', '31']) {
    assert.equal(minutesSinceVoteEnd(new Date(`2027-01-${day}T19:00:00Z`)), 0);
    assert.ok(minutesSinceVoteEnd(new Date(`2027-01-${day}T18:59:00Z`)) > 1440);
  }
  // Décembre 2026 : le dimanche 27 est à moins de 7 jours de la fin du mois, ce n'est pas une fin de vote.
  assert.equal(minutesSinceVoteEnd(new Date('2026-12-27T19:00:00Z')), 7 * 1440);
  assert.equal(minutesSinceVoteEnd(new Date('2026-12-31T19:05:00Z')), 5);
  // Heure d'été : 20 h à Bruxelles = 18 h UTC.
  assert.equal(minutesSinceVoteEnd(new Date('2027-04-30T18:00:00Z')), 0);
});
