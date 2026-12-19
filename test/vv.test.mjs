import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFromFiles, FLANDERS, VV_SERIES } from '../src/rbfa.mjs';
import { BFL_SERIES, spreadHomeVenues, venueOf } from '../src/bfl.mjs';
import { decide } from '../src/gate.mjs';

const row = (o) => ({ DIV: 'U17A', DATE: '05/12/2026', HOUR: '14:00', HOME: 'Club A', AWAY: 'Club B', RH: '3', RA: '1', STATUS: '', MD: '1', REGNUMBERHOME: '1', REGNUMBERAWAY: '2', ...o });

test('Flandre : seules les séries IP, U17 et U15 sont gardées', () => {
  const vl = buildFromFiles(
    [row(), row({ DIV: 'IPFB' }), row({ DIV: '2U15C', DATE: '10/01/2027', RH: '', RA: '' }), row({ DIV: 'U13A' }), row({ DIV: 'A1' })],
    [{ DIV: 'U17A', POS: '1', TEAM: 'Club A', M: '1', W: '1', L: '0', D: '0', 'G+': '3', 'G-': '1', PTS: '3' }],
    '2026-12-19T12:00:00Z', null, FLANDERS,
  );
  assert.equal(vl.id, 'vl');
  assert.deepEqual(vl.series.map((s) => s.name).sort(), ['IP B', 'U15 C (2e phase)', 'U17 A']);
  assert.equal(vl.series.find((s) => s.name === 'U17 A').ranking[0].points, 3);
  assert.equal(vl.series.find((s) => s.name === 'U15 C (2e phase)').games[0].status, 'prevu');
});

test('Flandre : ids de séries uniques et distincts de la Nationale, un id du site par série', () => {
  const ids = VV_SERIES.map((s) => s.id);
  assert.equal(new Set(ids).size, 32);
  assert.ok(ids.every((id) => id >= 98000 && id < 99000));
  assert.deepEqual(Object.keys(BFL_SERIES.vl).sort(), VV_SERIES.map((s) => s.code).sort());
});

test('salle d’une fiche de match : code stable', () => {
  const a = venueOf({ name: 'Sporthal  De Ster', city: 'Gent' });
  assert.deepEqual(a.venue, { name: 'Sporthal De Ster', city: 'Gent' });
  assert.equal(a.code, venueOf({ name: 'sporthal de ster', city: 'GENT' }).code);
  assert.match(a.code, /^VL-/);
  assert.equal(venueOf({ name: '' }), null);
});

test('salle habituelle reprise pour les matchs à venir', () => {
  const vl = buildFromFiles([row(), row({ DATE: '20/12/2026', RH: '', RA: '', AWAY: 'Club C' })], [], '2026-12-19T12:00:00Z', null, FLANDERS);
  const [played, next] = vl.series[0].games;
  vl.venues = { 'VL-X': { name: 'Salle', city: 'Gent' } };
  played.venue = 'VL-X';
  assert.equal(spreadHomeVenues(vl, null), 1);
  assert.equal(next.venue, 'VL-X');
});

test('la Flandre ne déclenche pas de relevé lffs.eu', async () => {
  const { pendingByProvince } = await import('../src/gate.mjs');
  const g = { id: 1, date: '2026-12-19', time: '14:00', status: 'prevu', hs: null, as: null };
  const data = { updatedAt: '2026-12-19T12:00:00Z', provinces: [{ id: 'vl', series: [{ games: [g] }] }] };
  const pending = pendingByProvince(data, new Date('2026-12-19T15:30:00Z'));
  assert.equal(pending.vl, undefined);
  assert.equal(typeof decide(data, new Date('2026-12-19T15:30:00Z')).go, 'boolean');
});

test('pas de meilleurs buteurs pour une série que le site n’a pas donnée', async () => {
  const { applyLive } = await import('../src/bfl.mjs');
  const vl = buildFromFiles([row(), row({ DATE: '06/12/2026', HOME: 'Club B', AWAY: 'Club A' })], [], '2026-12-19T12:00:00Z', null, FLANDERS);
  const r = await applyLive(vl, { U17A: null }, null, { fetchGoals: async () => [], now: '2026-12-19T12:00:00Z' });
  assert.deepEqual(r.scorers, []);
  assert.equal(vl.series[0].scorers, undefined);
});

test('région manquante dans les données (Flandre pas encore publiée) : passage tout de suite', () => {
  const at = new Date('2026-12-19T10:00:00Z');
  const base = { updatedAt: '2026-12-19T09:55:00Z', completeAt: '2026-12-19T02:00:00Z' };
  const without = decide({ ...base, provinces: [{ id: 'nat', series: [] }, { id: 'bbw', series: [] }] }, at);
  assert.equal(without.go, true);
  assert.equal(without.mode, 'scores');
  const withVl = decide({ ...base, provinces: [{ id: 'nat', series: [] }, { id: 'vl', series: [] }, { id: 'bbw', series: [] }] }, at);
  assert.equal(withVl.go, false);
});
