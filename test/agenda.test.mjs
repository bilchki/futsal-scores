import assert from 'node:assert/strict';
import test from 'node:test';
import { brusselsToUtc, buildCalendars, fold } from '../src/agenda.mjs';
import { compactProvince } from '../src/compact.mjs';

const T = (id, name) => ({ id, name, short: name.slice(0, 3) });
const game = (id, date, time, status, home, away, hs = null, as = null) => ({
  id, ref: `R${id}`, serieId: 1, week: 1, round: '1', date, time, status, forfeit: null, home, away, homeScore: hs, awayScore: as,
  venue: { short: 'VDPU', name: 'Salle Vanderputten', city: 'Bruxelles' },
});
const data = {
  version: 2,
  updatedAt: '2026-12-11T07:05:00.000Z',
  provinces: [
    compactProvince({
      id: 'bbw', name: 'BBW', updatedAt: '2026-12-11T07:05:00.000Z',
      series: [{
        id: 1, ref: 'P1', short: 'P1', name: 'Provinciale 1', competition: 'Championnat provincial', kind: 'championnat', ranking: [],
        games: [
          game(1, '2026-12-12', '20:30', 'prevu', T(10, 'Alpha\; Club'), T(20, 'Beta')),
          game(2, '2026-09-04', '20:00', 'joue', T(20, 'Beta'), T(10, 'Alpha\; Club'), 6, 4),
          game(3, '2026-11-01', null, 'remis', T(10, 'Alpha\; Club'), T(30, 'Gamma')),
          game(4, null, null, 'prevu', T(10, 'Alpha\; Club'), T(30, 'Gamma')),
        ],
      }],
    }),
  ],
};

test('heure de Bruxelles → UTC (hiver et été)', () => {
  assert.equal(brusselsToUtc('2026-12-12', '20:30').toISOString(), '2026-12-12T19:30:00.000Z');
  assert.equal(brusselsToUtc('2026-09-04', '20:00').toISOString(), '2026-09-04T18:00:00.000Z');
});

test('un agenda par équipe, matchs triés, sans match non daté', () => {
  const files = buildCalendars(data);
  assert.deepEqual([...files.keys()].sort(), ['10.ics', '20.ics', '30.ics']);
  const a = files.get('10.ics');
  assert.equal((a.match(/BEGIN:VEVENT/g) ?? []).length, 3);
  assert.ok(a.indexOf('UID:2@') < a.indexOf('UID:3@') && a.indexOf('UID:3@') < a.indexOf('UID:1@'));
  assert.ok(a.includes('DTSTART:20261212T193000Z') && a.includes('DTEND:20261212T210000Z'));
  assert.ok(a.includes('SUMMARY:Beta 6–4 Alpha\\; Club'));
  assert.ok(a.includes('DTSTART;VALUE=DATE:20261101') && a.includes('STATUS:CANCELLED') && a.includes('SUMMARY:REMIS — '));
  assert.ok(a.includes('X-WR-CALNAME:Alpha\\; Club — futsal'));
  assert.ok(a.endsWith('END:VCALENDAR\r\n'));
  assert.ok(a.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
});

test('pliage des lignes longues sans couper un caractère accentué', () => {
  const long = 'DESCRIPTION:' + 'é'.repeat(80);
  const folded = fold(long);
  assert.ok(folded.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  assert.equal(folded.replace(/\r\n /g, ''), long);
});
