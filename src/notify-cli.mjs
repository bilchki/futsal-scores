/**
 * Envoi des notifications préparées par le relevé (fichier d'événements), après la publication des données,
 * et ménage de la base (robot_cleanup).
 *   NOTIFY_URL     adresse du projet Supabase qui garde les abonnements (https://xxxx.supabase.co)
 *   NOTIFY_APIKEY  clé publique (« publishable ») de ce projet : pas un secret, la même que dans l'app
 *   NOTIFY_KEY     clé secrète du robot (seule son empreinte est dans la base)
 *   EXPO_ACCESS_TOKEN (facultatif) jeton d'accès Expo Push
 * Sans NOTIFY_URL / NOTIFY_KEY : rien n'est envoyé (service pas encore en ligne).
 */
import fs from 'node:fs';
import { buildMessages, sendAll } from './notify.mjs';

const file = process.argv[2] ?? 'notif/events.json';
const { NOTIFY_URL, NOTIFY_APIKEY, NOTIFY_KEY, EXPO_ACCESS_TOKEN } = process.env;
if (!NOTIFY_URL || !NOTIFY_APIKEY || !NOTIFY_KEY) {
  console.log('Notifications : service non configuré, rien envoyé.');
  process.exit(0);
}
// Fonctions de la base Supabase (supabase/migrations/…_notifications.sql dans le dépôt de l'app).
const rpc = (fn, body) =>
  fetch(`${NOTIFY_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: NOTIFY_APIKEY },
    body: JSON.stringify({ p_key: NOTIFY_KEY, ...body }),
  }).then((r) => {
    if (!r.ok) throw new Error(`Abonnements ${fn} : HTTP ${r.status}`);
    return r.json();
  });

// Ménage à chaque relevé (annonces finies depuis 3 mois, abonnements muets depuis 180 jours). Un échec ne bloque pas l'envoi.
try {
  const n = await rpc('robot_cleanup', {});
  console.log(`Ménage : ${n.annonces} annonce(s) et ${n.abonnements} abonnement(s) effacés.`);
} catch (e) {
  console.log(`Ménage : échec (${e.message}).`);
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
const teams = [...new Set(events.flatMap((e) => e.teams))];
const subscriptions = [];
for (let i = 0; i < teams.length; i += 5000) subscriptions.push(...(await rpc('push_recipients', { p_teams: teams.slice(i, i + 5000) })));
const messages = buildMessages(events, subscriptions);
const r = await sendAll(messages, { accessToken: EXPO_ACCESS_TOKEN });
if (r.invalid.length) await rpc('push_remove_tokens', { p_tokens: r.invalid });
console.log(`Notifications : ${events.length} événements, ${subscriptions.length} téléphones concernés, ${r.ok} envoyées, ${r.failed} échecs, ${r.invalid.length} jetons retirés.`);
