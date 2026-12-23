import test from 'node:test';
import assert from 'node:assert/strict';
import { buildYellow, memberName, parseYellow, weekOne } from '../src/jaunes.mjs';
import { hidePlayers, parseHidden } from '../src/hide.mjs';
import { cleanGame, cleanRanking, findForbidden } from '../src/sanitize.mjs';
import { compactProvince, expandProvince } from '../src/compact.mjs';

// Noms inventés : aucun vrai membre dans ce dépôt public.
const HEAD = 'Relevé des cartes jaunes LFFS - Namur\n\nSaison 2026-2027\n\nNombre de cartes jaunes avant suspension : 3\n\nSemaine de suspension : \n\n';
const TITLES = ['MEMBRE', 'CLUB', 'MATRICULE', ...Array.from({ length: 6 }, () => ['CJ1', 'CJ2', 'CJ3', 'SUS.']).flat()];
const line = (member, club, matricule, ...cells) => [member, club, String(matricule), ...cells, ...Array(24 - cells.length).fill('')];
const filler = (n) => Array.from({ length: n }, (_, i) => line(`TESTEUR Numero${String.fromCharCode(65 + i)} (9000${i})`, 'FC REMPLISSAGE', 9000 + i, '5'));

test('nom publié : initiale du prénom et nom, jamais le numéro de membre', () => {
  assert.equal(memberName('DUPONT Jean (883343)'), 'J. Dupont');
  assert.equal(memberName('VAN DEN BERG Jan-Pieter (1)'), 'J. Van Den Berg');
  assert.equal(memberName("O'NEIL-MARTIN Éric (22)"), "É. O'Neil-Martin");
  assert.equal(memberName('EL IDRISSI Mohamed Amine (7)'), 'M. El Idrissi');
  assert.equal(memberName('DUPONT JEAN (5)'), 'J. Dupont', 'tout en capitales : le dernier mot est le prénom');
  assert.equal(memberName('DUPONT'), 'Dupont');
  assert.equal(memberName('  (12)  '), null);
  assert.ok(!/\d/.test(memberName('DURAND Paul (883343)')));
});

test('relevé : semaines des cartes et des suspensions, par club', () => {
  const y = parseYellow(HEAD, [
    TITLES,
    line('DUPONT Jean (1)', 'FC ALPHA', 7576, '23', '24'),
    line('MARTIN Luc (2)', 'FC ALPHA', 7576, '16', '16', '23', '24', '25'),
    line('SANS Carte (3)', 'FC ALPHA', 7576),
    line('LEROY Tom (4)', 'AS BETA', 12, '8', '9', '10', '12', '14', '15', '20', '21'),
    ['ligne', 'cassée'],
  ]);
  assert.equal(y.limit, 3);
  assert.deepEqual(y.clubs, { 12: 'AS BETA', 7576: 'FC ALPHA' });
  assert.deepEqual(y.rows, [
    ['T. Leroy', 12, [8, 9, 10, 14, 15, 20], [12, 21]],
    ['J. Dupont', 7576, [23, 24], []],
    ['L. Martin', 7576, [16, 16, 23, 25], [24]],
  ]);
});

test('deux membres du même club au même « P. Nom » : aucun des deux n’est publié', () => {
  const y = parseYellow(HEAD, [TITLES, line('DUPONT Jean (1)', 'FC ALPHA', 7, '3'), line('DUPONT Jules (2)', 'FC ALPHA', 7, '4'), line('DUPONT Jean (3)', 'AS BETA', 8, '5')]);
  assert.deepEqual(y.rows, [['J. Dupont', 8, [5], []]]);
});

test('page qui n’est pas un relevé : rien', () => {
  assert.equal(parseYellow('Erreur', []), null);
  assert.equal(parseYellow('', [['Bonjour']]), null);
  assert.equal(parseYellow(HEAD.replace('3', 'x'), [TITLES, line('DUPONT Jean (1)', 'FC ALPHA', 7, '3')]).limit, 3, 'nombre illisible : celui du règlement');
});

const games = { provinces: [{ id: 'bbw', series: [{ games: [{ week: 26, date: '2026-12-23' }, { week: 10, date: '2026-09-04' }, { week: 3, date: '2026-01-01' }] }] }, { id: 'nat', series: [{ games: [{ week: 1, date: '2026-09-01' }] }] }] };

test('semaine 1 de la saison : le lundi déduit des matchs de lffs.eu', () => {
  assert.equal(weekOne(games), '2026-06-29');
  assert.equal(weekOne({ provinces: [] }), null);
});

test('publication : une province illisible ou presque vide garde son relevé précédent', () => {
  const good = parseYellow(HEAD, [TITLES, ...filler(12)]);
  const tiny = parseYellow(HEAD, [TITLES, ...filler(2)]);
  const old = { weekOne: '2026-06-29', provinces: { hainaut: { updatedAt: 'avant', limit: 3, clubs: {}, rows: [['A. Ancien', 1, [2], []]] } } };
  const { yellow, report } = buildYellow({ namur: good, hainaut: tiny, liege: null }, old, 'maintenant', games);
  assert.deepEqual(Object.keys(yellow.provinces).sort(), ['hainaut', 'namur']);
  assert.equal(yellow.provinces.namur.updatedAt, 'maintenant');
  assert.equal(yellow.provinces.namur.rows.length, 12);
  assert.equal(yellow.provinces.hainaut.updatedAt, 'avant');
  assert.equal(yellow.weekOne, '2026-06-29');
  assert.ok(report.some((l) => l.includes('liege illisible')));
  assert.equal(buildYellow({}, null, 'maintenant', games).yellow, null);
  assert.deepEqual(findForbidden({ yellow }), [], 'rien d’interdit dans ce qui est publié');
  assert.ok(!JSON.stringify(yellow).includes('9000'.repeat(2)) && !/\(\d+\)/.test(JSON.stringify(yellow)), 'aucun numéro de membre');
});

test('joueur qui a demandé à ne pas apparaître : retiré du relevé, sans toucher son homonyme d’un autre club', () => {
  const data = { provinces: [], yellow: { provinces: { namur: { clubs: { 7: 'FC ALPHA', 8: 'AS BETA' }, rows: [['J. Dupont', 7, [3], []], ['J. Dupont', 8, [5], []], ['L. Martin', 7, [4], []]] } } } };
  assert.equal(hidePlayers(data, parseHidden('J. Dupont | alpha')), 1);
  assert.deepEqual(data.yellow.provinces.namur.rows, [['J. Dupont', 8, [5], []], ['L. Martin', 7, [4], []]]);
  assert.equal(hidePlayers(data, parseHidden('j. dupont')), 1);
  assert.deepEqual(data.yellow.provinces.namur.rows, [['L. Martin', 7, [4], []]]);
});

test('matricule du club : lu sur les matchs et les classements, gardé avec l’équipe', () => {
  const g = cleanGame({ id: 1, serie_id: 5, game_status_id: 1, home_team_id: 10, home_team_name: 'FC ALPHA 1', home_team_short_name: 'ALPHA 1', home_club_reference: 7576, away_team_id: 11, away_team_name: 'AS BETA', away_team_short_name: 'BETA', away_club_reference: null });
  assert.equal(g.home.club, 7576);
  assert.ok(!('club' in g.away));
  const r = cleanRanking({ team_id: 11, team_name: 'AS BETA', team_short_name: 'BETA', team_reference: '12SEN1', result_sequence: '[]' });
  assert.equal(r.team.club, 12);
  const p = compactProvince({ id: 'bbw', name: 'x', updatedAt: 'n', series: [{ id: 5, ranking: [{ ...r, team: { id: 10, name: 'FC ALPHA 1', short: 'ALPHA 1' } }, r], games: [g] }] });
  assert.deepEqual(p.teams, { 10: { name: 'FC ALPHA 1', short: 'ALPHA 1', club: 7576 }, 11: { name: 'AS BETA', short: 'BETA', club: 12 } });
  const again = compactProvince(expandProvince(p));
  assert.deepEqual(again.teams, p.teams, 'le matricule survit à un passage où la page ne le redonne pas');
});

test('couleurs des maillots : lues sur un match, gardées avec l’équipe ; « non communiqué » ignoré', () => {
  const g = cleanGame({
    id: 1, serie_id: 5, game_status_id: 1, home_team_id: 10, home_team_name: 'FC ALPHA', home_team_short_name: 'ALPHA', away_team_id: 11, away_team_name: 'AS BETA', away_team_short_name: 'BETA',
    home_team_jersey_color: ' BLEU  MARINE ', home_team_short_color: 'Blanc', home_team_jersey_reserve_color: 'Rouge', home_team_short_reserve_color: null,
    away_team_jersey_color: 'NON COMMUNIQUE', away_team_short_color: 'NON COMMUNIQUE', away_team_jersey_reserve_color: null,
  });
  assert.deepEqual(g.home.kit, ['BLEU MARINE', 'Blanc']);
  assert.deepEqual(g.home.kit2, ['Rouge', null]);
  assert.ok(!('kit' in g.away) && !('kit2' in g.away));
  const p = compactProvince({ id: 'bbw', name: 'x', updatedAt: 'n', series: [{ id: 5, ranking: [], games: [g] }] });
  assert.deepEqual(p.teams[10], { name: 'FC ALPHA', short: 'ALPHA', kit: ['BLEU MARINE', 'Blanc'], kit2: ['Rouge', null] });
  assert.deepEqual(compactProvince(expandProvince(p)).teams, p.teams);
  assert.deepEqual(findForbidden(p), []);
});
