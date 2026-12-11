import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGeo } from '../src/geo.mjs';

test('applyGeo ajoute la position des salles connues, arrondie', () => {
  const data = { provinces: [{ venues: { AAA: { name: 'Salle', city: 'Jette' }, BBB: { name: 'Hall', city: 'Namur' } } }] };
  const n = applyGeo(data, { AAA: { lat: 50.8812345, lng: 4.3212345, precision: 'a' }, CCC: { lat: 1, lng: 1, precision: 'c' } });
  assert.equal(n, 1);
  assert.deepEqual(data.provinces[0].venues.AAA.geo, [50.88123, 4.32123, 'a']);
  assert.equal(data.provinces[0].venues.BBB.geo, undefined);
});
