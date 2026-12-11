import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanGame, cleanRanking, findForbidden, gameStatus } from '../src/sanitize.mjs';
import { merge, validate } from '../src/merge.mjs';

// Objets fictifs au format du site, AVEC les champs sensibles qu'il envoie (valeurs inventées).
const rawGame = (o = {}) => ({
  id: 1, reference: 'BWP11001', serie_id: 10, week: 10, round: '1', date: '2026-09-04', time: '20:00:00',
  venue_id: 13, venue_short_name: 'VDPU', venue_name: 'Salle Test', venue_city: 'Bruxelles',
  home_team_id: 100, home_team_name: 'EQUIPE A', home_team_short_name: 'A',
  away_team_id: 200, away_team_name: 'EQUIPE B', away_team_short_name: 'B',
  home_score: 6, away_score: 4, game_status_id: 2, score_status_id: 1, home_forfeit_status_id: 0, away_forfeit_status_id: 0,
  home_team_pin: '1111', away_team_pin: '2222', code: 'SECRETCODE', fees: '25', expenses_travel: '4',
  referees: [{ first_name: 'Jean', last_name: 'Arbitre' }], away_club_logo_img_url: 'x.png',
  ...o,
});
const rawRank = (o = {}) => ({ position: 1, team_id: 100, team_name: 'EQUIPE A', team_short_name: 'A', played: 10, wins: 8, draws: 1, losses: 1, forfeits: 0, score_for: 83, score_against: 22, points: 25, result_sequence: '["W","W","D","W","W"]', club_logo_img_url: 'y.png', ...o });
const rawSerie = (o = {}) => ({ id: 10, reference: 'P1', short_name: 'P1', name: 'Provinciale 1', division_name: 'Provinciale 1', competition_id: 132, competition_name: 'Championnat', type_competition: 0, ...o });

test('aucun code PIN, code de match, arbitre ou logo ne sort du nettoyage', () => {
  const g = cleanGame(rawGame());
  const r = cleanRanking(rawRank());
  const text = JSON.stringify([g, r]);
  for (const secret of ['1111', '2222', 'SECRETCODE', 'Arbitre', 'Jean', 'x.png', 'y.png']) assert.ok(!text.includes(secret), `fuite : ${secret}`);
  assert.deepEqual(findForbidden([g, r]), []);
});

test('statuts : joué, à jouer, remis, forfait', () => {
  assert.equal(gameStatus(rawGame()), 'joue');
  assert.equal(gameStatus(rawGame({ game_status_id: 1, home_score: null, away_score: null })), 'prevu');
  assert.equal(gameStatus(rawGame({ game_status_id: 6, home_score: null, away_score: null })), 'remis');
  assert.equal(gameStatus(rawGame({ away_forfeit_status_id: 1 })), 'forfait');
  assert.equal(cleanGame(rawGame({ away_forfeit_status_id: 1 })).forfeit, 'away');
  assert.equal(cleanGame(rawGame({ game_status_id: 1 })).homeScore, null, 'pas de score pour un match à jouer');
});

test('heure et forme du classement', () => {
  assert.equal(cleanGame(rawGame()).time, '20:00');
  assert.deepEqual(cleanRanking(rawRank()).form, ['W', 'W', 'D', 'W', 'W']);
  assert.deepEqual(cleanRanking(rawRank({ result_sequence: 'pas du json' })).form, []);
});

test('fusion : calendrier complet + mise à jour par les matchs de la semaine', () => {
  const cap = { bbw: { ok: true, series: [rawSerie()], rankings: { 10: [rawRank()] }, fullGames: { 10: [rawGame({ id: 1, game_status_id: 1, home_score: null, away_score: null }), rawGame({ id: 2, date: '2026-12-12' })] }, weekGames: [rawGame({ id: 1, home_score: 3, away_score: 3 })] } };
  const { data } = merge(null, cap, '2026-12-11T07:00:00Z');
  const s = data.provinces[0].series[0];
  assert.equal(s.games.length, 2);
  assert.equal(s.games.find((g) => g.id === 1).hs, 3, 'le score de la semaine remplace le calendrier');
  assert.equal(s.ranking[0].points, 25);
  assert.deepEqual(validate(data, null), []);
});

test('province en panne : la version précédente est conservée', () => {
  const first = merge(null, { bbw: { ok: true, series: [rawSerie()], rankings: { 10: [rawRank()] }, fullGames: { 10: [rawGame()] }, weekGames: [] } }, 't1').data;
  const { data, report } = merge(first, { bbw: { ok: false } }, 't2');
  assert.equal(data.provinces[0].series[0].games.length, 1);
  assert.match(report.join(' '), /version précédente conservée/);
});

test('classement absent ce passage : on garde l’ancien', () => {
  const first = merge(null, { bbw: { ok: true, series: [rawSerie()], rankings: { 10: [rawRank()] }, fullGames: {}, weekGames: [rawGame()] } }, 't1').data;
  const { data } = merge(first, { bbw: { ok: true, series: [rawSerie()], rankings: {}, fullGames: {}, weekGames: [] } }, 't2');
  assert.equal(data.provinces[0].series[0].ranking.length, 1);
  assert.equal(data.provinces[0].series[0].games.length, 1, 'les matchs déjà connus restent');
});

test('validation : refuse une chute brutale du nombre de matchs', () => {
  const big = merge(null, { bbw: { ok: true, series: [rawSerie()], rankings: {}, fullGames: { 10: [1, 2, 3, 4].map((id) => rawGame({ id })) }, weekGames: [] } }, 't1').data;
  const small = merge(null, { bbw: { ok: true, series: [rawSerie()], rankings: {}, fullGames: { 10: [rawGame({ id: 1 })] }, weekGames: [] } }, 't2').data;
  assert.match(validate(small, big).join(' '), /trop de matchs perdus/);
});

test('validation : détecte un champ interdit', () => {
  assert.match(validate({ provinces: [{ series: [{ games: [{ home_team_pin: '1' }] }] }] }, null).join(' '), /champs interdits/);
});

test('format compact : équipes et salles une seule fois, aller-retour sans perte', async () => {
  const { compactProvince, expandProvince } = await import('../src/compact.mjs');
  const cap = { bbw: { ok: true, series: [rawSerie()], rankings: { 10: [rawRank()] }, fullGames: { 10: [rawGame({ id: 1 }), rawGame({ id: 2, home_team_id: 200, away_team_id: 100, home_team_name: 'EQUIPE B', away_team_name: 'EQUIPE A', home_team_short_name: 'B', away_team_short_name: 'A' })] }, weekGames: [] } };
  const { data } = merge(null, cap, 't1');
  const p = data.provinces[0];
  assert.equal(data.version, 2);
  assert.deepEqual(Object.keys(p.teams).sort(), ['100', '200']);
  assert.equal(p.series[0].games[0].home, 100);
  assert.equal(p.venues.VDPU.city, 'Bruxelles');
  assert.equal((JSON.stringify(p).match(/EQUIPE A/g) ?? []).length, 1, 'nom d’équipe écrit une seule fois');
  const back = expandProvince(p);
  assert.equal(back.series[0].games[1].home.name, 'EQUIPE B');
  assert.deepEqual(compactProvince(back), p);
});

test('ancienne version du fichier : ignorée (relecture complète)', () => {
  const { data } = merge({ version: 1, provinces: [{ id: 'bbw', series: [{ id: 10, games: [{ id: 9 }] }] }] }, { bbw: { ok: false } }, 't');
  assert.equal(data.provinces.length, 0);
});
