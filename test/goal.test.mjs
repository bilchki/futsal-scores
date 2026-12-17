import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGoalMatches } from '../src/goal.mjs';

const game = (id, date, extra = {}) => ({ id, date, status: 'joue', forfeit: null, home: 1, away: 2, ...extra });
const DATA = {
  provinces: [
    {
      id: 'nat', name: 'Nationale', teams: { 1: { name: 'Équipe Un' }, 2: { name: 'Équipe Deux' } },
      series: [
        { name: 'Division 1', kind: 'championnat', games: [game(10, '2026-12-13'), game(11, '2026-12-20', { status: 'prevu' })] },
        { name: 'Division 2B', kind: 'championnat', games: [game(12, '2026-12-12', { forfeit: 'home' }), game(13, '2026-12-12')] },
        { name: 'U21 Division 1', kind: 'championnat', games: [game(14, '2026-12-12')] },
        { name: 'Division 1 Dames', kind: 'championnat', games: [game(15, '2026-12-12')] },
      ],
    },
    {
      id: 'bbw', name: 'Bruxelles - Brabant wallon', teams: { 1: { short: 'Club A' }, 2: { name: 'Club B' } },
      series: [{ name: 'P1', kind: 'championnat', games: [game(20, '2026-12-11'), game(21, '2026-09-01')] }],
    },
  ],
};

test('matchs joués des 75 derniers jours, D1/D2 nationales en priorité', () => {
  const rows = buildGoalMatches(DATA, new Date('2026-12-16T20:00:00Z'));
  assert.deepEqual(rows, [
    { id: 'nat:10', played_on: '2026-12-13', home: 'Équipe Un', away: 'Équipe Deux', division: 'Division 1', tier: 1 },
    { id: 'nat:13', played_on: '2026-12-12', home: 'Équipe Un', away: 'Équipe Deux', division: 'Division 2B', tier: 1 },
    { id: 'nat:14', played_on: '2026-12-12', home: 'Équipe Un', away: 'Équipe Deux', division: 'U21 Division 1', tier: 2 },
    { id: 'nat:15', played_on: '2026-12-12', home: 'Équipe Un', away: 'Équipe Deux', division: 'Division 1 Dames', tier: 2 },
    { id: 'bbw:20', played_on: '2026-12-11', home: 'Club A', away: 'Club B', division: 'P1 · Bruxelles - Brabant wallon', tier: 2 },
  ]);
});

test('équipes Seniors et Vétérans pour proposer un but sans match', async () => {
  const { buildGoalTeams } = await import('../src/goal.mjs');
  const data = {
    provinces: [
      {
        id: 'nat', name: 'Nationale', teams: { 1: { name: 'Bouraza FT Brussels' }, 2: { name: 'REALDEV VILVOORDE' }, 3: { name: 'Bouraza FT Brussels' } },
        series: [
          { name: 'Division 1', kind: 'championnat', games: [{ home: 1, away: 2 }], ranking: [] },
          { name: 'Division 1 Dames', kind: 'championnat', games: [{ home: 3, away: 2 }] },
          { name: 'U21 Division 1', kind: 'championnat', games: [{ home: 3, away: 2 }] },
        ],
      },
      {
        id: 'bbw', name: 'Bruxelles - Brabant wallon', teams: { 10: { name: 'Union Oasis Forest 2' }, 11: { name: 'Anciens' } },
        series: [
          { name: 'Coupe équipes premières séniors', kind: 'coupe', games: [{ home: 10, away: 99 }] },
          { name: 'Provinciale 2C', kind: 'championnat', games: [], ranking: [{ teamId: 10 }] },
          { name: 'Vétérans 1', kind: 'championnat', games: [{ home: 11, away: null }] },
          { name: 'Coupe des équipes dames', kind: 'coupe', games: [{ home: 10, away: 11 }] },
        ],
      },
    ],
  };
  assert.deepEqual(buildGoalTeams(data), [
    { id: 'nat:1', name: 'Bouraza FT Brussels', division: 'Division 1', tier: 1 },
    { id: 'nat:2', name: 'REALDEV VILVOORDE', division: 'Division 1', tier: 1 },
    { id: 'bbw:10', name: 'Union Oasis Forest 2', division: 'Provinciale 2C · Bruxelles - Brabant wallon', tier: 2 },
    { id: 'bbw:11', name: 'Anciens', division: 'Vétérans 1 · Bruxelles - Brabant wallon', tier: 2 },
  ]);
});

test('notifications Goal du mois : nouveaux buts, finale, vainqueur, langue', async () => {
  const { buildGoalMessages, brusselsHour } = await import('../src/goal.mjs');
  const rec = [{ token: 'ExponentPushToken[a]', lang: 'fr' }, { token: 'ExponentPushToken[b]', lang: 'nl' }];
  const m = buildGoalMessages({ entered: 3, in_race: 3 }, [], rec);
  assert.equal(m.length, 2);
  assert.equal(m[0].title, 'Goal du mois : 3 nouveaux buts en course');
  assert.equal(m[1].title, 'Goal van de maand: 3 nieuwe doelpunten');
  assert.deepEqual(m[0].data, { kind: 'goal' });
  assert.equal(buildGoalMessages({ entered: 1, in_race: 4 }, [], rec)[0].title, 'Goal du mois : un nouveau but en course');
  assert.equal(buildGoalMessages({ entered: 2, in_race: 5 }, [{ type: 'finale' }], rec)[0].title, 'Goal du mois : la finale commence');
  assert.equal(buildGoalMessages({ entered: 0 }, [{ type: 'vainqueur' }], rec)[0].title, 'Goal du mois : le vainqueur est connu');
  assert.deepEqual(buildGoalMessages({ entered: 0, in_race: 3 }, [{ type: 'manche' }], rec), []);
  assert.equal(brusselsHour(new Date('2026-12-17T20:30:00Z')), 21);
});
