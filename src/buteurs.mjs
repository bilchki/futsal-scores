/**
 * Meilleurs buteurs de la Division 1 nationale, repris de la page publique de Futsal Belgium
 * (futsalbelgium.com, « Topschutters »). Une seule page lue, et seulement après un nouveau score en D1
 * (ou si le classement gardé a plus de 12 h), comme un visiteur.
 * Seuls le nom du joueur, son équipe et son nombre de buts sont repris.
 * Le résultat est rangé dans la série D1 de la « province » nat : serie.scorers.
 */

export const SCORERS_PAGE = 'http://futsalbelgium.com/season/topscorers.asp';
const PRINT_PAGE = (season) => `http://futsalbelgium.com/season/inc_topscorers.asp?season=${encodeURIComponent(season)}`;
const D1_SERIES_ID = 99000;
const MAX_ROWS = 300;

const decodeEntities = (s) =>
  s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const cellText = (html) => decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Lignes du tableau « Speler / Ploeg / Doelpunten » : [{ player, team, goals }]. */
export function parseScorers(html) {
  const title = cellText((html.match(/TOPSCHUTTERS[\s\S]{0,80}?AFDELING[\s\S]{0,40}?(\d{4}-\d{4})/i) ?? [''])[0]);
  const season = (title.match(/\d{4}-\d{4}/) ?? [null])[0];
  const division = (title.match(/AFDELING\s+(\S+)/i) ?? [null, null])[1];
  const table = html.split(/Doelpunten/i)[1] ?? '';
  const rows = [];
  for (const tr of table.split(/<tr[^>]*>/i).slice(1)) {
    const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => cellText(m[1]));
    if (cells.length < 3) continue;
    const goals = Number(cells[2]);
    if (!cells[0] || !Number.isInteger(goals) || goals < 0 || goals > 500) continue;
    rows.push({ player: cells[0].slice(0, 80), team: cells[1].slice(0, 120), goals });
    if (rows.length >= MAX_ROWS) break;
  }
  return { season, division, rows };
}

const norm = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(a|b)$/, '')
    .trim();

/**
 * Classement prêt à publier : rang (ex aequo), joueur, équipes (id RBFA si reconnue), buts.
 * teams : { id: { name } } des équipes de la D1 nationale.
 */
export function buildScorers(parsed, teams, now) {
  const byName = new Map(Object.entries(teams).map(([id, t]) => [norm(t.name ?? ''), Number(id)]));
  const rows = [...parsed.rows].sort((a, b) => b.goals - a.goals);
  let rank = 0;
  return {
    updatedAt: now,
    season: parsed.season,
    source: { label: 'Futsal Belgium', url: SCORERS_PAGE },
    rows: rows.map((r, i) => {
      if (i === 0 || r.goals !== rows[i - 1].goals) rank = i + 1;
      const names = r.team.split(' / ').map((s) => s.trim()).filter(Boolean);
      return [rank, r.player, names.map((n) => byName.get(norm(n)) ?? null), names, r.goals];
    }),
  };
}

/** Ajoute serie.scorers à la D1 de nat. En cas d'échec, garde le classement précédent. */
export async function addScorers(nat, prevNat, season, now, fetchImpl = fetch) {
  const d1 = nat?.series?.find((s) => s.id === D1_SERIES_ID);
  if (!d1) return;
  const teamIds = new Set(d1.games.flatMap((g) => [g.home, g.away]).filter((x) => x != null));
  const teams = Object.fromEntries([...teamIds].map((id) => [id, nat.teams[String(id)] ?? {}]));
  // Le classement précédent n'est gardé que pour la même saison (il disparaît en fin de saison).
  const old = prevNat?.series?.find((s) => s.id === D1_SERIES_ID)?.scorers ?? null;
  const previous = old?.season === season ? old : null;
  // Ménager futsalbelgium.com : la page n'est relue que si un match de D1 vient de recevoir son score,
  // ou si le classement gardé a plus de 12 heures.
  const prevD1 = prevNat?.series?.find((s) => s.id === D1_SERIES_ID);
  const scoredBefore = new Set((prevD1?.games ?? []).filter((g) => g.hs != null).map((g) => g.id));
  const newScore = d1.games.some((g) => g.hs != null && !scoredBefore.has(g.id));
  const ageH = previous?.updatedAt ? (Date.parse(now) - Date.parse(previous.updatedAt)) / 3600000 : Infinity;
  if (previous && !newScore && ageH < 12) {
    d1.scorers = previous;
    console.log('buteurs D1 : aucun nouveau score en D1, page non relue');
    return;
  }
  try {
    const r = await fetchImpl(PRINT_PAGE(season), { headers: { 'user-agent': 'Mozilla/5.0 (futsal-scores; releve apres les matchs de D1)' }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const html = new TextDecoder('latin1').decode(await r.arrayBuffer());
    const parsed = parseScorers(html);
    if (parsed.season !== season) throw new Error(`saison ${parsed.season ?? 'inconnue'} au lieu de ${season}`);
    if (parsed.division && parsed.division !== '1') throw new Error(`division ${parsed.division}`);
    if (!parsed.rows.length) throw new Error('aucun buteur');
    d1.scorers = buildScorers(parsed, teams, now);
    const unknown = new Set(d1.scorers.rows.flatMap((x) => x[3].filter((_, i) => x[2][i] == null)));
    console.log(`buteurs D1 : ${d1.scorers.rows.length} joueurs (Futsal Belgium)${unknown.size ? `, équipes non reconnues : ${[...unknown].join(', ')}` : ''}`);
  } catch (e) {
    if (previous) d1.scorers = previous;
    console.log(`buteurs D1 : lecture impossible (${e.message}), version précédente ${previous ? 'conservée' : 'absente'}`);
  }
}
