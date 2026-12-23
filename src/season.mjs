/**
 * Saison sportive : du 1er juillet au 30 juin (« 2026-2027 »).
 *
 * L'étiquette publiée dans les données n'est plus écrite en dur : elle se déduit des dates des matchs lus.
 * Quand une fédération publie le calendrier de la saison suivante, l'étiquette change toute seule
 * et l'app cesse d'afficher les règles (zones du classement) de la saison d'avant.
 *
 * Ce qui reste relevé à la main chaque été est valable pour SETTINGS_SEASON seulement :
 *   - numéros des séries nationales, flamandes et de la coupe sur le site de la RBFA (src/bfl.mjs, BFL_SERIES) ;
 *   - codes des divisions des fichiers de la nuit (src/rbfa.mjs) ;
 *   - salles des clubs de Division 1 (data/salles-nationale.json) ;
 *   - page de l'Interprovinciale sur lffs.eu (src/merge.mjs, PROVINCES) ;
 *   - dans l'app : zones du classement (src/domain/zones.ts) et tours de la coupe.
 * Tant que ces réglages datent d'une saison passée, le gardien le signale (src/guard.mjs)
 * et la lecture en direct est coupée pour la province concernée (src/bfl.mjs).
 *
 * Aucune dépendance : ce fichier est aussi lu par le gardien et par les tests.
 */

/** Saison pour laquelle les réglages relevés à la main sont valables. */
export const SETTINGS_SEASON = '2026-2027';

/** Une province « vote » pour sa saison à partir de ce nombre de matchs datés. */
export const MIN_GAMES = 20;

/** Saison d'une date « AAAA-MM-JJ » (ou ISO complète) ; null si la date est illisible. */
export function seasonOf(date) {
  const m = /^(\d{4})-(\d{2})/.exec(String(date ?? ''));
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return month >= 7 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
}

/** Saison suivante (« 2026-2027 » → « 2027-2028 ») ; null si l'étiquette est illisible. */
export function nextSeason(season) {
  const m = /^(\d{4})-(\d{4})$/.exec(String(season ?? ''));
  return m ? `${Number(m[1]) + 1}-${Number(m[2]) + 1}` : null;
}

/**
 * Saison d'une province : celle de la majorité de ses matchs datés.
 * null s'il y a moins de `min` matchs datés (trop peu pour décider : un tournoi d'été ne fait pas une saison).
 */
export function provinceSeason(province, min = MIN_GAMES) {
  const count = new Map();
  let dated = 0;
  for (const s of province?.series ?? []) {
    for (const g of s.games ?? []) {
      const k = seasonOf(g?.date);
      if (!k) continue;
      dated++;
      count.set(k, (count.get(k) ?? 0) + 1);
    }
  }
  if (dated < min) return null;
  // À égalité : la plus récente.
  return [...count].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0][0];
}

/** Saison des données : la plus récente parmi celles des provinces (null si aucune n'a assez de matchs). */
export function dataSeason(data) {
  const all = (data?.provinces ?? []).map((p) => provinceSeason(p)).filter(Boolean).sort();
  return all.at(-1) ?? null;
}

/** Vrai si `a` est une saison plus récente que `b` (les deux doivent être connues). */
export const isLaterSeason = (a, b) => !!a && !!b && a > b;

/**
 * Les réglages relevés à la main sont-ils dépassés ? Renvoie la saison à préparer, sinon null.
 * Dépassés si les données d'une province sont déjà dans une saison plus récente,
 * ou, à défaut, à partir du 15 juillet qui suit la saison des réglages (les fédérations ont alors créé leurs séries).
 */
export function staleSettings(data, now, settings = SETTINGS_SEASON) {
  const seen = dataSeason(data);
  if (isLaterSeason(seen, settings)) return seen;
  const next = nextSeason(settings);
  const day = String(now ?? '').slice(0, 10);
  if (next && day >= `${next.slice(0, 4)}-07-15`) return next;
  return null;
}
