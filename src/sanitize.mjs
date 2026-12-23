/**
 * Ne garde QUE les faits sportifs publics, par liste fermée de champs.
 *
 * Ce que la page publique reçoit contient aussi des données à ne jamais reprendre :
 * codes PIN des équipes et code de match (servent à encoder les résultats),
 * noms des arbitres, e-mails et téléphones des clubs, logos.
 * Rien de tout ça ne sort d'ici : chaque objet est reconstruit champ par champ.
 */

const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? null : String(v).trim());
const int = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Math.trunc(Number(v)));

/**
 * Matricule du club d'une équipe : donné tel quel par un match (7524), ou en tête de la référence de l'équipe
 * dans un classement (« 7524SEN1 »). Sert à relier une équipe au relevé des cartes jaunes, rangé par club.
 */
const club = (v) => {
  const n = Number(/^\d+/.exec(String(v ?? ''))?.[0]);
  return n > 0 ? { club: n } : {};
};

/** Une couleur telle que le club l'a encodée (« BLEU MARINE », « Orange/Bleu ») ; « NON COMMUNIQUE » ou vide : rien. */
const colour = (v) => {
  const s = str(v)?.replace(/\s+/g, ' ');
  return s && s.length <= 40 && !/^(non\s+communiqu|n\.?\s?c\.?$|\?+$|-+$|\/$)/i.test(s) ? s : null;
};

/**
 * Couleurs d'une équipe, lues sur un match : kit = [maillot, short], kit2 = les couleurs de réserve s'il y en a.
 * Fait sportif public (pour que l'équipe visiteuse sache quelle couleur éviter).
 */
const kits = (g, side) => {
  const main = [colour(g[`${side}_team_jersey_color`]), colour(g[`${side}_team_short_color`])];
  const spare = [colour(g[`${side}_team_jersey_reserve_color`]), colour(g[`${side}_team_short_reserve_color`])];
  return { ...(main[0] || main[1] ? { kit: main } : {}), ...(spare[0] || spare[1] ? { kit2: spare } : {}) };
};

/** 1 = à jouer, 2 = joué, 6 = remis (relevé sur lffs.eu le 11/12/2026). */
export function gameStatus(g) {
  const hf = int(g.home_forfeit_status_id) ?? 0;
  const af = int(g.away_forfeit_status_id) ?? 0;
  if (hf > 0 || af > 0) return 'forfait';
  switch (int(g.game_status_id)) {
    case 2: return int(g.home_score) !== null && int(g.away_score) !== null ? 'joue' : 'a-confirmer';
    case 6: return 'remis';
    case 1: return 'prevu';
    default: return 'autre';
  }
}

export function cleanGame(g) {
  const status = gameStatus(g);
  const hf = int(g.home_forfeit_status_id) ?? 0;
  const af = int(g.away_forfeit_status_id) ?? 0;
  const withScore = status === 'joue' || status === 'forfait';
  return {
    id: int(g.id),
    ref: str(g.reference),
    serieId: int(g.serie_id),
    week: int(g.week),
    round: str(g.round),
    date: str(g.date), // AAAA-MM-JJ
    time: g.time ? str(g.time).slice(0, 5) : null, // HH:MM
    status,
    forfeit: hf > 0 && af > 0 ? 'both' : hf > 0 ? 'home' : af > 0 ? 'away' : null,
    home: { id: int(g.home_team_id), name: str(g.home_team_name), short: str(g.home_team_short_name), ...club(g.home_club_reference), ...kits(g, 'home') },
    away: { id: int(g.away_team_id), name: str(g.away_team_name), short: str(g.away_team_short_name), ...club(g.away_club_reference), ...kits(g, 'away') },
    homeScore: withScore ? int(g.home_score) : null,
    awayScore: withScore ? int(g.away_score) : null,
    venue: g.venue_id ? { short: str(g.venue_short_name), name: str(g.venue_name), city: str(g.venue_city) } : null,
  };
}

function parseSeq(v) {
  try {
    const a = typeof v === 'string' ? JSON.parse(v) : v;
    return Array.isArray(a) ? a.filter((x) => ['W', 'D', 'L', 'F'].includes(x)).slice(-5) : [];
  } catch {
    return [];
  }
}

export function cleanRanking(r) {
  return {
    position: int(r.position),
    team: { id: int(r.team_id), name: str(r.team_name), short: str(r.team_short_name), ...club(r.team_reference) },
    played: int(r.played),
    wins: int(r.wins),
    draws: int(r.draws),
    losses: int(r.losses),
    forfeits: int(r.forfeits),
    goalsFor: int(r.score_for),
    goalsAgainst: int(r.score_against),
    points: int(r.points),
    form: parseSeq(r.result_sequence),
  };
}

export function cleanSerie(s) {
  return {
    id: int(s.id),
    ref: str(s.reference),
    short: str(s.short_name),
    name: str(s.name),
    division: str(s.division_name),
    competitionId: int(s.competition_id),
    competition: str(s.competition_name),
    kind: int(s.type_competition) === 0 ? 'championnat' : 'coupe',
  };
}

/** Champs interdits : si l'un d'eux apparaît dans la sortie, c'est un bug. */
export const FORBIDDEN_KEYS = ['home_team_pin', 'away_team_pin', 'pin', 'code', 'email', 'mobile', 'phone', 'referees', 'referee', 'logo_img_url', 'fees', 'expenses_travel'];

export function findForbidden(obj, path = '$') {
  const hits = [];
  if (Array.isArray(obj)) obj.forEach((v, i) => hits.push(...findForbidden(v, `${path}[${i}]`)));
  else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN_KEYS.includes(k) || /pin$|email|mobile|referee/i.test(k)) hits.push(`${path}.${k}`);
      hits.push(...findForbidden(v, `${path}.${k}`));
    }
  }
  return hits;
}
