/**
 * Notifications : détection des changements entre deux relevés, choix des destinataires, envoi via Expo Push.
 * Les messages ne contiennent que des informations publiques (équipes, score, date, salle).
 */
import { expandProvince } from './compact.mjs';
import { isQuiet } from './gate.mjs';
import { aliasIndex } from './link.mjs';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
export const MAX_PER_DEVICE = 4; // au-delà : une seule notification récapitulative

/**
 * Textes des notifications en français et en néerlandais (langue choisie dans l'app, gardée avec l'abonnement).
 * Les noms (équipes, séries, salles) restent ceux de la LFFS.
 */
const WORDS = {
  fr: {
    days: ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'], h: 'h', at: 'à', tbc: 'date à confirmer', tbd: 'À déterminer',
    forfeit: 'Forfait', result: 'Résultat', postponed: 'Match remis', newDate: 'nouvelle date à confirmer',
    timeChange: "Changement d'horaire", now: 'maintenant', before: 'avant', venueChange: 'Changement de salle', today: "Match aujourd'hui",
    rescheduled: 'Nouvelle date', corrected: 'Score corrigé',
    recap: (n) => `${n} nouvelles pour vos équipes`,
  },
  nl: {
    days: ['zo.', 'ma.', 'di.', 'wo.', 'do.', 'vr.', 'za.'], h: 'u', at: 'om', tbc: 'datum nog te bevestigen', tbd: 'Nog te bepalen',
    forfeit: 'Forfait', result: 'Uitslag', postponed: 'Wedstrijd uitgesteld', newDate: 'nieuwe datum nog te bevestigen',
    timeChange: 'Uur gewijzigd', now: 'nu', before: 'eerst', venueChange: 'Andere zaal', today: 'Wedstrijd vandaag',
    rescheduled: 'Nieuwe datum', corrected: 'Score aangepast',
    recap: (n) => `${n} nieuwtjes voor je ploegen`,
  },
};
export const LANGS = Object.keys(WORDS);

const fmtDate = (iso, w = WORDS.fr) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${w.days[d.getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
};
const fmtTime = (t, w = WORDS.fr) => (t ? t.replace(':', w.h) : '');
const when = (g, w) => [g.date ? fmtDate(g.date, w) : w.tbc, g.time ? `${w.at} ${fmtTime(g.time, w)}` : ''].filter(Boolean).join(' ');
const nameIn = (side, w) => side?.name ?? w.tbd;
const scored = (g) => (g.status === 'joue' || g.status === 'forfait') && g.homeScore != null && g.awayScore != null;
/** Score définitif : pas un score provisoire du site (g.prov, src/bfl.mjs), qui peut encore changer. */
const final = (g) => scored(g) && !g.prov;
/** Jusqu'au 22/12/2026, un score provisoire partait comme « résultat » : pour ces matchs-là, pas de deuxième envoi. */
export const FINAL_ONLY_FROM = '2026-12-23';
/** Une correction de score n'est plus notifiée au-delà de ce nombre de jours après le match. */
export const CORRECTION_DAYS = 60;

function index(data) {
  const games = new Map();
  for (const raw of data?.provinces ?? []) {
    expandProvince(raw).series.forEach((s, i) => {
      s.games.forEach((g, j) => games.set(g.id, { ...g, serie: s.name ?? s.short ?? '', serieId: s.id ?? null, prov: raw.series[i].games[j].prov === 1, guess: raw.series[i].games[j].vh === 1, va: raw.va ?? null }));
    });
  }
  return games;
}

/** État d'un match gardé pendant les heures calmes (le strict nécessaire pour comparer au matin). */
const slim = (o) => ({ s: o.status, d: o.date ?? null, t: o.time ?? null, h: o.homeScore ?? null, a: o.awayScore ?? null, v: o.venue?.short ?? null, ...(o.prov ? { p: 1 } : {}) });
const fat = (x, cur) => ({ ...cur, status: x.s, date: x.d, time: x.t, homeScore: x.h, awayScore: x.a, prov: x.p === 1, venue: x.v ? { ...(cur.venue?.short === x.v ? cur.venue : { name: null, city: null }), short: x.v } : null });

/** Rappel de match : 6 h avant le coup d'envoi, jamais avant 9 h (heure de Bruxelles) ; 9 h si l'heure est inconnue. */
export const REMINDER_HOURS_BEFORE = 6;
export const REMINDER_EARLIEST_HOUR = 9;

/** Instant (ms) d'une heure locale de Bruxelles (date AAAA-MM-JJ, heure HH:MM), heure d'été comprise. */
export function brusselsInstant(date, time = '00:00') {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(guess))
      .map((x) => [x.type, x.value]),
  );
  const offset = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - guess;
  return guess - offset;
}

/** Moment du rappel d'un match (ms), ou null sans date. */
export function reminderAt(g) {
  if (!g.date) return null;
  const earliest = brusselsInstant(g.date, `${String(REMINDER_EARLIEST_HOUR).padStart(2, '0')}:00`);
  if (!g.time) return earliest;
  return Math.max(earliest, brusselsInstant(g.date, g.time) - REMINDER_HOURS_BEFORE * 3600e3);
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
 * Rappel « match aujourd'hui » : envoyé une seule fois, au premier relevé qui suit son moment (reminderAt),
 * c'est-à-dire quand ce moment tombe entre le relevé précédent (prev.updatedAt) et maintenant, avant le coup d'envoi.
 * Résultat : seulement quand le score est définitif (un score provisoire peut encore changer) ; un score définitif
 * qui change ensuite est renvoyé comme « Score corrigé ».
 * held : états gardés pendant les heures calmes ({ [id du match]: état d'avant la nuit }) ; ils remplacent alors
 * l'état du relevé précédent, pour annoncer au matin ce qui a changé pendant la nuit (voir planEvents).
 */
export function detectEvents(prev, next, now = new Date(), held = null) {
  if (!prev || prev.version !== next.version) return [];
  const before = index(prev);
  for (const [id, x] of Object.entries(held ?? {})) {
    const cur = before.get(Number(id)) ?? before.get(id);
    if (cur && x) before.set(cur.id, fat(x, cur));
  }
  const after = index(next);
  const { date: today } = brusselsToday(now);
  const prevAt = prev.updatedAt ? Date.parse(prev.updatedAt) : null;
  const nowMs = now.getTime();
  const events = [];
  const also = aliasIndex(next);
  // text(w) → { title, body } dans une langue ; title / body (français) restent à la racine de l'événement.
  const push = (kind, g, text) => {
    const tr = Object.fromEntries(LANGS.map((l) => [l, text(WORDS[l])]));
    // Avec les anciens numéros de ces équipes (src/link.mjs) : celui qui en suit un est prévenu aussi.
    const ids = [g.home?.id, g.away?.id].filter((x) => x != null);
    // series : la série du match, pour les téléphones qui suivent ce championnat (résultats seulement, voir buildMessages).
    events.push({ kind, gameId: g.id, teams: [...ids, ...ids.flatMap((id) => also.get(Number(id)) ?? [])], ...(g.serieId != null ? { series: Number(g.serieId) } : {}), ...tr.fr, tr });
  };
  const vs = (g, w) => `${nameIn(g.home, w)} – ${nameIn(g.away, w)}`;

  for (const [id, g] of after) {
    const o = before.get(id);
    if (o) {
      const score = (w) => `${nameIn(g.home, w)} ${g.homeScore}–${g.awayScore} ${nameIn(g.away, w)}`;
      if (final(g) && !final(o)) {
        // Un score provisoire déjà annoncé comme résultat (ancienne règle) n'est pas renvoyé quand il devient définitif.
        const told = scored(o) && o.prov && (g.date ?? '') < FINAL_ONLY_FROM;
        if (!told) push('resultat', g, (w) => ({ title: score(w), body: `${g.status === 'forfait' ? w.forfeit : w.result} · ${g.serie}` }));
        continue;
      }
      if (final(g) && final(o) && (g.homeScore !== o.homeScore || g.awayScore !== o.awayScore)) {
        // Score corrigé après coup (erreur d'encodage, forfait décidé plus tard) : celui qui a reçu l'ancien reçoit le bon.
        const age = g.date ? (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${g.date}T00:00:00Z`)) / 86400000 : Infinity;
        if (age <= CORRECTION_DAYS) {
          push('resultat', g, (w) => ({ title: score(w), body: `${w.corrected} (${w.before} : ${o.homeScore}–${o.awayScore})${g.status === 'forfait' ? ` · ${w.forfeit}` : ''} · ${g.serie}` }));
        }
        continue;
      }
      if (g.status === 'remis' && o.status !== 'remis') {
        push('remise', g, (w) => ({ title: w.postponed, body: `${vs(g, w)} (${o.date ? fmtDate(o.date, w) : w.tbc}) : ${w.newDate}.` }));
        continue;
      }
      const upcoming = g.status === 'prevu' && g.date && g.date >= today;
      if (upcoming && o.status === 'remis') {
        // Match remis qui reçoit sa nouvelle date.
        push('horaire', g, (w) => ({ title: w.rescheduled, body: `${vs(g, w)} : ${when(g, w)}.` }));
      } else if (upcoming && o.date && (o.date !== g.date || (o.time && g.time && o.time !== g.time))) {
        push('horaire', g, (w) => ({ title: w.timeChange, body: `${vs(g, w)} : ${w.now} ${when(g, w)} (${w.before} : ${when(o, w)}).` }));
      }
      // Salle seulement supposée (salle habituelle de l'équipe, g.vh) : pas d'annonce tant que la fiche du match ne l'a pas confirmée.
      // Même salle sous un nouveau code (va : ancien code → code gardé, src/bfl.mjs mergeKnownHalls) : pas un changement.
      if (upcoming && o.venue?.short && g.venue?.short && o.venue.short !== g.venue.short && g.va?.[o.venue.short] !== g.venue.short && !g.guess) {
        push('salle', g, (w) => ({ title: w.venueChange, body: `${vs(g, w)} (${when(g, w)}) : ${[g.venue.name, g.venue.city].filter(Boolean).join(', ')}.` }));
      }
    }
    const at = g.status === 'prevu' && g.date === today ? reminderAt(g) : null;
    const kickoff = g.time ? brusselsInstant(g.date, g.time) : Infinity;
    if (at != null && prevAt != null && prevAt < at && at <= nowMs && nowMs < kickoff) {
      push('rappel', g, (w) => ({ title: w.today, body: `${g.time ? `${fmtTime(g.time, w)} · ` : ''}${vs(g, w)}${g.venue?.name ? ` · ${g.venue.name}` : ''}` }));
    }
  }
  return events;
}

/**
 * Ce qui part maintenant et ce qui attend : { events, hold }.
 * Heures calmes (0 h 30 - 7 h, heure de Bruxelles, voir src/gate.mjs) : rien ne part. Pour chaque match qui a changé,
 * on garde son état d'avant la nuit (hold.games, publié dans les données : informations publiques). Le premier relevé
 * après 7 h compare avec cet état : un score encodé puis corrigé pendant la nuit ne fait qu'une notification, la bonne.
 */
export function planEvents(prev, next, now = new Date()) {
  const held = prev?.hold?.games ?? null;
  const events = detectEvents(prev, next, now, held);
  if (!isQuiet(now)) return { events, hold: null };
  const before = index(prev);
  const games = {};
  for (const e of events) {
    if (e.kind === 'rappel') continue;
    const o = held?.[e.gameId] ?? (before.has(e.gameId) ? slim(before.get(e.gameId)) : null);
    if (o) games[e.gameId] = o;
  }
  const n = Object.keys(games).length;
  return { events: [], hold: n ? { since: prev?.hold?.since ?? now.toISOString(), games } : null };
}

/**
 * Messages Expo pour chaque téléphone abonné (préférences respectées, sans doublon, récapitulatif au-delà de 4).
 * Championnat suivi (sub.series) : les résultats de la série seulement, jamais les rappels ni les changements ;
 * un match d'une équipe suivie dans un championnat suivi ne fait qu'une notification.
 */
export function buildMessages(events, subscriptions) {
  const messages = [];
  for (const sub of subscriptions) {
    const followed = new Set((sub.teams ?? []).map(Number));
    const leagues = new Set((sub.series ?? []).map(Number));
    const seen = new Set();
    const mine = events.filter((e) => {
      if (!sub.prefs?.[e.kind]) return false;
      if (!e.teams.some((t) => followed.has(Number(t))) && !(e.kind === 'resultat' && e.series != null && leagues.has(Number(e.series)))) return false;
      const k = `${e.gameId}:${e.kind}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!mine.length) continue;
    const base = { to: sub.token, sound: 'default', channelId: 'default', priority: 'high' };
    // Langue de l'abonnement (français si absente : anciennes versions de l'app).
    const lang = WORDS[sub.lang] ? sub.lang : 'fr';
    const text = (e) => e.tr?.[lang] ?? { title: e.title, body: e.body };
    if (mine.length <= MAX_PER_DEVICE) {
      for (const e of mine) messages.push({ ...base, ...text(e), data: { matchId: `m-${e.gameId}`, kind: e.kind } });
    } else {
      messages.push({ ...base, title: WORDS[lang].recap(mine.length), body: mine.slice(0, 3).map((e) => text(e).title).join(' · ') + ' …', data: { kind: 'recap' } });
    }
  }
  return messages;
}

/** Première erreur d'un lot refusé en entier par Expo ({ code, details }), ou {}. */
async function requestError(res) {
  try {
    return (await res.json())?.errors?.[0] ?? {};
  } catch {
    return {};
  }
}

/**
 * Envoi par lots de 100. Renvoie les jetons à supprimer : appareil désinscrit chez Apple/Google, ou jeton d'une autre
 * application Expo. Un seul jeton d'une autre application fait refuser tout le lot (PUSH_TOO_MANY_EXPERIENCE_IDS) :
 *  - experience donné (« @compte/projet » de l'app) : les jetons des autres applications sont retirés, le lot repart sans eux ;
 *    s'il n'est pas dans la réponse d'Expo (aucun téléphone de l'app dans le lot, ou mauvais réglage) : rien n'est envoyé ni retiré ;
 *  - experience non donné : le lot repart avec le groupe le plus nombreux, sans rien retirer de la base.
 * Autre refus (panne d'Expo, réseau) : une deuxième tentative après une pause.
 */
export async function sendAll(messages, { fetchImpl = fetch, accessToken, experience = null, pause = 2000 } = {}) {
  const invalid = new Set();
  let ok = 0;
  let failed = 0;
  let foreign = 0;
  const post = (batch) =>
    fetchImpl(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify(batch),
    }).catch(() => null);
  for (let i = 0; i < messages.length; i += 100) {
    let batch = messages.slice(i, i + 100);
    let res = await post(batch);
    if (!res?.ok) {
      const err = res ? await requestError(res) : {};
      const groups = err.code === 'PUSH_TOO_MANY_EXPERIENCE_IDS' && err.details && typeof err.details === 'object'
        ? Object.entries(err.details).filter(([, tokens]) => Array.isArray(tokens))
        : [];
      if (groups.length && experience && !groups.some(([name]) => name === experience)) {
        failed += batch.length;
        continue;
      }
      if (groups.length) {
        const known = !!experience;
        const [, tokens] = known ? groups.find(([name]) => name === experience) : groups.sort((a, b) => b[1].length - a[1].length)[0];
        const mine = new Set(tokens);
        for (const m of batch) {
          if (mine.has(m.to)) continue;
          foreign++;
          failed++;
          if (known) invalid.add(m.to);
        }
        batch = batch.filter((m) => mine.has(m.to));
        if (!batch.length) continue;
      } else if (pause) await new Promise((r) => setTimeout(r, pause));
      res = await post(batch);
    }
    if (!res?.ok) {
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
  return { ok, failed, invalid: [...invalid], foreign };
}
