import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPalmares, parsePalmares, seasonLine } from '../src/palmares.mjs';

const many = (n, from = 1970) => Array.from({ length: n }, (_, i) => [`${from + i}/${String(from + i + 1).slice(-2)}`, `Club ${i}`, `Second ${i}`, i % 2 ? '' : `Troisième ${i}`]);

test('une ligne de saison', () => {
  assert.deepEqual(seasonLine('1984/1985  ZVK Hasselt'), ['1984/85', 'ZVK Hasselt']);
  assert.deepEqual(seasonLine('2009/10 Club A (5-1 contre Club B)'), ['2009/10', 'Club A (5-1 contre Club B)']);
  assert.deepEqual(seasonLine('2011/2012'), ['2011/12', null]);
  assert.equal(seasonLine('Diablotins'), null);
  assert.equal(seasonLine(''), null);
});

test('tableau : colonnes, saisons, cases vides en fin de ligne retirées', () => {
  const p = parsePalmares([{ title: 'Championnat de Belgique messieurs ABFS', table: [['', 'Champion', '2e', '3e'], ...many(45), ['note', 'x'], ['2099/00', '', 'Sans champion']], lines: [] }]);
  assert.equal(p.length, 1);
  assert.equal(parsePalmares([{ title: 'Liste ABFS', table: many(45), lines: [] }, { title: 'Liste ABFS', table: many(45), lines: [] }]).length, 1, 'bloc emboîté : une seule fois');
  assert.equal(p[0].title, 'Championnat de Belgique messieurs');
  assert.deepEqual(p[0].cols, ['Champion', '2e', '3e']);
  assert.equal(p[0].rows.length, 45);
  assert.deepEqual(p[0].rows[0], ['1970/71', 'Club 0', 'Second 0', 'Troisième 0']);
  assert.deepEqual(p[0].rows[1], ['1971/72', 'Club 1', 'Second 1']);
});

test('lignes : une saison par ligne, saison sans nom ignorée, sous-titres des jeunes', () => {
  const p = parsePalmares([
    { title: 'Coupe de Belgique dames ABFS', table: null, lines: ['1985/86 Juventus', '1986/87', '1987/88 ZVK'] },
    { title: 'Finales nationales de jeunes ABFS', table: null, lines: ['Diablotins', '2003/04 Centre A', '2004/05 Centre B', 'Minimes', '2003/04 Centre C', 'Une très longue phrase d’explication qui n’est pas un sous-titre du tout'] },
    { title: 'Championnat ABFS', table: [['', 'Champion'], ...many(40)], lines: [] },
  ]);
  assert.deepEqual(p.map((s) => [s.title, s.rows.length]), [['Coupe de Belgique dames', 2], ['Finales nationales de jeunes : Diablotins', 2], ['Finales nationales de jeunes : Minimes', 1], ['Championnat', 40]]);
});

test('page cassée ou presque vide : le palmarès précédent est gardé', () => {
  assert.equal(parsePalmares([]), null);
  assert.equal(parsePalmares([{ title: 'Championnat', table: many(5), lines: [] }]), null);
  const old = { updatedAt: 'avant', sections: [] };
  assert.equal(buildPalmares([], old, 'maintenant'), old);
  assert.equal(buildPalmares(null, null, 'maintenant'), null);
  const fresh = buildPalmares([{ title: 'Championnat', table: many(50), lines: [] }], old, 'maintenant');
  assert.equal(fresh.updatedAt, 'maintenant');
  assert.equal(fresh.sections[0].rows.length, 50);
});
