/**
 * Envoi des notifications préparées par le relevé (fichier d'événements), après la publication des données.
 *   NOTIFY_URL   adresse du service d'abonnements (sans « / » final)
 *   NOTIFY_KEY   clé secrète du robot pour ce service
 *   EXPO_ACCESS_TOKEN (facultatif) jeton d'accès Expo Push
 * Sans NOTIFY_URL / NOTIFY_KEY : rien n'est envoyé (service pas encore en ligne).
 */
import fs from 'node:fs';
import { buildMessages, sendAll } from './notify.mjs';

const file = process.argv[2] ?? 'notif/events.json';
const { NOTIFY_URL, NOTIFY_KEY, EXPO_ACCESS_TOKEN } = process.env;
if (!NOTIFY_URL || !NOTIFY_KEY) {
  console.log('Notifications : service non configuré, rien envoyé.');
  process.exit(0);
}
if (!fs.existsSync(file)) {
  console.log('Notifications : aucun événement.');
  process.exit(0);
}
const events = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!events.length) {
  console.log('Notifications : aucun changement à signaler.');
  process.exit(0);
}
const robot = (path, body) =>
  fetch(`${NOTIFY_URL}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${NOTIFY_KEY}` }, body: JSON.stringify(body) }).then((r) => {
    if (!r.ok) throw new Error(`Service ${path} : HTTP ${r.status}`);
    return r.json();
  });

const teams = [...new Set(events.flatMap((e) => e.teams))];
const subscriptions = [];
for (let i = 0; i < teams.length; i += 5000) subscriptions.push(...(await robot('/v1/destinataires', { teams: teams.slice(i, i + 5000) })).subscriptions);
const messages = buildMessages(events, subscriptions);
const r = await sendAll(messages, { accessToken: EXPO_ACCESS_TOKEN });
if (r.invalid.length) await robot('/v1/jetons-invalides', { tokens: r.invalid });
console.log(`Notifications : ${events.length} événements, ${subscriptions.length} téléphones concernés, ${r.ok} envoyées, ${r.failed} échecs, ${r.invalid.length} jetons retirés.`);
