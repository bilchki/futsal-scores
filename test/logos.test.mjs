import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { buildNational } from '../src/rbfa.mjs';
import { applyLogos, readLogos } from '../src/logos.mjs';

const row = (o) => ({ DIV: '2A', DATE: '16/12/2026', HOUR: '22:00', HOME: 'Thulin', AWAY: 'Sint-Niklaas', RH: '', RA: '', STATUS: '', MD: '10', REGNUMBERHOME: '27605', REGNUMBERAWAY: '20169', ...o });

test('logos : seulement les clubs autorisés, matricule non publié', () => {
  const nat = buildNational([row()], [], '2026-12-18T12:00:00Z');
  const n = applyLogos(nat, { 20169: 'logos/20169.png?v=abc' });
  assert.equal(n, 1);
  const teams = Object.values(nat.teams);
  assert.deepEqual(teams.map((t) => t.logo ?? null).sort(), ['logos/20169.png?v=abc', null]);
  assert.ok(!JSON.stringify(nat).includes('27605'), 'matricules absents des données publiées');
});

test('logos : la liste du dépôt a un fichier pour chaque club', () => {
  const logos = readLogos();
  const list = Object.keys(JSON.parse(fs.readFileSync(new URL('../data/logos.json', import.meta.url), 'utf8'))).filter((k) => /^\d+$/.test(k));
  assert.deepEqual(Object.keys(logos).sort(), list.map((m) => m.replace(/^0+/, '')).sort());
  for (const v of Object.values(logos)) assert.match(v, /^logos\/\d+\.png\?v=[0-9a-f]{8}$/);
});
