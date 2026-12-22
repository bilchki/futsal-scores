import test from 'node:test';
import assert from 'node:assert/strict';
import { HIDDEN, hidePlayers, parseHidden } from '../src/hide.mjs';

const data = () => ({ provinces: [{ id: 'nat', teams: { 1: { name: 'FC Alpha', short: 'Alpha' }, 2: { name: 'FC Bêta', short: null } }, series: [{
  games: [{ home: 1, away: 2, hs: 2, as: 1, goals: [[3, 0, 'J. Dupont'], [9, 1, 'J. Dupont'], [12, 0, 'A. Autre', 1]], cards: [[5, 0, 'J. Dupont', 'Y']], lineup: [[0, 'J. Dupont', 7], [1, 'J. Dupont', 8], [0, 'A. Autre', 9]] }, { home: 1, away: 2 }],
  scorers: { rows: [[1, 'J. Dupont', [1], ['FC Alpha'], 1], [1, 'J. Dupont', [2], ['FC Bêta'], 1]] },
  cards: { rows: [['J. Dupont', [1], ['FC Alpha'], 1, 0]], teams: [[1, 'FC Alpha', 1, 0]] },
}] }] });

test('liste vide ou absente : rien ne change', () => {
  const d = data();
  assert.equal(hidePlayers(d, parseHidden(undefined)), 0);
  assert.equal(hidePlayers(d, parseHidden('\n  \n')), 0);
  assert.deepEqual(d, data());
});

test('nom + équipe : seulement ce joueur, partout ; scores et fair-play inchangés', () => {
  const d = data();
  assert.equal(hidePlayers(d, parseHidden('j. dupont | alpha')), 5);
  const s = d.provinces[0].series[0];
  assert.deepEqual(s.games[0].goals.map((g) => g[2]), [HIDDEN, 'J. Dupont', 'A. Autre']);
  assert.equal(s.games[0].hs, 2);
  assert.equal(s.games[0].cards[0][2], HIDDEN);
  assert.deepEqual(s.games[0].lineup.map((e) => e[2]), [8, 9]);
  assert.deepEqual(s.scorers.rows.map((r) => r[2][0]), [2]);
  assert.equal(s.cards.rows.length, 0);
  assert.deepEqual(s.cards.teams, [[1, 'FC Alpha', 1, 0]]);
});

test('nom seul : toutes les équipes ; ligne anonyme retirée au passage suivant ; accents ignorés', () => {
  const d = data();
  hidePlayers(d, parseHidden('J. Dupont'));
  assert.ok(!JSON.stringify(d).includes('Dupont'));
  d.provinces[0].series[0].scorers.rows = [[1, HIDDEN, [1], ['FC Alpha'], 1]];
  hidePlayers(d, parseHidden('J. Dupont'));
  assert.equal(d.provinces[0].series[0].scorers.rows.length, 0);
  assert.equal(hidePlayers(data(), parseHidden('J. Dupont | beta')), 3);
});
