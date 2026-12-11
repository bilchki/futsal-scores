import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createHandler, makeRateLimiter } from '../src/app.mjs';
import { makeStore, migrate } from '../src/store.mjs';

const KEY = 'k'.repeat(40);
const TOKEN = 'ExponentPushToken[abcdefghij123456]';
const TOKEN2 = 'ExponentPushToken[zyxwvutsrq654321]';
const PREFS = { resultat: true, horaire: true, salle: false, remise: true, rappel: true };
let server, base, db, store;

before(async () => {
  db = new PGlite();
  await migrate(db);
  store = makeStore(db);
  server = http.createServer(createHandler({ store, robotKey: KEY, rateLimit: makeRateLimiter({ limit: 1000 }) }));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const call = (method, path, body, headers = {}) =>
  fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const robot = { authorization: `Bearer ${KEY}` };

test('inscription, mise à jour et recherche par équipe', async () => {
  assert.equal((await call('PUT', '/v1/abonnement', { token: TOKEN, teams: [13131, 12969], prefs: PREFS })).status, 204);
  assert.equal((await call('PUT', '/v1/abonnement', { token: TOKEN2, teams: [500], prefs: PREFS })).status, 204);
  assert.equal((await call('PUT', '/v1/abonnement', { token: TOKEN, teams: [13131], prefs: { ...PREFS, salle: true } })).status, 204);
  const r = await call('POST', '/v1/destinataires', { teams: [13131, 999] }, robot);
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).subscriptions, [{ token: TOKEN, teams: [13131], prefs: { ...PREFS, salle: true } }]);
});

test('liste vide = désinscription ; DELETE supprime', async () => {
  await call('PUT', '/v1/abonnement', { token: TOKEN, teams: [], prefs: PREFS });
  assert.deepEqual((await (await call('POST', '/v1/destinataires', { teams: [13131] }, robot)).json()).subscriptions, []);
  assert.equal((await call('DELETE', '/v1/abonnement', { token: TOKEN2 })).status, 204);
  assert.equal(await store.count(), 0);
});

test('la liste des abonnés est réservée au robot', async () => {
  assert.equal((await call('POST', '/v1/destinataires', { teams: [1] })).status, 401);
  assert.equal((await call('POST', '/v1/destinataires', { teams: [1] }, { authorization: 'Bearer mauvaise-cle' })).status, 401);
  assert.equal((await call('POST', '/v1/jetons-invalides', { tokens: [TOKEN] })).status, 401);
});

test('entrées invalides refusées', async () => {
  const bad = [
    { token: 'pas-un-jeton', teams: [1], prefs: PREFS },
    { token: TOKEN, teams: Array.from({ length: 11 }, (_, i) => i + 1), prefs: PREFS },
    { token: TOKEN, teams: ['1'], prefs: PREFS },
    { token: TOKEN, teams: [1], prefs: { resultat: 'oui' } },
  ];
  for (const b of bad) assert.equal((await call('PUT', '/v1/abonnement', b)).status, 400);
  assert.equal((await fetch(base + '/v1/abonnement', { method: 'PUT', body: '{}' })).status, 415);
  assert.equal((await call('PUT', '/v1/abonnement', { token: TOKEN, teams: [1], prefs: PREFS, x: 'a'.repeat(5000) })).status, 413);
  assert.equal((await call('GET', '/v1/abonnement')).status, 404);
});

test('le robot supprime les jetons refusés par Apple/Google', async () => {
  await call('PUT', '/v1/abonnement', { token: TOKEN, teams: [7], prefs: PREFS });
  const r = await call('POST', '/v1/jetons-invalides', { tokens: [TOKEN] }, robot);
  assert.deepEqual(await r.json(), { removed: 1 });
});

test('limitation du nombre de requêtes', () => {
  let t = 0;
  const rl = makeRateLimiter({ limit: 2, windowMs: 1000, now: () => t });
  assert.deepEqual([rl('a'), rl('a'), rl('a'), rl('b')], [true, true, false, true]);
  t = 2000;
  assert.equal(rl('a'), true);
});

test('clé du robot obligatoire au démarrage', () => {
  assert.throws(() => createHandler({ store, robotKey: 'court' }));
});
