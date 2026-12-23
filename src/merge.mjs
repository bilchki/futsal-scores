/**
 * Fusionne ce que le robot vient de lire avec la version publiée précédente.
 * Règle d'or : en cas de doute (page en panne, réponse vide), on GARDE l'ancienne donnée.
 */
import { cleanGame, cleanRanking, cleanSerie, findForbidden } from './sanitize.mjs';
import { compactProvince, expandProvince } from './compact.mjs';
import { dataSeason, isLaterSeason, seasonOf, SETTINGS_SEASON } from './season.mjs';

export const FORMAT_VERSION = 2;

export const PROVINCES = [
  { id: 'bbw', name: 'Bruxelles - Brabant wallon', path: '/competitions-bruxelles-brabant-wallon/' },
  { id: 'hainaut', name: 'Hainaut', path: '/competitions-hainaut/' },
  { id: 'liege', name: 'Liège', path: '/competitions-liege/' },
  { id: 'luxembourg', name: 'Luxembourg', path: '/competitions-luxembourg/' },
  { id: 'namur', name: 'Namur', path: '/competitions-namur/' },
  { id: 'ip', name: 'Interprovinciale', path: '/championnat-interprovincial-25-26/' },
];

const byDateTime = (a, b) => `${a.date ?? '9999'} ${a.time ?? ''}`.localeCompare(`${b.date ?? '9999'} ${b.time ?? ''}`);

/**
 * @param previous données publiées précédemment (ou null)
 * @param captured { [provinceId]: { ok, series: raw[], weekGames: raw[], rankings: {serieId: raw[]}, fullGames: {serieId: raw[]} } }
 * @param now date ISO de la mise à jour
 */
export function merge(previous, captured, now, { complete = true } = {}) {
  const report = [];
  const usable = previous?.version === FORMAT_VERSION ? previous : null;
  const prevProv = new Map((usable?.provinces ?? []).map((p) => [p.id, expandProvince(p)]));
  const provinces = [];

  for (const def of PROVINCES) {
    const cap = captured[def.id];
    const old = prevProv.get(def.id);
    if (cap?.skipped) {
      if (old) provinces.push(compactProvince(old));
      report.push(`${def.id}: aucun match en attente de score, inchangé`);
      continue;
    }
    if (!cap || !cap.ok || !Array.isArray(cap.series) || cap.series.length === 0) {
      if (old) provinces.push(compactProvince(old));
      report.push(`${def.id}: lecture impossible, version précédente conservée${old ? '' : ' (aucune)'}`);
      continue;
    }
    const oldSeries = new Map((old?.series ?? []).map((s) => [s.id, s]));
    const series = cap.series.map(cleanSerie).filter((s) => s.id).map((s) => {
      const o = oldSeries.get(s.id);
      // Calendrier : complet s'il vient d'être lu, sinon l'ancien, puis mise à jour par les matchs de la semaine.
      const games = new Map();
      const full = cap.fullGames?.[s.id];
      const base = Array.isArray(full) && full.length > 0 ? full.map(cleanGame) : (o?.games ?? []);
      for (const g of base) if (g.id) games.set(g.id, g);
      for (const raw of cap.weekGames ?? []) {
        if (Number(raw.serie_id) !== s.id) continue;
        const g = cleanGame(raw);
        if (g.id) games.set(g.id, g);
      }
      const rk = cap.rankings?.[s.id];
      const hasNewRanking = Array.isArray(rk) && rk.length > 0;
      return {
        ...s,
        ranking: hasNewRanking ? rk.map(cleanRanking).sort((a, b) => (a.position ?? 99) - (b.position ?? 99)) : (o?.ranking ?? []),
        rankingUpdatedAt: hasNewRanking ? now : (o?.rankingUpdatedAt ?? null),
        calendarUpdatedAt: Array.isArray(full) && full.length > 0 ? now : (o?.calendarUpdatedAt ?? null),
        games: [...games.values()].sort(byDateTime),
      };
    });
    const nGames = series.reduce((n, s) => n + s.games.length, 0);
    // Des séries mais plus aucun match, alors qu'il y en avait : calendrier de la nouvelle saison pas encore publié
    // (ou page en panne). On garde la saison d'avant en entier plutôt que de publier une province vide.
    const oldGames = (old?.series ?? []).reduce((n, s) => n + (s.games?.length ?? 0), 0);
    if (nGames === 0 && oldGames > 0) {
      provinces.push(compactProvince(old));
      report.push(`${def.id}: ${series.length} séries mais aucun match (calendrier pas encore publié ?), version précédente conservée`);
      continue;
    }
    const nRank = series.filter((s) => s.ranking.length > 0).length;
    report.push(`${def.id}: ${series.length} séries, ${nGames} matchs, ${nRank} classements`);
    provinces.push(compactProvince({ id: def.id, name: def.name, updatedAt: now, series }));
  }

  const data = {
    version: FORMAT_VERSION,
    updatedAt: now,
    // Dernier relevé complet (toutes les séries) : le robot en refait un au moins toutes les 20 h.
    completeAt: complete ? now : (usable?.completeAt ?? null),
    // Saison déduite des dates des matchs (src/season.mjs) ; recalculée par run.mjs une fois la Nationale et la Flandre ajoutées.
    season: dataSeason({ provinces }) ?? usable?.season ?? seasonOf(now) ?? SETTINGS_SEASON,
    source: { label: 'Données publiques de lffs.eu', url: 'https://www.lffs.eu/' },
    notice: 'Application indépendante, non affiliée à la LFFS. Vérifiez les informations importantes sur lffs.eu.',
    provinces,
  };
  return { data, report };
}

/** Vérifications avant publication. Renvoie la liste des problèmes (vide = OK). */
export function validate(data, previous) {
  const problems = [];
  const forbidden = findForbidden(data);
  if (forbidden.length) problems.push(`champs interdits présents : ${forbidden.slice(0, 5).join(', ')}`);
  if (!Array.isArray(data.provinces) || data.provinces.length === 0) problems.push('aucune province');
  const count = (d) => (d?.provinces ?? []).reduce((n, p) => n + (p.series ?? []).reduce((m, s) => m + (s.games?.length ?? 0), 0), 0);
  const now = count(data);
  const before = count(previous);
  if (now === 0) problems.push('aucun match');
  // Première publication d'une nouvelle saison : les calendriers arrivent petit à petit, la baisse est normale.
  const newSeason = isLaterSeason(dataSeason(data), dataSeason(previous));
  if (before > 0 && now < before * 0.5 && !newSeason) problems.push(`trop de matchs perdus (${before} → ${now})`);
  return problems;
}
