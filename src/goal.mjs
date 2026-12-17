/**
 * Goal du mois : liste des matchs joués récemment, envoyée à la base (robot_sync_goal_matches).
 * Un but proposé dans l'app doit venir d'un de ces matchs (identifiant « province:match »).
 * tier 1 = D1 et D2 nationales seniors (prioritaires dans la file du tournoi), 2 = le reste.
 */
export const KEEP_DAYS = 75;

const TIER1 = /^division (1|2a|2b)$/i;

export function buildGoalMatches(data, now = new Date()) {
  const from = new Date(now.getTime() - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
  const to = now.toISOString().slice(0, 10);
  const rows = [];
  for (const p of data?.provinces ?? []) {
    const name = (id) => {
      const t = p.teams?.[id];
      return (t?.name ?? t?.short ?? '').trim().slice(0, 80);
    };
    for (const s of p.series ?? []) {
      const label = (s.name ?? s.short ?? '').trim();
      const division = (p.id === 'nat' ? label : `${label} · ${p.name}`).slice(0, 80);
      const tier = p.id === 'nat' && s.kind === 'championnat' && TIER1.test(label) ? 1 : 2;
      for (const g of s.games ?? []) {
        if (g.status !== 'joue' || g.forfeit || !g.date || g.date < from || g.date > to) continue;
        const home = name(g.home);
        const away = name(g.away);
        if (!home || !away || !division) continue;
        rows.push({ id: `${p.id}:${g.id}`, played_on: g.date, home, away, division, tier });
      }
    }
  }
  return rows;
}

/** Catégorie d'une série d'après son nom (même règle que l'app : src/data/real/mapDataset.ts, categoryOf). */
export function categoryOf(name, short) {
  const n = `${name ?? ''} ${short ?? ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/veteran|\bvet/.test(n)) return 'veterans';
  if (/dame|\bdam/.test(n)) return 'dames';
  if (/\bu\d\d\b/.test(n)) return 'jeunes';
  if (/diablotin|preminim|premini|minime|cadet|scolaire|espoir|jeune|\bdia|\bprem?[a-c0-9]*\b|\bmin[a-c0-9]*\b|\bcad[a-c0-9]*\b|\bsco[a-c0-9]*\b/.test(n)) return 'jeunes';
  return 'seniors';
}

/**
 * Goal du mois sans match : équipes Seniors et Vétérans (robot_sync_goal_teams). Identifiant « province:équipe »,
 * série du championnat de préférence (sinon la coupe), même priorité D1/D2 que pour les matchs.
 */
export function buildGoalTeams(data) {
  const out = new Map();
  for (const p of data?.provinces ?? []) {
    for (const s of p.series ?? []) {
      if (!['seniors', 'veterans'].includes(categoryOf(s.name, s.short))) continue;
      const label = (s.name ?? s.short ?? '').trim();
      if (!label) continue;
      const division = (p.id === 'nat' ? label : `${label} · ${p.name}`).slice(0, 80);
      const tier = p.id === 'nat' && s.kind === 'championnat' && TIER1.test(label) ? 1 : 2;
      const ids = new Set();
      for (const g of s.games ?? []) for (const id of [g.home, g.away]) if (id != null) ids.add(id);
      for (const r of s.ranking ?? []) if (r.teamId != null) ids.add(r.teamId);
      for (const id of ids) {
        const t = p.teams?.[id];
        const name = (t?.name ?? t?.short ?? '').trim().slice(0, 80);
        const key = `${p.id}:${id}`;
        if (!name || !/^[a-z]{2,10}:[0-9]{1,12}$/.test(key)) continue;
        const prev = out.get(key);
        if (prev && (prev.championnat || s.kind !== 'championnat')) continue;
        out.set(key, { id: key, name, division, tier, championnat: s.kind === 'championnat' });
      }
    }
  }
  return [...out.values()].map(({ championnat, ...row }) => row);
}
