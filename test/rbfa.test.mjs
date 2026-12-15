import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { buildNational, parseCsv, unzipFirst } from '../src/rbfa.mjs';

// Données inventées, au format des fichiers RBFA (séparateur « ; », Latin-1).
const RES = [
  'DIV;DATE;HOUR;HOME;AWAY;RH;RA;STATUS;MD;REGNUMBERHOME;REGNUMBERAWAY',
  '1;05/09/2026;20:00;Equipe Alpha ;Equipe Béta ;4;2;;1;1;2',
  '1;12/09/2026;20:30;Equipe Béta ;Equipe Alpha ;;;;2;2;1',
  '1;19/09/2026;20:30;Equipe Alpha ;Equipe Gamma ;;;PP;3;1;3',
  '1;26/09/2026;20:30;Equipe Gamma ;Equipe Béta ;0;5;F1;4;3;2',
  '9Z;26/09/2026;20:30;Inconnue A;Inconnue B;1;1;;1;8;9',
].join('\r\n');
const CLT = [
  'DIV;POS;TEAM;M;W;L;D;G+;G-;PTS;PER',
  '1;1;Equipe Béta ;2;1;1;0;7;4;3;0',
  '1;2;Equipe Alpha ;1;1;0;0;4;2;3;0',
  '1;3;Equipe Gamma ;1;0;0;1;0;5;1;0',
].join('\r\n');
const latin1 = (s) => Buffer.from(s, 'latin1');

/** Archive zip minimale (un fichier, compressé « deflate »), comme celles de la RBFA. */
function zipOf(name, content) {
  const data = zlib.deflateRawSync(content);
  const n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(content.length, 22); local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(content.length, 24); central.writeUInt16LE(n.length, 28); central.writeUInt32LE(0, 42);
  const cdStart = local.length + n.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length + n.length, 12); end.writeUInt32LE(cdStart, 16);
  return Buffer.concat([local, n, data, central, n, end]);
}

test('lecture du zip et du CSV Latin-1', () => {
  const rows = parseCsv(unzipFirst(zipOf('natcltdownS.csv', latin1(CLT))));
  assert.equal(rows.length, 3);
  assert.equal(rows[0].TEAM, 'Equipe Béta');
  assert.equal(rows[0]['G+'], '7');
});

test('classement : colonnes RBFA dans l’ordre victoires, défaites, nuls', () => {
  const nat = buildNational(parseCsv(latin1(RES)), parseCsv(latin1(CLT)), '2026-12-15T04:00:00Z');
  const d1 = nat.series.find((s) => s.short === 'D1');
  const beta = d1.ranking[0];
  assert.equal(nat.teams[beta.teamId].name, 'Equipe Béta');
  assert.deepEqual([beta.wins, beta.draws, beta.losses], [1, 0, 1]);
  const gamma = d1.ranking[2];
  assert.deepEqual([gamma.wins, gamma.draws, gamma.losses, gamma.points], [0, 1, 0, 1]);
});

test('matchs : joué, à jouer, remis, forfait ; séries inconnues ignorées', () => {
  const nat = buildNational(parseCsv(latin1(RES)), parseCsv(latin1(CLT)), '2026-12-15T04:00:00Z');
  assert.deepEqual(nat.series.map((s) => s.short), ['D1']);
  const g = nat.series[0].games;
  assert.deepEqual(g.map((x) => x.status), ['joue', 'prevu', 'remis', 'forfait']);
  assert.deepEqual([g[0].date, g[0].time, g[0].hs, g[0].as], ['2026-09-05', '20:00', 4, 2]);
  assert.equal(g[3].forfeit, 'home');
  assert.equal(g[2].hs, null);
});

test('identifiants stables d’un passage à l’autre', () => {
  const a = buildNational(parseCsv(latin1(RES)), parseCsv(latin1(CLT)), 'x');
  const b = buildNational(parseCsv(latin1(RES)).reverse(), parseCsv(latin1(CLT)), 'y');
  assert.deepEqual(Object.keys(a.teams).sort(), Object.keys(b.teams).sort());
  assert.deepEqual(a.series[0].games.map((g) => g.id), b.series[0].games.map((g) => g.id));
});
