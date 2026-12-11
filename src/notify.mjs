/**
 * Notifications : détection des changements entre deux relevés, choix des destinataires, envoi via Expo Push.
 * Les messages ne contiennent que des informations publiques (équipes, score, date, salle).
 */
import { expandProvince } from './compact.mjs';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
export const MAX_PER_DEVICE = 4; // au-delà : une seule notification récapitulative

const fmtDate = (iso) => {
  const d = new Date(`${iso}T12:00:00Z`);
  const wd = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'][d.getUTCDay()];
  return `${wd} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
};
const fmtTime = (t) => (t ? t.replace(':', 'h') : '');
const when = (g) => [g.date ? fmtDate(g.date) : 'date à confirmer', g.time ? `à ${fmtTime(g.time)}` : ''].filter(Boolean).join(' ');
const name = (side) => side?.name ?? 'À déterminer';
const scored = (g) => (g.status === 'joue' || g.status === 'forfait') && g.homeScore != null && g.awayScore != null;

function index(data) {
  const games = new Map();
  for (const raw of data?.provinces ?? []) {
    for (const s of expandProvince(raw).series) for (const g of s.games) games.set(g.id, { ...g, serie: s.name ?? s.short ?? '' });
  }
  return games;
}

/** Date du jour à Bruxelles (AAAA-MM-JJ) et heure. */
export function brusselsToday(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

/**
 * Événements à notifier. Rien au premier relevé (pas de version précédente comparable).
 * Le rappel « match aujourd'hui » n'est produit qu'au passage du matin.
 */
export function detectEvents(prev, next, now = new Date()) {
  if (!prev || prev.version !== next.version) return [];
  const before = index(prev);
  const after = index(next);
  const { date: today, hour } = brusselsToday(now);
  const events = [];
  const push = (kind, g, title, body) => events.push({ kind, gameId: g.id, teams: [g.home?.id, g.away?.id].filter((x) => x != null), title, body });
  const vs = (g) => `${name(g.home)} – ${name(g.away)}`;

  for (const [id, g] of after) {
    const o = before.get(id);
    if (o) {
      if (scored(g) && !scored(o)) {
        push('resultat', g, `${name(g.home)} ${g.homeScore}–${g.awayScore} ${name(g.away)}`, `${g.status === 'forfait' ? 'Forfait · ' : 'Résultat · '}${g.serie}`);
        continue;
      }
      if (g.status === 'remis' && o.status !== 'remis') {
        push('remise', g, 'Match remis', `${vs(g)} (${o.date ? fmtDate(o.date) : 'date à confirmer'}) : nouvelle date à confirmer.`);
        continue;
      }
      const upcoming = g.status === 'prevu' && g.date && g.date >= today;
      if (upcoming && o.date && (o.date !== g.date || (o.time && g.time && o.time !== g.time))) {
        push('horaire', g, "Changement d'horaire", `${vs(g)} : maintenant ${when(g)} (avant : ${when(o)}).`);
      }
      if (upcoming && o.venue?.short && g.venue?.short && o.venue.short !== g.venue.short) {
        push('salle', g, 'Changement de salle', `${vs(g)} (${when(g)}) : ${[g.venue.name, g.venue.city].filter(Boolean).join(', ')}.`);
      }
    }
    if (hour < 12 && g.status === 'prevu' && g.date === today) {
      push('rappel', g, "Match aujourd'hui", `${g.time ? `${fmtTime(g.time)} · ` : ''}${vs(g)}${g.venue?.name ? ` · ${g.venue.name}` : ''}`);
    }
  }
  return events;
}

/** Messages Expo pour chaque téléphone abonné (préférences respectées, sans doublon, récapitulatif au-delà de 4). */
export function buildMessages(events, subscriptions) {
  const messages = [];
  for (const sub of subscriptions) {
    const followed = new Set(sub.teams.map(Number));
    const seen = new Set();
    const mine = events.filter((e) => {
      if (!sub.prefs?.[e.kind] || !e.teams.some((t) => followed.has(Number(t)))) return false;
      const k = `${e.gameId}:${e.kind}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!mine.length) continue;
    const base = { to: sub.token, sound: 'default', channelId: 'default', priority: 'high' };
    if (mine.length <= MAX_PER_DEVICE) {
      for (const e of mine) messages.push({ ...base, title: e.title, body: e.body, data: { matchId: `m-${e.gameId}`, kind: e.kind } });
    } else {
      messages.push({ ...base, title: `${mine.length} nouvelles pour vos équipes`, body: mine.slice(0, 3).map((e) => e.title).join(' · ') + ' …', data: { kind: 'recap' } });
    }
  }
  return messages;
}

/** Envoi par lots de 100. Renvoie les jetons à supprimer (appareil désinscrit chez Apple/Google). */
export async function sendAll(messages, { fetchImpl = fetch, accessToken } = {}) {
  const invalid = new Set();
  let ok = 0;
  let failed = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    const res = await fetchImpl(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify(batch),
    });
    if (!res.ok) {
      failed += batch.length;
      continue;
    }
    const { data = [] } = await res.json();
    data.forEach((t, j) => {
      if (t.status === 'ok') ok++;
      else {
        failed++;
        if (t.details?.error === 'DeviceNotRegistered') invalid.add(batch[j].to);
      }
    });
  }
  return { ok, failed, invalid: [...invalid] };
}
