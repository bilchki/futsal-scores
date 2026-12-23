/**
 * Format publié (version 2) : chaque équipe et chaque salle n'apparaît qu'une fois par province,
 * les matchs et classements n'y font référence que par identifiant. Le fichier est ~3x plus léger,
 * ce qui permet à l'app de garder chaque province dans le stockage du téléphone.
 */

export function compactProvince(p) {
  const teams = {};
  const venues = {};
  const team = (t) => {
    if (!t || t.id == null) return null;
    teams[t.id] ??= { name: t.name, short: t.short };
    // Matricule du club (lffs.eu) : gardé dès qu'une ligne le donne.
    if (t.club && !teams[t.id].club) teams[t.id].club = t.club;
    // Couleurs des maillots (lffs.eu) : les premières rencontrées, les matchs étant rangés du plus ancien au plus récent
    // dans chaque série ; un passage qui ne les redonne pas garde celles d'avant.
    if (t.kit && !teams[t.id].kit) teams[t.id].kit = t.kit;
    if (t.kit2 && !teams[t.id].kit2) teams[t.id].kit2 = t.kit2;
    return t.id;
  };
  const series = p.series.map((s) => ({
    id: s.id, ref: s.ref, short: s.short, name: s.name, division: s.division,
    competitionId: s.competitionId, competition: s.competition, kind: s.kind,
    rankingUpdatedAt: s.rankingUpdatedAt, calendarUpdatedAt: s.calendarUpdatedAt,
    ranking: s.ranking.map((r) => ({
      position: r.position, teamId: team(r.team), played: r.played, wins: r.wins, draws: r.draws, losses: r.losses,
      forfeits: r.forfeits, goalsFor: r.goalsFor, goalsAgainst: r.goalsAgainst, points: r.points, form: r.form,
    })),
    games: s.games.map((g) => {
      if (g.venue?.short) venues[g.venue.short] ??= { name: g.venue.name, city: g.venue.city };
      return {
        id: g.id, ref: g.ref, week: g.week, round: g.round, date: g.date, time: g.time, status: g.status, forfeit: g.forfeit,
        home: team(g.home), away: team(g.away), hs: g.homeScore, as: g.awayScore, venue: g.venue?.short ?? null,
      };
    }),
  }));
  return { id: p.id, name: p.name, updatedAt: p.updatedAt, teams, venues, series };
}

export function expandProvince(p) {
  const team = (id) => (id == null ? { id: null, name: null, short: null } : { id, ...(p.teams?.[id] ?? { name: null, short: null }) });
  return {
    id: p.id, name: p.name, updatedAt: p.updatedAt,
    series: (p.series ?? []).map((s) => ({
      ...s,
      ranking: (s.ranking ?? []).map(({ teamId, ...r }) => ({ ...r, team: team(teamId) })),
      games: (s.games ?? []).map((g) => ({
        id: g.id, ref: g.ref, serieId: s.id, week: g.week, round: g.round, date: g.date, time: g.time, status: g.status, forfeit: g.forfeit,
        home: team(g.home), away: team(g.away), homeScore: g.hs, awayScore: g.as,
        venue: g.venue ? { short: g.venue, ...(p.venues?.[g.venue] ?? { name: null, city: null }) } : null,
      })),
    })),
  };
}
