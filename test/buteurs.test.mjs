import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addScorers, buildScorers, parseScorers } from '../src/buteurs.mjs';

// Page inventée, au format de futsalbelgium.com (noms fictifs).
const row = (p, t, g) => `<tr><td align="left"><font size="1">${p}</font></td><td align="left"><font size="1">${t}</font></td><td align="center"><font size="1">${g}</font></td></tr>`;
const PAGE = `<td class="bg_navigator"><B><font>&nbsp;TOPSCHUTTERS&nbsp;AFDELING&nbsp;1 - 2026-2027</font></B></td>
<table><th>Speler</th><th>Ploeg</th><th>Doelpunten</th>
${row('Joueur Un', 'Equipe Alpha', 9)}
${row('Joueur Deux &quot;Dos&quot;', 'Equipe Béta A', 12)}
${row('Joueur Trois', 'Equipe Alpha / Equipe Gamma', 9)}
${row('Ligne cassée', 'Equipe Alpha', 'x')}
</table>`;

test('lit le tableau des buteurs', () => {
  const p = parseScorers(PAGE);
  assert.equal(p.season, '2026-2027');
  assert.equal(p.division, '1');
  assert.deepEqual(p.rows.map((r) => r.player), ['Joueur Un', 'Joueur Deux "Dos"', 'Joueur Trois']);
});

test('classe, gère les ex aequo et reconnaît les équipes', () => {
  const s = buildScorers(parseScorers(PAGE), { 1: { name: 'Equipe Alpha' }, 2: { name: 'Equipe Beta' } }, 'T');
  assert.deepEqual(s.rows, [
    [1, 'Joueur Deux "Dos"', [2], ['Equipe Béta A'], 12],
    [2, 'Joueur Un', [1], ['Equipe Alpha'], 9],
    [2, 'Joueur Trois', [1, null], ['Equipe Alpha', 'Equipe Gamma'], 9],
  ]);
  assert.equal(s.source.label, 'Futsal Belgium');
});

const nat = () => ({ teams: { 1: { name: 'Equipe Alpha' } }, series: [{ id: 99000, games: [{ home: 1, away: null }] }] });
const enc = (s) => new TextEncoder().encode(s).buffer;

test('ajoute les buteurs à la D1', async () => {
  const n = nat();
  await addScorers(n, null, '2026-2027', 'T', async () => ({ ok: true, arrayBuffer: async () => enc(PAGE) }));
  assert.equal(n.series[0].scorers.rows.length, 3);
});

test('garde la version précédente de la même saison si la page est illisible', async () => {
  const prev = { series: [{ id: 99000, scorers: { season: '2026-2027', rows: [[1, 'Ancien', [1], ['Equipe Alpha'], 3]] } }] };
  const n = nat();
  await addScorers(n, prev, '2027-2028', 'T', async () => ({ ok: true, arrayBuffer: async () => enc(PAGE) }));
  assert.equal(n.series[0].scorers, undefined, 'nouvelle saison : rien de l’ancienne');
  const m = nat();
  await addScorers(m, prev, '2026-2027', 'T', async () => ({ ok: false, status: 500 }));
  assert.equal(m.series[0].scorers.rows[0][1], 'Ancien');
});

test('ne relit pas la page sans nouveau score en D1 (moins de 12 h)', async () => {
  const now = '2026-12-17T10:00:00Z';
  const kept = { season: '2026-2027', updatedAt: '2026-12-17T06:00:00Z', rows: [[1, 'Gardé', [1], ['Equipe Alpha'], 3]] };
  const prev = { series: [{ id: 99000, games: [{ id: 5, home: 1, away: null, hs: 2, as: 1 }], scorers: kept }] };
  let calls = 0;
  const fetchImpl = async () => (calls++, { ok: true, arrayBuffer: async () => enc(PAGE) });
  const same = { teams: { 1: { name: 'Equipe Alpha' } }, series: [{ id: 99000, games: [{ id: 5, home: 1, away: null, hs: 2, as: 1 }, { id: 6, home: 1, away: null }] }] };
  await addScorers(same, prev, '2026-2027', now, fetchImpl);
  assert.equal(calls, 0);
  assert.equal(same.series[0].scorers.rows[0][1], 'Gardé');
  // Un nouveau score en D1 : la page est relue.
  const fresh = { teams: { 1: { name: 'Equipe Alpha' } }, series: [{ id: 99000, games: [{ id: 5, home: 1, away: null, hs: 2, as: 1 }, { id: 6, home: 1, away: null, hs: 4, as: 0 }] }] };
  await addScorers(fresh, prev, '2026-2027', now, fetchImpl);
  assert.equal(calls, 1);
  // Classement gardé de plus de 12 h : relu aussi.
  await addScorers(same, prev, '2026-2027', '2026-12-17T19:00:00Z', fetchImpl);
  assert.equal(calls, 2);
});
