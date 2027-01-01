import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNational } from '../src/rbfa.mjs';
import { applyLive, sheetMatches, recheckDue } from '../src/bfl.mjs';
import { findAnomalies, hasNames, issueBody, keysOf, plan, sheetCount } from '../src/guard.mjs';

const NOW = '2026-12-19T14:00:00.000Z';
const goals = (h, a) => [...Array(h)].map((_, i) => [i + 1, 0, `H${i}`]).concat([...Array(a)].map((_, i) => [i + 20, 1, `A${i}`]));
const data = (games) => ({ provinces: [{ id: 'nat', teams: { 1: { name: 'Sint-Niklaas' }, 2: { name: 'Oasis' } }, series: [{ name: 'Division 2A', games }] }] });
const g = (o) => ({ id: 7, date: '2026-12-18', time: '21:15', status: 'joue', home: 1, away: 2, hs: 4, as: 8, ...o });

test('comptage d\'une feuille (contre son camp pour l\'autre équipe)', () => {
  assert.deepEqual(sheetCount([[1, 0, 'A'], [2, 0, 'B', 1]]), [1, 1]);
  assert.equal(sheetMatches([[1, 0, 'A'], [2, 0, 'B', 1]], 1, 1), true);
  assert.equal(sheetMatches(goals(7, 9), 4, 8), false);
});

test('anomalies : trop de buts, but en double, match sans score ; incomplètes seulement comptées', () => {
  const f = findAnomalies(data([
    g({ goals: goals(7, 9) }),
    g({ id: 8, hs: 2, as: 0, goals: [[5, 0, 'X'], [5, 0, 'X']] }),
    g({ id: 9, hs: 3, as: 1, goals: goals(1, 1) }),
    g({ id: 10, status: 'prevu', hs: null, as: null, date: '2026-12-16' }),
    g({ id: 11, status: 'prevu', hs: null, as: null, date: '2026-12-18' }), // moins de 36 h : normal
    g({ id: 12, date: '2026-11-01', goals: goals(7, 9) }), // trop ancien : seulement compté
  ]), NOW);
  assert.deepEqual(f.list.map((x) => [x.key, x.kind]), [
    ['nat:7:trop-de-buts', 'trop-de-buts'],
    ['nat:8:double:5|0', 'double'],
    ['nat:10:sans-score', 'sans-score'],
  ]);
  assert.match(f.list[0].detail, /7-9 pour un score de 4-8/);
  assert.equal(f.list[1].detail, 'un même but de Sint-Niklaas noté deux fois à la 5e minute');
  assert.deepEqual(f.incomplete, { nat: 1 });
  assert.deepEqual(f.old, { nat: 1 });
});

test('ticket : créé, commenté seulement pour du nouveau, fermé quand tout est réglé', () => {
  const one = findAnomalies(data([g({ goals: goals(7, 9) })]), NOW);
  const created = plan(one, null, NOW);
  assert.equal(created.action, 'creer');
  assert.deepEqual([...keysOf(created.body)], ['nat:7:trop-de-buts']);
  const open = { number: 3, body: created.body };
  assert.equal(plan(one, open, NOW).action, 'rien');
  const two = findAnomalies(data([g({ goals: goals(7, 9) }), g({ id: 10, status: 'prevu', hs: null, as: null, date: '2026-12-16' })]), NOW);
  const upd = plan(two, open, NOW);
  assert.equal(upd.action, 'mettre-a-jour');
  assert.match(upd.comment, /Nouvelles anomalies \(1\)/);
  const none = findAnomalies(data([g({ goals: goals(4, 8) })]), NOW);
  assert.equal(plan(none, open, NOW).action, 'fermer');
  assert.equal(plan(none, null, NOW).action, 'rien');
});

test('ticket public : aucun nom de joueur, ni dans le texte ni dans les clés ; un ancien ticket est réécrit sans commentaire', () => {
  const games = [g({ id: 8, hs: 2, as: 1, goals: [[5, 0, 'K. Exemple'], [5, 0, 'K. Exemple'], [77, 1, 'J. Modele']] })];
  const found = findAnomalies(data(games), NOW);
  assert.deepEqual(found.list.map((x) => x.key), ['nat:8:double:5|0', 'nat:8:minute:77|1']);
  const body = issueBody(found, NOW);
  assert.doesNotMatch(body, /Exemple|Modele/);
  assert.match(body, /un but de Oasis à la 77e minute/);
  // Ticket écrit par l'ancienne version : mêmes anomalies, mais avec les noms dans les clés.
  const old = { number: 3, body: `- **But noté deux fois** … but de K. Exemple noté deux fois\n\n<!-- gardien:nat:8:double:5|0|K. Exemple,nat:8:minute:77|1|J. Modele -->` };
  assert.equal(hasNames(old.body), true);
  assert.deepEqual([...keysOf(old.body)], ['nat:8:double:5|0', 'nat:8:minute:77|1']);
  const p = plan(found, old, NOW);
  assert.deepEqual([p.action, p.comment], ['mettre-a-jour', null]);
  assert.doesNotMatch(p.body, /Exemple|Modele/);
  // Une fois réécrit : plus rien à faire.
  assert.equal(hasNames(p.body), false);
  assert.equal(plan(found, { number: 3, body: p.body }, NOW).action, 'rien');
});

// Relecture des feuilles qui ne collent pas au score.
const row = { DIV: '2A', DATE: '18/12/2026', HOUR: '21:15', HOME: 'Sint-Niklaas', AWAY: 'Oasis', RH: '4', RA: '8', STATUS: '', MD: '5', REGNUMBERHOME: '27605', REGNUMBERAWAY: '27699' };
const prevOf = (n, o) => ({ series: n.series.map((s) => ({ ...s, games: s.games.map((x) => ({ ...x, rid: '7545971', goals: goals(7, 9), cards: [], lineup: [], ...o })) })) });

test('gardien : feuille anormale relue une fois par jour, corrigée si la RBFA l\'a corrigée', async () => {
  const n = buildNational([row], [], NOW);
  const prev = prevOf(buildNational([row], [], NOW));
  const asked = [];
  const r = await applyLive(n, {}, prev, { now: NOW, fetchGoals: async (id) => { asked.push(id); return { goals: goals(4, 8), cards: [] }; } });
  assert.deepEqual(asked, ['7545971']);
  assert.deepEqual([r.rechecked, r.fixed], [1, 1]);
  const game = n.series[0].games[0];
  assert.equal(game.goals.length, 12);
  assert.equal(game.gk, '2026-12-19');
  // Déjà relue aujourd'hui, ou feuille de plus de 14 jours relue il y a moins d'une semaine : pas relue.
  // (nm : feuille déjà relue une fois pour les homonymes, voir noms.test.mjs)
  for (const [o, now] of [[{ gk: '2026-12-19', nm: 0 }, NOW], [{ gk: '2027-01-08', nm: 0 }, '2027-01-10T14:00:00.000Z']]) {
    const m = buildNational([row], [], NOW);
    const ask = [];
    await applyLive(m, {}, prevOf(buildNational([row], [], NOW), o), { now, fetchGoals: async (id) => { ask.push(id); return { goals: [], cards: [] }; } });
    assert.deepEqual(ask, []);
    assert.equal(m.series[0].games[0].goals.length, 16);
  }
});

test('gardien : une vieille feuille incomplète est encore relue une fois par semaine (pas les U15 / U17)', () => {
  assert.equal(recheckDue('2026-10-07', undefined, '2026-12-22', 'U21/2A'), true); // jamais relue
  assert.equal(recheckDue('2026-10-07', '2026-12-16', '2026-12-22', 'U21/2A'), false);
  assert.equal(recheckDue('2026-10-07', '2026-12-15', '2026-12-22', 'U21/2A'), true);
  assert.equal(recheckDue('2026-12-16', '2026-12-21', '2026-12-22', 'U21/2A'), true); // 14 premiers jours : chaque jour
  for (const code of ['17A', '15A', 'U17A', '2U15G']) assert.equal(recheckDue('2026-10-07', undefined, '2026-12-22', code), false);
});

test('match arrêté puis reprogrammé : ses buts et ses cartons ne comptent pas', async () => {
  const later = { ...row, DATE: '08/01/2027', MD: '6', RH: '0', RA: '2', HOME: 'Oasis', AWAY: 'Sint-Niklaas', REGNUMBERHOME: '27699', REGNUMBERAWAY: '27605' };
  const n = buildNational([row, later], [], NOW);
  const games = n.series[0].games;
  const prev = { series: n.series.map((s) => ({ ...s, games: s.games.map((x) => ({ ...x, hs: x.date > '2027' ? 0 : 4, as: x.date > '2027' ? 2 : 8, rid: String(x.id), goals: x.date > '2027' ? goals(0, 2) : goals(4, 8), cards: [[5, 0, 'A. Carton', 'Y']], lineup: [] })) })) };
  // Le site garde le score du match arrêté.
  for (const g of games) Object.assign(g, g.date > '2027' ? { hs: 0, as: 2, status: 'joue' } : { hs: 4, as: 8, status: 'joue' });
  await applyLive(n, {}, prev, { now: NOW, fetchGoals: async () => ({ goals: [], cards: [] }) });
  assert.equal(n.series[0].scorers.rows.reduce((t, r) => t + r[4], 0), 12); // et pas 14
  assert.equal(n.series[0].cards.rows.reduce((t, r) => t + r[3], 0), 1);
});
