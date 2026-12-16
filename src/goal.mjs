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
