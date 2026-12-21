/**
 * Calendrier lu sur le site de la RBFA (futsalsite-prod.rbfa.be) à la place des fichiers de la nuit.
 * Les fichiers ne servent plus qu'à reconnaître les matchs (mêmes numéros de match qu'avant : équipes suivies,
 * notifications, votes) et en dernier recours.
 *
 * Pour chaque match du site : on retrouve le match des fichiers (mêmes équipes, même date, sinon même affiche à la
 * date la plus proche) et on prend du site la date, l'heure, l'état (joué, remis, forfait…) et le score.
 * Match absent des fichiers : ajouté. Match des fichiers absent du site : retiré.
 * Garde-fou : si trop de matchs ne se correspondent pas (équipes mal reconnues), la série n'est pas touchée.
 */
import { matricule } from './bfl.mjs';

/** État du site → statut du robot. */
const STATE = {
  finished: 'joue',
  planned: 'prevu',
  postponed: 'remis',
  forfeitByOneTeam: 'forfait',
  forfeitByBothTeams: 'forfait',
  forfeitNoPassportsByOneTeam: 'forfait', // équipe incomplète / absente
  generalForfeit: 'forfait', // équipe retirée du championnat (« forfait général »)
  stopped: 'autre',
};
const ONE_SIDE = new Set(['forfeitByOneTeam', 'forfeitNoPassportsByOneTeam']);

function hash(base, text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return base + ((h >>> 0) % 90000000);
}

export const norm = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

const dayDiff = (a, b) => Math.abs((Date.parse(b) - Date.parse(a)) / 86400000);

/** Plus de matchs non reconnus que ça (par côté) : la série n'est pas touchée. */
const tolerance = (n) => Math.max(3, Math.ceil(n * 0.1));

/**
 * Remplace le calendrier de la série s par celui du site. nat.keys / nat.mats / nat.teams sont mis à jour.
 * Renvoie un petit compte rendu, ou { skipped: raison } si la série est gardée telle quelle.
 */
export function useSiteCalendar(nat, s, code, matches, { refPrefix = 'RBFA', now = nat.updatedAt, cup = false } = {}) {
  const today = String(now ?? '').slice(0, 10);
  const list = (Array.isArray(matches) ? matches : []).filter((m) => m?.homeTeam && m?.awayTeam && m.startTime);
  if (!list.length) return { skipped: 'aucun match sur le site' };
  const keys = nat.keys ?? new Map();
  const mats = nat.mats ?? new Map();

  // Équipes de la série (fichiers) : par matricule, puis par nom.
  // Coupe : les équipes de toutes les séries (même identifiant qu'en championnat : fiche d'équipe, joueurs).
  const ids = new Set();
  // (seniors messieurs seulement : pas les U21, les jeunes ni les dames du même club)
  const seniors = (x) => ['1', '2A', '2B'].includes(nat.keys?.get(x.games?.[0]?.id)?.code);
  for (const x of cup ? nat.series.filter(seniors) : [s]) {
    for (const g of x.games ?? []) { ids.add(g.home); ids.add(g.away); }
    for (const r of x.ranking ?? []) ids.add(r.teamId);
  }
  ids.delete(null);
  ids.delete(undefined);
  const byMat = new Map();
  for (const id of ids) {
    const m = mats.get(id);
    if (!m) continue;
    if (!byMat.has(m)) byMat.set(m, []);
    byMat.get(m).push(id);
  }
  const newTeams = new Map();
  const teamOf = (t) => {
    const n = norm(t.name);
    const c = byMat.get(matricule(t)) ?? [];
    if (c.length === 1) return c[0];
    // En coupe, le site écrit souvent le nom du club sans la lettre de l'équipe (« Futsal Team Gantoise » pour « … A »).
    const named = (c.length ? c : [...ids]).find((id) => norm(nat.teams?.[id]?.name) === n) ?? (cup && c.length ? c.find((id) => norm(nat.teams?.[id]?.name) === `${n}a`) : undefined);
    if (named != null) return named;
    // Équipe inconnue des fichiers : nouvel identifiant, stable (nom du site).
    const id = hash(1000000000, `${code}|site|${n}`);
    newTeams.set(id, { name: t.name, short: t.name, mat: matricule(t) });
    return id;
  };

  const games = s.games ?? [];
  const used = new Set();
  const out = [];
  let added = 0;
  const sorted = [...list].sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
  for (const m of sorted) {
    const home = teamOf(m.homeTeam);
    const away = teamOf(m.awayTeam);
    const date = String(m.startTime).slice(0, 10);
    const time = String(m.startTime).slice(11, 16) || null;
    let g = games.find((x) => !used.has(x) && x.home === home && x.away === away && x.date === date);
    if (!g) {
      // Match déplacé : même affiche, la date la plus proche.
      const c = games.filter((x) => !used.has(x) && x.home === home && x.away === away);
      c.sort((a, b) => dayDiff(a.date, date) - dayDiff(b.date, date));
      g = c[0];
    }
    let ng;
    if (g) {
      used.add(g);
      ng = { ...g };
    } else {
      added++;
      ng = { id: hash(2000000000, `${code}|site|${m.id}`), ref: `${refPrefix} ${s.short ?? code}`, week: null, round: null, venue: null, home, away };
    }
    // État inconnu : on garde ce que disent les fichiers.
    const status = STATE[m.state] ?? g?.status ?? 'prevu';
    const o = m.outcome ?? {};
    const hs = o.homeTeamGoals ?? null;
    const as = o.awayTeamGoals ?? null;
    ng.date = date;
    ng.time = time;
    ng.status = status;
    ng.rid = String(m.id);
    ng.hs = status === 'joue' || status === 'forfait' ? hs : null;
    ng.as = status === 'joue' || status === 'forfait' ? as : null;
    // Coupe : tirs au but après un nul.
    const ph = o.homeTeamPenaltiesScored ?? null;
    const pa = o.awayTeamPenaltiesScored ?? null;
    if (cup && ng.hs != null && ph != null && pa != null && (ph || pa)) ng.pens = [ph, pa];
    else delete ng.pens;
    ng.forfeit = m.state === 'forfeitByBothTeams' ? 'both' : ONE_SIDE.has(m.state) && hs != null && as != null ? (hs < as ? 'home' : 'away') : null;
    if (status === 'joue' && (hs == null || as == null)) {
      // « Terminé » sans score encodé : encore à venir pour l'app.
      ng.status = 'prevu';
    }
    // « À jouer » à une date déjà passée sur le site, mais reprogrammé dans les fichiers : le site n'a pas suivi le report.
    if (g && status === 'prevu' && today && date < today && g.date && g.date !== date && g.hs == null) {
      ng.date = g.date;
      ng.time = g.time;
      ng.status = g.status;
    }
    // Buts / cartons de l'ancien score : seulement s'il n'a pas changé (sinon relus par applyLive).
    if (g && (g.hs !== ng.hs || g.as !== ng.as)) {
      delete ng.goals;
      delete ng.cards;
      delete ng.lineup;
      delete ng.gk;
    }
    out.push(ng);
  }
  const dropped = games.filter((g) => !used.has(g));
  // Coupe : pas de fichiers à recouper, tous les matchs viennent du site.
  if (!cup && (dropped.length > tolerance(games.length) || added > tolerance(games.length))) {
    return { skipped: `${dropped.length} match(s) des fichiers et ${added} du site sans correspondance` };
  }
  // Tout est cohérent : on applique.
  for (const [id, t] of newTeams) {
    nat.teams[id] ??= { name: t.name, short: t.short };
    if (t.mat) mats.set(id, t.mat);
  }
  for (const g of out) keys.set(g.id, { code, date: g.date, mh: mats.get(g.home) ?? null, ma: mats.get(g.away) ?? null });
  out.sort((a, b) => `${a.date} ${a.time ?? ''}`.localeCompare(`${b.date} ${b.time ?? ''}`));
  s.games = out;
  s.calendarUpdatedAt = nat.updatedAt ?? s.calendarUpdatedAt;
  const changed = out.filter((g) => { const o = games.find((x) => x.id === g.id); return !o || o.date !== g.date || o.time !== g.time || o.status !== g.status || o.hs !== g.hs; }).length;
  return { games: out.length, added, dropped: dropped.length, changed, newTeams: newTeams.size };
}

/**
 * Site sans réponse pour cette série : on reprend les matchs déjà publiés (pas ceux des fichiers).
 * Renvoie true si repris.
 */
export function usePreviousCalendar(nat, s, code, prevSeries, prevTeams) {
  if (!prevSeries?.games?.length) return false;
  const mats = nat.mats ?? new Map();
  s.games = prevSeries.games.map((g) => ({ ...g }));
  s.calendarUpdatedAt = prevSeries.calendarUpdatedAt ?? s.calendarUpdatedAt;
  for (const g of s.games) {
    for (const t of [g.home, g.away]) if (!nat.teams[t] && prevTeams?.[t]) nat.teams[t] = { ...prevTeams[t] };
    nat.keys?.set(g.id, { code, date: g.date, mh: mats.get(g.home) ?? null, ma: mats.get(g.away) ?? null });
  }
  return true;
}
