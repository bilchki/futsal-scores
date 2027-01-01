/**
 * Faut-il relancer le relevé maintenant ? (passages automatiques seulement)
 * But : des scores à jour vite, sans visiter lffs.eu pour rien.
 *  - un match a commencé il y a 1 h à 5 h (un match de futsal dure environ 1 h) et n'a pas encore de score
 *    (ou seulement un score provisoire de la RBFA, g.prov)
 *    → relevé si les données ont plus de 12 min entre 20 h et minuit (passage toutes les 15 min), 25 min sinon ;
 *  - un match d'il y a 5 à 36 h n'a toujours pas de score (la LFFS l'encode souvent le lendemain),
 *    entre 8 h et 23 h → relevé si les données ont plus de 2 h ;
 *  - un match de D1 ou D2 seniors commence dans moins de 75 min (ou vient de commencer) et la composition
 *    des deux équipes n'est pas connue → relevé si les données ont plus de 12 min ;
 *  - un vote du Goal du mois vient de se terminer (dimanche ou dernier jour du mois, 20 h) et aucun relevé
 *    n'a eu lieu depuis → relevé tout de suite : c'est lui qui désigne le vainqueur ou passe à la semaine suivante ;
 *  - sinon → seulement si les données ont plus de 14 h (calendrier, classements, rattrapage).
 * Heures de Bruxelles (les matchs sont publiés en heure locale).
 */

import { CATCHUP_THRESHOLD, LINEUP_BEFORE, bothLineups, isLineupSerie, missingGoals } from './bfl.mjs';

/** Date et heure de Bruxelles d'un instant : { date: 'AAAA-MM-JJ', minutes: minutes depuis minuit }. */
export function brussels(at) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Minutes écoulées depuis le coup d'envoi (heure de Bruxelles), ou null si inconnu. */
export function minutesSinceKickoff(g, now) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(g.date ?? '') || !/^\d{1,2}:\d{2}$/.test(g.time ?? '')) return null;
  const b = brussels(now);
  const days = Math.round((Date.parse(`${b.date}T00:00:00Z`) - Date.parse(`${g.date}T00:00:00Z`)) / 86400000);
  const [h, m] = g.time.split(':').map(Number);
  return days * 1440 + b.minutes - (h * 60 + m);
}

/**
 * Heures calmes des notifications (heure de Bruxelles) : rien ne part entre 0 h 30 et 7 h.
 * Les changements de la nuit attendent dans les données (data.hold, voir planEvents dans src/notify.mjs).
 */
export const QUIET_FROM = 30;
export const QUIET_UNTIL = 7 * 60;
export const isQuiet = (now = new Date()) => {
  const m = brussels(now).minutes;
  return m >= QUIET_FROM && m < QUIET_UNTIL;
};

// Score provisoire (site RBFA, match pas encore marqué « terminé ») : traité comme un score attendu,
// pour être relu aux passages suivants et corrigé s'il change.
export const waiting = (g) => g.prov === 1 || ((g.status === 'prevu' || g.status === 'a-confirmer') && g.hs == null && g.as == null);

const VOTE_END = 20 * 60;
/**
 * Minutes depuis la dernière fin de vote du Goal du mois (heure de Bruxelles) : 20 h chaque dimanche jusqu'à
 * 7 jours avant la fin du mois, puis le dernier jour du mois. Même calendrier que goal_round_ends (base de l'app).
 */
export function minutesSinceVoteEnd(now = new Date()) {
  const b = brussels(now);
  const today = Date.parse(`${b.date}T00:00:00Z`);
  for (let back = b.minutes >= VOTE_END ? 0 : 1; ; back++) {
    const d = new Date(today - back * 86400000);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    if (d.getUTCDate() === last || (d.getUTCDay() === 0 && d.getUTCDate() <= last - 7)) return back * 1440 + b.minutes - VOTE_END;
  }
}

/** Aucun match commencé (depuis moins de 36 h) n'attend son score : le moment des relectures qui peuvent attendre. */
export function isCalm(data, now = new Date()) {
  return !(data?.provinces ?? []).some((p) => (p.series ?? []).some((s) => (s.games ?? []).some((g) => {
    if (!waiting(g)) return false;
    const since = minutesSinceKickoff(g, now);
    return since != null && since >= 0 && since < 36 * 60;
  })));
}

export function decide(data, now = new Date()) {
  const age = data?.updatedAt ? Math.floor((now.getTime() - Date.parse(data.updatedAt)) / 60000) : Infinity;
  let recent = 0;
  let old = 0;
  let lineups = 0;
  for (const p of data?.provinces ?? []) {
    for (const s of p.series ?? []) {
      for (const g of s.games ?? []) {
        if (!waiting(g)) continue;
        const since = minutesSinceKickoff(g, now);
        if (p.id === 'nat' && since != null && since >= -LINEUP_BEFORE && since < 15 && isLineupSerie(s) && !bothLineups(g)) lineups++;
        if (since == null || since < 60) continue;
        if (since < 300) recent++;
        else if (since < 36 * 60) old++;
      }
    }
  }
  const hour = Math.floor(brussels(now).minutes / 60);
  let need = recent > 0 ? (hour >= 20 ? 12 : 25) : old > 0 && hour >= 8 && hour < 23 ? 120 : 840;
  if (lineups > 0) need = Math.min(need, 12);
  // Buts des matchs nationaux à rattraper (src/bfl.mjs) : un passage toutes les 30 min, même la nuit.
  // Même chose pour la Flandre (même site de la RBFA) : chaque province est rattrapée à son tour.
  const live = (data?.provinces ?? []).filter((p) => p.id === 'nat' || p.id === 'vl');
  const missing = (opts) => Math.max(0, ...live.map((p) => missingGoals(p, opts)));
  const catchup = missing() > CATCHUP_THRESHOLD;
  // Buts manquants : toutes les 30 min (étalé). Seulement des cartons à relire (fiches déjà lues pour
  // les buts, rattrapage unique de décembre 2026) : à chaque passage de 15 min (seuil 12 min).
  if (catchup) need = Math.min(need, missing({ goalsOnly: true }) > CATCHUP_THRESHOLD ? 30 : 12);
  // Notifications gardées pendant la nuit : un passage dès 7 h pour les envoyer.
  const held = Object.keys(data?.hold?.games ?? {}).length;
  if (held > 0 && !isQuiet(now)) need = 0;
  // Relevé « scores » (quelques pages) quand des matchs attendent leur score ; relevé complet
  // (toutes les séries, classements, calendrier) au moins une fois toutes les 20 h.
  // Flandre ajoutée au robot mais pas encore dans les données publiées : passage tout de suite.
  // Seulement quand la Nationale est là (lecture RBFA activée, variable NATIONALE=1).
  const has = (id) => (data?.provinces ?? []).some((p) => p.id === id);
  const missingRegion = has('nat') && !has('vl');
  if (missingRegion) need = 0;
  // Fin d'un vote du Goal du mois sans relevé depuis (le 31/12/2026 : aucun match, le robot dormait jusqu'au lendemain).
  const voteEnd = Math.floor(now.getTime() / 60000) - minutesSinceVoteEnd(now);
  const voteEnded = !!data?.updatedAt && Date.parse(data.updatedAt) / 60000 < voteEnd;
  if (voteEnded) need = 0;
  const completeAge = data?.completeAt ? Math.floor((now.getTime() - Date.parse(data.completeAt)) / 60000) : Infinity;
  // Compositions attendues : relevé court, le relevé complet (plus de 30 min) peut attendre la fin de soirée.
  const mode = need < 840 && completeAge < (lineups > 0 ? 30 : 20) * 60 ? 'scores' : 'complet';
  return { go: age >= need, age, need, recent, old, lineups, mode, catchup, missingRegion, held, voteEnded };
}

/** Matchs terminés (1 à 36 h après le coup d'envoi) sans score, par province lffs.eu : { bbw: Set(ids) }. */
export function pendingByProvince(data, now = new Date()) {
  const out = {};
  for (const p of data?.provinces ?? []) {
    // Nationale et Flandre : scores lus sur le site de la RBFA à chaque passage, pas sur lffs.eu.
    if (p.id === 'nat' || p.id === 'vl') continue;
    for (const s of p.series ?? []) {
      for (const g of s.games ?? []) {
        if (!waiting(g)) continue;
        const since = minutesSinceKickoff(g, now);
        if (since == null || since < 60 || since >= 36 * 60) continue;
        (out[p.id] ??= new Set()).add(g.id);
      }
    }
  }
  return out;
}

// Utilisation : node src/gate.mjs < donnees.json  → écrit go=true|false et une ligne d'explication.
if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/').replace(/^\/?/, '/')}` || process.argv[1]?.endsWith('gate.mjs')) {
  let s = '';
  process.stdin.on('data', (d) => (s += d)).on('end', () => {
    let data = null;
    try {
      data = JSON.parse(s);
    } catch {
      /* pas de données publiées : on relève */
    }
    const r = decide(data);
    console.log(`Données de il y a ${r.age} min · matchs en attente de score : ${r.recent} récents, ${r.old} plus anciens · compositions attendues : ${r.lineups}${r.catchup ? ' · rattrapage des fiches nationales (buts, cartons)' : ''} · seuil ${r.need} min → ${r.go ? `relevé ${r.mode}` : 'rien à faire'}`);
    if (r.voteEnded) console.log('Goal du mois : un vote vient de se terminer');
    if (r.held) console.log(`Notifications gardées cette nuit : ${r.held} match(s)`);
    console.log(`go=${r.go}`);
    console.log(`mode=${r.mode}`);
  });
}
