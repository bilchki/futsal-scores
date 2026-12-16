import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, minutesSinceKickoff } from '../src/gate.mjs';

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

test('match en cours sans score : relevé toutes les 25 min', () => {
  assert.equal(decide(data([g('2026-12-16', '21:00')], 30), NOW).go, true);
  assert.equal(decide(data([g('2026-12-16', '21:00')], 10), NOW).go, false);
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
