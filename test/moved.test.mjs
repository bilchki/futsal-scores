import test from 'node:test';
import assert from 'node:assert/strict';
import { keepMatchIds } from '../src/moved.mjs';
import { buildFromFiles } from '../src/rbfa.mjs';
import { detectEvents } from '../src/notify.mjs';

const row = (DIV, MD, DATE, HOME, AWAY, extra = {}) => ({ DIV, MD: String(MD), DATE, HOUR: '20:00', HOME, AWAY, RH: '', RA: '', STATUS: '', REGNUMBERHOME: '1', REGNUMBERAWAY: '2', ...extra });
const OPTS = { id: 'nat', name: 'Nationale', defs: [{ code: '2A', id: 99001, short: 'D2A', name: 'Division 2A' }], competitionId: 9, competition: 'Nationale', refPrefix: 'RBFA' };
const build = (rows, now) => buildFromFiles(rows, [], now, null, OPTS);
const data = (nat, updatedAt) => ({ version: 2, updatedAt, provinces: [JSON.parse(JSON.stringify(nat))] });

test('match remis puis reprogrammé : même numéro, et la nouvelle date est annoncée', () => {
  const before = build([row('2A', 5, '10/01/2027', 'Alpha', 'Beta', { STATUS: 'PP' }), row('2A', 6, '17/01/2027', 'Beta', 'Alpha')], '2027-01-05T08:00:00Z');
  const id = before.series[0].games.find((g) => g.status === 'remis').id;
  // La RBFA donne la nouvelle date : la ligne change de date, le numéro tiré des fichiers change aussi.
  const after = build([row('2A', 5, '07/02/2027', 'Alpha', 'Beta'), row('2A', 6, '17/01/2027', 'Beta', 'Alpha')], '2027-01-06T08:00:00Z');
  const moved = after.series[0].games.find((g) => g.date === '2027-02-07');
  assert.notEqual(moved.id, id);
  const fileId = moved.id;
  assert.equal(keepMatchIds(after, before), 1);
  assert.equal(moved.id, id);
  // La clé de lecture en direct suit le match.
  assert.equal(after.keys.get(id).date, '2027-02-07');
  assert.equal(after.keys.has(fileId), false);
  // Le match aller-retour (affiche inversée) n'est pas confondu.
  assert.equal(new Set(after.series[0].games.map((g) => g.id)).size, 2);
  const events = detectEvents(data(before, '2027-01-05T08:00:00Z'), data(after, '2027-01-06T08:00:00Z'), new Date('2027-01-06T08:00:00Z'));
  assert.deepEqual(events.map((e) => [e.kind, e.title, e.body, e.tr.nl.title]), [['horaire', 'Nouvelle date', 'Alpha – Beta : dim. 07/02 à 20h00.', 'Nieuwe datum']]);
  // Relevé suivant : les fichiers redonnent leur propre numéro, le match garde le numéro publié, sans nouvelle notification.
  const next = build([row('2A', 5, '07/02/2027', 'Alpha', 'Beta'), row('2A', 6, '17/01/2027', 'Beta', 'Alpha')], '2027-01-06T20:00:00Z');
  assert.equal(keepMatchIds(next, JSON.parse(JSON.stringify(after))), 1);
  assert.equal(next.series[0].games.find((g) => g.date === '2027-02-07').id, id);
  assert.equal(detectEvents(data(after, '2027-01-06T08:00:00Z'), data(next, '2027-01-06T20:00:00Z'), new Date('2027-01-06T20:00:00Z')).length, 0);
});

test('match simplement déplacé : annoncé comme un changement d’horaire', () => {
  const before = build([row('2A', 5, '10/01/2027', 'Alpha', 'Beta')], '2027-01-05T08:00:00Z');
  const after = build([row('2A', 5, '12/01/2027', 'Alpha', 'Beta', { HOUR: '21:00' })], '2027-01-06T08:00:00Z');
  assert.equal(keepMatchIds(after, before), 1);
  const [e] = detectEvents(data(before, '2027-01-05T08:00:00Z'), data(after, '2027-01-06T08:00:00Z'), new Date('2027-01-06T08:00:00Z'));
  assert.equal(e.title, "Changement d'horaire");
  assert.match(e.body, /maintenant mar\. 12\/01 à 21h00 \(avant : dim\. 10\/01 à 20h00\)/);
});

test('rien à reprendre : nouveau match, match inchangé, pas de version précédente', () => {
  const before = build([row('2A', 5, '10/01/2027', 'Alpha', 'Beta')], 'x');
  const same = build([row('2A', 5, '10/01/2027', 'Alpha', 'Beta'), row('2A', 6, '17/01/2027', 'Gamma', 'Alpha')], 'x');
  const ids = same.series[0].games.map((g) => g.id);
  assert.equal(keepMatchIds(same, before), 0);
  assert.deepEqual(same.series[0].games.map((g) => g.id), ids);
  assert.equal(keepMatchIds(same, null), 0);
});

test('équipes reliées (2e phase flamande) : la version publiée porte déjà le numéro gardé', () => {
  const before = build([row('2A', 5, '10/01/2027', 'Alpha', 'Beta')], 'x');
  const [g] = before.series[0].games;
  const prev = JSON.parse(JSON.stringify(before));
  // Publié : l'équipe qui reçoit porte le numéro 77 (gardé), son numéro de 2e phase est dans aliases.
  prev.aliases = { [g.home]: 77 };
  prev.series[0].games[0].home = 77;
  const after = build([row('2A', 5, '24/01/2027', 'Alpha', 'Beta')], 'y');
  assert.equal(keepMatchIds(after, prev), 1);
  assert.equal(after.series[0].games[0].id, g.id);
});
