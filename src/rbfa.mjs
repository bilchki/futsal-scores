/**
 * Futsal national (RBFA) : calendrier, résultats et classements des divisions nationales,
 * lus dans les fichiers CSV que la RBFA publie chaque nuit (page « Downloads » de Voetbal Vlaanderen).
 * Le résultat est une « province » d'identifiant nat, au même format compact que les autres.
 * Seuls les faits sportifs sont repris (équipes, dates, scores, classements) : pas les arbitres.
 */
import zlib from 'node:zlib';

export const RBFA_FILES = {
  results: 'https://static.rbfa.be/project/publiek/download/natresdownS.zip',
  rankings: 'https://static.rbfa.be/project/publiek/download/natcltdownS.zip',
};

/** Codes RBFA des séries → id fixe (stable d'une saison à l'autre) et nom affiché. */
export const NAT_SERIES = [
  { code: '1', id: 99000, name: 'Division 1', short: 'D1' },
  { code: '2A', id: 99001, name: 'Division 2A', short: 'D2A' },
  { code: '2B', id: 99002, name: 'Division 2B', short: 'D2B' },
  { code: 'D1A', id: 99003, name: 'Division 1 Dames', short: 'D1 Dames' },
  { code: 'U21/1', id: 99004, name: 'U21 Division 1', short: 'U21 D1' },
  { code: 'U21/2A', id: 99005, name: 'U21 Division 2A', short: 'U21 D2A' },
  { code: 'U21/2B', id: 99006, name: 'U21 Division 2B', short: 'U21 D2B' },
  { code: '17A', id: 99007, name: 'U17', short: 'U17' },
  { code: '15A', id: 99008, name: 'U15', short: 'U15' },
];

/** Premier fichier d'une archive zip (lecture du répertoire central, méthodes « stocké » et « deflate »). */
export function unzipFirst(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('archive zip illisible');
  const cd = buf.readUInt32LE(eocd + 16);
  if (buf.readUInt32LE(cd) !== 0x02014b50) throw new Error('répertoire zip illisible');
  const method = buf.readUInt16LE(cd + 10);
  const size = buf.readUInt32LE(cd + 20);
  const local = buf.readUInt32LE(cd + 42);
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + size);
  if (method === 0) return data;
  if (method === 8) return zlib.inflateRawSync(data);
  throw new Error(`compression zip non gérée (${method})`);
}

/** CSV RBFA : séparateur « ; », encodage Latin-1, première ligne = en-têtes. */
export function parseCsv(bytes) {
  const lines = new TextDecoder('latin1').decode(bytes).trim().split(/\r?\n/);
  const head = lines.shift().split(';').map((h) => h.trim());
  return lines.filter((l) => l.trim()).map((l) => {
    const cells = l.split(';');
    return Object.fromEntries(head.map((h, i) => [h, (cells[i] ?? '').trim()]));
  });
}

/** Identifiant numérique stable à partir d'un texte (FNV-1a). */
function stableId(base, text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return base + ((h >>> 0) % 90000000);
}

const int = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Math.trunc(Number(v)));
const isoDate = (d) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const byDateTime = (a, b) => `${a.date ?? '9999'} ${a.time ?? ''}`.localeCompare(`${b.date ?? '9999'} ${b.time ?? ''}`);

/**
 * @param results lignes du CSV « calendrier et résultats » (DIV, DATE, HOUR, HOME, AWAY, RH, RA, STATUS, MD…)
 * @param rankings lignes du CSV « classements » (DIV, POS, TEAM, M, W, L, D, G+, G-, PTS, PER)
 */
export function buildNational(results, rankings, now, homes = { teams: {} }) {
  return buildFromFiles(results, rankings, now, homes, NATIONAL);
}

/** Province « Nationale » : réglages de buildFromFiles. */
export const NATIONAL = { id: 'nat', name: 'Nationale', defs: NAT_SERIES, competitionId: 990, competition: 'Championnat national (RBFA)', refPrefix: 'RBFA' };

/**
 * Province construite à partir des deux fichiers (résultats, classements) de la RBFA ou de Voetbal Vlaanderen.
 * opts : { id, name, defs (séries gardées), competitionId, competition, refPrefix, venueKey }.
 */
export function buildFromFiles(results, rankings, now, homes, opts) {
  const teams = {};
  const teamId = (code, name) => {
    const id = stableId(1000000000, `${code}|${name.toLowerCase()}`);
    teams[id] ??= { name, short: name };
    return id;
  };
  const series = [];
  // Clé de chaque match pour la lecture en direct (src/bfl.mjs) : série, date, matricules. Non publiée.
  const keys = new Map();
  // Matricule du club de chaque équipe (logos autorisés, src/logos.mjs). Non publié.
  const mats = new Map();
  for (const def of opts.defs) {
    const res = results.filter((r) => r.DIV === def.code && r.HOME && r.AWAY);
    const clt = rankings.filter((r) => r.DIV === def.code && r.TEAM);
    if (!res.length && !clt.length) continue;
    const ranking = clt
      .map((r) => ({
        position: int(r.POS), teamId: teamId(def.code, r.TEAM), played: int(r.M),
        // Attention : l'ordre des colonnes RBFA est victoires (W), DÉFAITES (L), nuls (D).
        wins: int(r.W), draws: int(r.D), losses: int(r.L), forfeits: null,
        goalsFor: int(r['G+']), goalsAgainst: int(r['G-']), points: int(r.PTS), form: [],
      }))
      .sort((a, b) => (a.position ?? 99) - (b.position ?? 99));
    const games = res
      .map((r) => {
        const date = isoDate(r.DATE);
        const hs = int(r.RH);
        const as = int(r.RA);
        const scored = hs != null && as != null;
        let status = scored ? 'joue' : 'prevu';
        let forfeit = null;
        if (r.STATUS === 'PP') status = 'remis';
        if (r.STATUS === 'F1' || r.STATUS === 'F2') {
          status = 'forfait';
          forfeit = r.STATUS === 'F2' ? 'both' : scored ? (hs < as ? 'home' : 'away') : null;
        }
        const home = teamId(def.code, r.HOME);
        const away = teamId(def.code, r.AWAY);
        const id = stableId(2000000000, `${def.code}|${date}|${r.HOME.toLowerCase()}|${r.AWAY.toLowerCase()}`);
        keys.set(id, { code: def.code, date, mh: r.REGNUMBERHOME || null, ma: r.REGNUMBERAWAY || null });
        if (r.REGNUMBERHOME) mats.set(home, String(r.REGNUMBERHOME));
        if (r.REGNUMBERAWAY) mats.set(away, String(r.REGNUMBERAWAY));
        return {
          id,
          ref: `${opts.refPrefix} ${def.short} J${r.MD}`, week: int(r.MD), round: r.MD || null, date, time: r.HOUR || null,
          status, forfeit, home, away, hs: status === 'remis' ? null : hs, as: status === 'remis' ? null : as,
          // Salle : celle où l'équipe reçoit d'habitude (liste tenue à la main), sinon inconnue.
          venue: homes?.teams?.[`${def.code}|${r.HOME}`] ?? null,
        };
      })
      .filter((g) => g.date)
      .sort(byDateTime);
    series.push({
      id: def.id, ref: def.short, short: def.short, name: def.name, division: def.name,
      competitionId: opts.competitionId, competition: opts.competition, kind: 'championnat',
      rankingUpdatedAt: ranking.length ? now : null, calendarUpdatedAt: now, ranking, games,
    });
  }
  const nat = { id: opts.id, name: opts.name, updatedAt: now, teams, venues: {}, series };
  Object.defineProperty(nat, 'keys', { value: keys, enumerable: false });
  Object.defineProperty(nat, 'mats', { value: mats, enumerable: false });
  return nat;
}

/** Fichiers de Voetbal Vlaanderen (futsal, mis à jour chaque nuit), même format que ceux de la RBFA. */
export const VV_FILES = {
  results: 'https://static.rbfa.be/project/publiek/download/vvlresdownS.zip',
  rankings: 'https://static.rbfa.be/project/publiek/download/vvlcltdownS.zip',
};

/**
 * Séries de Voetbal Vlaanderen gardées (décision de Bilal, 19/12/2026) : Interprovinciale flamande et jeunes
 * U17 et U15 (1re phase, puis 2e phase à partir de janvier). Ids fixes (98000…), comme pour la Nationale.
 */
export const VV_SERIES = [
  ...['A', 'B', 'C', 'D'].map((l, i) => ({ code: `IPF${l}`, id: 98000 + i, name: `IP ${l}`, short: `IP ${l}` })),
  // Par âge : les 7 séries de la 1re phase, puis les 7 de la 2e phase (à partir de janvier).
  ...['U17', 'U15'].flatMap((u, j) => [
    ...'ABCDEFG'.split('').map((l, i) => ({ code: `${u}${l}`, id: 98010 + j * 20 + i, name: `${u} ${l}`, short: `${u} ${l}` })),
    ...'ABCDEFG'.split('').map((l, i) => ({ code: `2${u}${l}`, id: 98060 + j * 20 + i, name: `${u} ${l} (2e phase)`, short: `${u} ${l} (2e phase)` })),
  ]),
];

/** Province « Flandre » : réglages de buildFromFiles. */
export const FLANDERS = { id: 'vl', name: 'Flandre', defs: VV_SERIES, competitionId: 980, competition: 'Voetbal Vlaanderen', refPrefix: 'VV' };

/** Télécharge les deux fichiers de Voetbal Vlaanderen et construit la province vl. Lève une erreur en cas de problème. */
export async function fetchFlanders(now, fetchImpl = fetch) {
  const get = async (url) => {
    const r = await fetchImpl(url, { headers: { 'user-agent': 'futsal-scores (application Futsal BE)' } });
    if (!r.ok) throw new Error(`${url} : ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  };
  const results = parseCsv(unzipFirst(await get(VV_FILES.results)));
  const rankings = parseCsv(unzipFirst(await get(VV_FILES.rankings)));
  const vl = buildFromFiles(results, rankings, now, null, FLANDERS);
  const nGames = vl.series.reduce((n, s) => n + s.games.length, 0);
  if (!vl.series.length || nGames === 0) throw new Error('fichiers Voetbal Vlaanderen vides');
  return vl;
}

/** Télécharge les deux fichiers et construit la province nat. Lève une erreur en cas de problème. */
export async function fetchNational(now, homes, fetchImpl = fetch) {
  const get = async (url) => {
    const r = await fetchImpl(url, { headers: { 'user-agent': 'futsal-scores (application gratuite Futsal BE)' } });
    if (!r.ok) throw new Error(`${url} : ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  };
  const results = parseCsv(unzipFirst(await get(RBFA_FILES.results)));
  const rankings = parseCsv(unzipFirst(await get(RBFA_FILES.rankings)));
  const nat = buildNational(results, rankings, now, homes);
  const nGames = nat.series.reduce((n, s) => n + s.games.length, 0);
  if (!nat.series.length || nGames === 0) throw new Error('fichiers RBFA vides');
  return nat;
}
