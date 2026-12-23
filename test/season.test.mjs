import { test } from 'node:test';
import assert from 'node:assert/strict';
import { merge, validate } from '../src/merge.mjs';
import { addLive, BFL_SERIES } from '../src/bfl.mjs';
import { findAnomalies, issueBody, keysOf, plan, seasonTodo } from '../src/guard.mjs';
import { dataSeason, isLaterSeason, MIN_GAMES, nextSeason, provinceSeason, seasonOf, SETTINGS_SEASON, staleSettings } from '../src/season.mjs';

// Objets fictifs au format du site (valeurs inventées).
const rawSerie = (o = {}) => ({ id: 10, reference: 'P1', short_name: 'P1', name: 'Provinciale 1', division_name: 'Provinciale 1', competition_id: 132, competition_name: 'Championnat', type_competition: 0, ...o });
const rawGame = (o = {}) => ({
  id: 1, reference: 'BWP11001', serie_id: 10, week: 1, round: '1', date: '2026-10-02', time: '20:00:00',
  venue_id: 13, venue_short_name: 'VDPU', venue_name: 'Salle Test', venue_city: 'Bruxelles',
  home_team_id: 100, home_team_name: 'EQUIPE A', home_team_short_name: 'A',
  away_team_id: 200, away_team_name: 'EQUIPE B', away_team_short_name: 'B',
  home_score: null, away_score: null, game_status_id: 1, score_status_id: 0, home_forfeit_status_id: 0, away_forfeit_status_id: 0,
  ...o,
});
const rawGames = (n, date, serie = 10, from = 1) => Array.from({ length: n }, (_, i) => rawGame({ id: from + i, serie_id: serie, date }));
const cap = (series, fullGames = {}) => ({ bbw: { ok: true, series, rankings: {}, fullGames, weekGames: [] } });
// Province déjà publiée (format compact) : n matchs à la même date.
const province = (id, n, date) => ({ id, series: [{ id: 1, games: Array.from({ length: n }, (_, i) => ({ id: i + 1, date })) }] });

test('saison d’une date : du 1er juillet au 30 juin', () => {
  assert.equal(seasonOf('2026-08-28'), '2026-2027');
  assert.equal(seasonOf('2027-06-30'), '2026-2027');
  assert.equal(seasonOf('2027-07-01'), '2027-2028');
  assert.equal(seasonOf('2027-01-15T20:00:00Z'), '2026-2027');
  assert.equal(seasonOf(null), null);
  assert.equal(seasonOf('à confirmer'), null);
  assert.equal(seasonOf('2027-13-01'), null);
  assert.equal(nextSeason('2026-2027'), '2027-2028');
  assert.equal(nextSeason('n’importe quoi'), null);
  assert.ok(isLaterSeason('2027-2028', '2026-2027'));
  assert.ok(!isLaterSeason('2026-2027', '2026-2027'));
  assert.ok(!isLaterSeason(null, '2026-2027'));
});

test('saison d’une province : la majorité de ses matchs datés, pas un tournoi d’été', () => {
  assert.equal(provinceSeason(province('bbw', 300, '2026-11-06')), '2026-2027');
  // Trop peu de matchs datés pour décider.
  assert.equal(provinceSeason(province('bbw', MIN_GAMES - 1, '2027-09-03')), null);
  assert.equal(provinceSeason({ series: [{ games: [{ date: null }, {}] }] }), null);
  assert.equal(provinceSeason(null), null);
  // Une saison complète plus 30 matchs d'un tournoi de juillet : la province reste dans sa saison.
  const mixed = { series: [{ games: province('x', 400, '2027-03-12').series[0].games }, { games: province('x', 30, '2027-07-10').series[0].games }] };
  assert.equal(provinceSeason(mixed), '2026-2027');
  // À égalité : la plus récente.
  const tie = { series: [{ games: province('x', 25, '2027-03-12').series[0].games }, { games: province('x', 25, '2027-09-10').series[0].games }] };
  assert.equal(provinceSeason(tie), '2027-2028');
});

test('saison des données : la plus récente parmi les provinces', () => {
  assert.equal(dataSeason({ provinces: [province('nat', 100, '2027-02-01'), province('bbw', 100, '2026-10-01')] }), '2026-2027');
  assert.equal(dataSeason({ provinces: [province('nat', 100, '2027-02-01'), province('bbw', 60, '2027-09-10')] }), '2027-2028');
  assert.equal(dataSeason({ provinces: [province('nat', 3, '2027-09-10')] }), null);
  assert.equal(dataSeason(null), null);
});

test('fusion : l’étiquette de saison vient des dates des matchs', () => {
  const { data } = merge(null, cap([rawSerie()], { 10: rawGames(25, '2026-10-02') }), '2026-12-23T07:00:00Z');
  assert.equal(data.season, '2026-2027');
  assert.deepEqual(validate(data, null), []);
  // Trop peu de matchs pour décider : l'étiquette précédente, sinon la saison du jour.
  const few = cap([rawSerie()], { 10: rawGames(3, '2027-09-03') });
  assert.equal(merge(null, few, '2027-08-10T07:00:00Z').data.season, '2027-2028');
  assert.equal(merge(data, few, '2027-08-10T07:00:00Z').data.season, '2026-2027');
  // Jamais d'étiquette vide, même avec une date de passage illisible.
  assert.equal(merge(null, few, 't1').data.season, SETTINGS_SEASON);
});

test('été : des séries sans aucun match ne remplacent pas la saison d’avant', () => {
  const first = merge(null, cap([rawSerie()], { 10: rawGames(25, '2026-10-02') }), '2027-05-20T07:00:00Z').data;
  const { data, report } = merge(first, cap([rawSerie({ id: 20, name: 'Provinciale 1 (nouvelle saison)' })]), '2027-07-20T07:00:00Z');
  assert.deepEqual(data.provinces[0].series.map((s) => s.id), [10]);
  assert.equal(data.provinces[0].series[0].games.length, 25);
  assert.match(report.join(' '), /aucun match \(calendrier pas encore publié \?\), version précédente conservée/);
  assert.equal(data.season, '2026-2027');
  assert.deepEqual(validate(data, first), []);
});

test('nouveau calendrier publié : la province change de saison, l’étiquette aussi', () => {
  const first = merge(null, cap([rawSerie()], { 10: rawGames(300, '2026-10-02') }), '2027-05-20T07:00:00Z').data;
  const { data } = merge(first, cap([rawSerie({ id: 20 })], { 20: rawGames(22, '2027-09-10', 20, 500) }), '2027-08-16T07:00:00Z');
  assert.deepEqual(data.provinces[0].series.map((s) => s.id), [20]);
  assert.equal(data.season, '2027-2028');
  // 300 matchs → 22 : la baisse est normale à la première publication d'une nouvelle saison.
  assert.deepEqual(validate(data, first), []);
});

test('publication : une forte baisse reste refusée dans la même saison', () => {
  const before = { version: 2, provinces: [province('bbw', 1000, '2026-10-01')] };
  const sameSeason = { version: 2, provinces: [province('bbw', 100, '2026-11-01')] };
  assert.match(validate(sameSeason, before).join(' '), /trop de matchs perdus \(1000 → 100\)/);
  const newSeason = { version: 2, provinces: [province('bbw', 100, '2027-09-10')] };
  assert.deepEqual(validate(newSeason, before), []);
  // Une poignée de matchs datés de la saison suivante ne suffit pas à lever le contrôle.
  const handful = { version: 2, provinces: [province('bbw', MIN_GAMES - 1, '2027-09-10')] };
  assert.match(validate(handful, before).join(' '), /trop de matchs perdus/);
  // Et jamais de publication sans aucun match.
  assert.match(validate({ version: 2, provinces: [province('bbw', 0, '2027-09-10')] }, before).join(' '), /aucun match/);
});

test('réglages de saison dépassés : dès que les données changent de saison, sinon au 15 juillet', () => {
  const current = { provinces: [province('nat', 100, '2027-02-01')] };
  assert.equal(staleSettings(current, '2026-12-23T07:00:00Z'), null);
  assert.equal(staleSettings(current, '2027-07-14T23:00:00Z'), null);
  assert.equal(staleSettings(current, '2027-07-15T05:00:00Z'), '2027-2028');
  const flipped = { provinces: [province('nat', 100, '2027-02-01'), province('bbw', 80, '2027-09-10')] };
  assert.equal(staleSettings(flipped, '2027-06-20T07:00:00Z'), '2027-2028');
  // Réglages refaits pour la nouvelle saison : plus rien à signaler.
  assert.equal(staleSettings(flipped, '2027-08-20T07:00:00Z', '2027-2028'), null);
});

test('gardien : la nouvelle saison est signalée une fois, sans nom de joueur', () => {
  const current = { provinces: [province('nat', 100, '2027-02-01')] };
  assert.deepEqual(findAnomalies(current, '2026-12-23T07:00:00Z').todo, []);
  assert.deepEqual(seasonTodo(current, '2026-12-23T07:00:00Z'), []);

  const now = '2027-08-20T06:00:00Z';
  const flipped = { provinces: [province('nat', 100, '2027-09-10')] };
  const found = findAnomalies(flipped, now);
  assert.equal(found.list.length, 0);
  assert.deepEqual(found.todo.map((t) => t.key), ['reglages:saison:2027-2028']);

  // Pas de ticket ouvert : il est créé, avec la ligne « à faire » et sa clé.
  const created = plan(found, null, now);
  assert.equal(created.action, 'creer');
  assert.match(created.body, /### À faire \(1\)/);
  assert.match(created.body, /Nouvelle saison 2027-2028/);
  assert.match(created.body, /Aucune anomalie à vérifier/);
  assert.ok(keysOf(created.body).has('reglages:saison:2027-2028'));
  // Déjà signalée : rien de nouveau, pas de deuxième notification.
  assert.equal(plan(found, { body: created.body }, now).action, 'rien');
  // Ticket ouvert pour autre chose : mis à jour, avec un commentaire (qui prévient).
  const other = issueBody({ list: [], incomplete: {}, old: {} }, now);
  const updated = plan(found, { body: other }, now);
  assert.equal(updated.action, 'mettre-a-jour');
  assert.match(updated.comment, /À faire/);
  // Réglages refaits : la ligne disparaît et le ticket se ferme.
  assert.equal(plan({ list: [], incomplete: {}, old: {}, todo: [] }, { body: created.body }, now).action, 'fermer');
});

test('direct : rien n’est lu avec les numéros de séries d’une autre saison', async () => {
  assert.equal(BFL_SERIES.season, SETTINGS_SEASON);
  let calls = 0;
  const nat = { id: 'nat', teams: {}, venues: {}, series: [], keys: new Map() };
  const r = await addLive(nat, null, nextSeason(BFL_SERIES.season), '2027-08-20T06:00:00Z', { fetchImpl: async () => { calls++; throw new Error('appel interdit'); } });
  assert.equal(r, null);
  assert.equal(calls, 0);
  assert.deepEqual(nat.series, []);
});
