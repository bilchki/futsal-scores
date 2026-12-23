import test from 'node:test';
import assert from 'node:assert/strict';
import { applyGeo, geoKey, sharedCodes } from '../src/geo.mjs';

test('applyGeo ajoute la position des salles connues, arrondie', () => {
  const data = { provinces: [{ venues: { AAA: { name: 'Salle', city: 'Jette' }, BBB: { name: 'Hall', city: 'Namur' } } }] };
  const n = applyGeo(data, { AAA: { lat: 50.8812345, lng: 4.3212345, precision: 'a' }, CCC: { lat: 1, lng: 1, precision: 'c' } });
  assert.equal(n, 1);
  assert.deepEqual(data.provinces[0].venues.AAA.geo, [50.88123, 4.32123, 'a']);
  assert.equal(data.provinces[0].venues.BBB.geo, undefined);
});

test('code de salle partagé par deux villes : chaque ville a sa position, jamais celle de l\'autre', () => {
  const data = { provinces: [
    { id: 'luxembourg', venues: { FLOR: { name: 'Centre sportif', city: 'Florenville', geo: [50.25142, 4.60302, 'c'] }, SEUL: { name: 'Hall', city: 'Arlon' } } },
    { id: 'namur', venues: { FLOR: { name: 'Centre P. Rolin', city: 'Florennes' } } },
    { id: 'ip', venues: { FLOR: { name: 'Centre P. Rolin', city: 'Florennes' } } },
  ] };
  assert.deepEqual([...sharedCodes(data)], ['FLOR']);
  assert.equal(geoKey('FLOR', 'Florennes', sharedCodes(data)), 'FLOR@florennes');
  assert.equal(geoKey('SEUL', 'Arlon', sharedCodes(data)), 'SEUL');
  const n = applyGeo(data, { 'FLOR@florennes': { lat: 50.2514227, lng: 4.6030187, precision: 'c' }, FLOR: { lat: 1, lng: 1, precision: 'c' }, SEUL: { lat: 49.68, lng: 5.81, precision: 'a' } });
  assert.equal(n, 3);
  assert.deepEqual(data.provinces[1].venues.FLOR.geo, [50.25142, 4.60302, 'c']);
  assert.deepEqual(data.provinces[2].venues.FLOR.geo, [50.25142, 4.60302, 'c']);
  // Florenville n'a pas encore de position : l'ancienne (celle de Florennes) est retirée.
  assert.equal(data.provinces[0].venues.FLOR.geo, undefined);
  applyGeo(data, { 'FLOR@florenville': { lat: 49.7, lng: 5.31, precision: 'c' } });
  assert.deepEqual(data.provinces[0].venues.FLOR.geo, [49.7, 5.31, 'c']);
});

test('salle réunie avec une autre : la salle gardée prend la position trouvée sous l\'ancien code', () => {
  const data = { provinces: [{
    id: 'nat',
    venues: { 'VL-KEPT': { name: 'Hall', city: 'Turnhout' }, SOUM: { name: 'Complexe sportif', city: 'Soumagne' }, AAA: { name: 'Salle', city: 'Jette' } },
    va: { 'VL-OLD1': 'VL-KEPT', 'VL-OLD2': 'SOUM', 'VL-OLD3': 'SOUM', 'VL-OLD4': 'AAA' },
  }] };
  const n = applyGeo(data, {
    'VL-OLD1': { lat: 51.32, lng: 4.94, precision: 's' },
    SOUM: { lat: 50.61, lng: 5.74, precision: 'c' },
    'VL-OLD2': { lat: 50.6, lng: 5.7, precision: 'c' },
    'VL-OLD3': { lat: 50.62, lng: 5.75, precision: 'a' },
    AAA: { lat: 50.88, lng: 4.32, precision: 's' },
    'VL-OLD4': { lat: 1, lng: 1, precision: 's' },
  });
  assert.equal(n, 3);
  // Pas de position sous le code gardé : celle de l'ancien code.
  assert.deepEqual(data.provinces[0].venues['VL-KEPT'].geo, [51.32, 4.94, 's']);
  // Position plus précise sous un ancien code : elle passe devant ; à précision égale, celle du code gardé reste.
  assert.deepEqual(data.provinces[0].venues.SOUM.geo, [50.62, 5.75, 'a']);
  assert.deepEqual(data.provinces[0].venues.AAA.geo, [50.88, 4.32, 's']);
});
