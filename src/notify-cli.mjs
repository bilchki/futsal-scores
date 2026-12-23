/**
 * Envoi des notifications préparées par le relevé (fichier d'événements), après la publication des données,
 * ménage de la base (robot_cleanup) et Goal du mois (matchs récents, passage des manches).
 *   NOTIFY_URL     adresse du projet Supabase qui garde les abonnements (https://xxxx.supabase.co)
 *   NOTIFY_APIKEY  clé publique (« publishable ») de ce projet : pas un secret, la même que dans l'app
 *   NOTIFY_KEY     clé secrète du robot (seule son empreinte est dans la base)
 *   EXPO_ACCESS_TOKEN (facultatif) jeton d'accès Expo Push
 *   EXPO_EXPERIENCE (facultatif) nom Expo de l'app (« @compte/projet ») : les jetons d'une autre application sont retirés
 * Sans NOTIFY_URL / NOTIFY_KEY : rien n'est envoyé (service pas encore en ligne).
 */
import fs from 'node:fs';
import { brusselsHour, buildGoalMatches, buildGoalMessages, buildGoalTeams } from './goal.mjs';
import { buildMessages, sendAll } from './notify.mjs';

const file = process.argv[2] ?? 'notif/events.json';
const { NOTIFY_URL, NOTIFY_APIKEY, NOTIFY_KEY, EXPO_ACCESS_TOKEN } = process.env;
const experience = process.env.EXPO_EXPERIENCE || null;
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

// Goal du mois : équipes Seniors et Vétérans (proposer un but sans match). Un échec ne bloque rien.
try {
  const dataFile = process.env.DATA_FILE ?? 'public/donnees.json';
  if (fs.existsSync(dataFile)) {
    const rows = buildGoalTeams(JSON.parse(fs.readFileSync(dataFile, 'utf8')));
    for (let i = 0; i < rows.length; i += 1000) await rpc('robot_sync_goal_teams', { p_rows: rows.slice(i, i + 1000) });
    console.log(`Goal du mois : ${rows.length} équipes envoyées.`);
  }
} catch (e) {
  console.log(`Goal du mois (équipes) : échec (${e.message}).`);
}

// Goal du mois : matchs joués récemment (pour choisir le match d'un but), puis passage des manches.
// Un échec ne bloque pas les notifications.
try {
  const dataFile = process.env.DATA_FILE ?? 'public/donnees.json';
  if (fs.existsSync(dataFile)) {
    const rows = buildGoalMatches(JSON.parse(fs.readFileSync(dataFile, 'utf8')));
    for (let i = 0; i < rows.length; i += 1000) await rpc('robot_sync_goal_matches', { p_rows: rows.slice(i, i + 1000) });
    console.log(`Goal du mois : ${rows.length} matchs récents envoyés.`);
  }
  const events = await rpc('robot_goal_tick', {});
  console.log(`Goal du mois : ${events.length ? JSON.stringify(events) : 'rien de nouveau'}.`);
  // Notifications Goal du mois (préférence « goal ») : nouveaux buts en course entre 9 h et 22 h, finale et vainqueur.
  try {
    const h = brusselsHour();
    const news = h >= 9 && h < 22 ? await rpc('robot_goal_news', {}) : { entered: 0 };
    const important = events.some((e) => e.type === 'finale' || e.type === 'vainqueur');
    if (news.entered > 0 || important) {
      const recipients = await rpc('robot_goal_recipients', {});
      const msgs = buildGoalMessages(news, events, recipients);
      const sent = await sendAll(msgs, { accessToken: EXPO_ACCESS_TOKEN, experience });
      if (sent.invalid.length) await rpc('push_remove_tokens', { p_tokens: sent.invalid });
      console.log(`Goal du mois : notification à ${recipients.length} téléphone(s), ${sent.ok} envoyée(s), ${sent.failed} échec(s).`);
    }
  } catch (e) {
    console.log(`Goal du mois (notifications) : échec (${e.message}).`);
  }
  // Vidéos des buts supprimés : effacées chez Cloudflare par le serveur (fonction Edge « goal »).
  const purge = await fetch(`${NOTIFY_URL.replace(/\/$/, '')}/functions/v1/goal`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: NOTIFY_APIKEY },
    body: JSON.stringify({ action: 'purge', key: NOTIFY_KEY }),
  }).then((r) => r.json());
  if (purge.deleted) console.log(`Goal du mois : ${purge.deleted} vidéo(s) effacée(s).`);
} catch (e) {
  console.log(`Goal du mois : échec (${e.message}).`);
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
// Séries des résultats du jour : pour les téléphones qui suivent un championnat (une seule fois par téléphone).
const series = [...new Set(events.filter((e) => e.kind === 'resultat' && e.series != null).map((e) => e.series))];
const byToken = new Map();
for (let i = 0; i < teams.length; i += 5000) {
  for (const s of await rpc('push_recipients', { p_teams: teams.slice(i, i + 5000), ...(i === 0 && series.length ? { p_series: series } : {}) })) byToken.set(s.token, s);
}
const subscriptions = [...byToken.values()];
const messages = buildMessages(events, subscriptions);
const r = await sendAll(messages, { accessToken: EXPO_ACCESS_TOKEN, experience });
if (r.invalid.length) await rpc('push_remove_tokens', { p_tokens: r.invalid });
console.log(`Notifications : ${events.length} événements, ${subscriptions.length} téléphones concernés, ${r.ok} envoyées, ${r.failed} échecs, ${r.invalid.length} jetons retirés${r.foreign ? ` (${r.foreign} message(s) pour un téléphone d'une autre application)` : ''}.`);
