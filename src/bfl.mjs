import { createHash } from 'node:crypto';
import { learn, nameIn, namesakes, registry, shortName, unclear } from './noms.mjs';
import { usePreviousCalendar, useSiteCalendar } from './sitecal.mjs';
import { minutesSinceKickoff } from './gate.mjs';
import { SETTINGS_SEASON } from './season.mjs';
/**
 * Futsal national en direct : site officiel « Belgian Futsal League » de la RBFA (futsalsite-prod.rbfa.be).
 * Les fichiers CSV de la RBFA (src/rbfa.mjs) ne sont régénérés qu'une fois par nuit ; ce site est à jour
 * dès que le score est encodé. On s'en sert pour :
 *   - les scores que les fichiers n'ont pas encore (même pas encore marqués « terminé » : provisoires, g.prov = 1,
 *     relus et corrigés aux passages suivants jusqu'à l'arrivée des fichiers) ;
 *   - les buts de chaque match (minute, buteur : initiale du prénom + nom, rien d'autre) ;
 *   - les meilleurs buteurs de chaque série, calculés à partir de ces buts ;
 *   - les cartons des joueurs (séries seniors seulement : D1, D2A, D2B, D1 Dames), lus sur la même fiche :
 *     cartons de chaque match et total par joueur et par équipe. Jamais ceux des entraîneurs, ni des U21 et
 *     des jeunes (joueurs mineurs).
 * Les fichiers restent la base (calendrier, classements, forfaits). En cas de problème avec le site,
 * on garde ce que la version précédente avait déjà reçu, et rien ne casse.
 *
 * Le site interroge une adresse GraphQL avec des requêtes « pré-enregistrées » (empreinte sha256).
 * Si la RBFA met son site à jour, les empreintes peuvent changer : relever les nouvelles dans le
 * navigateur (outils de développement, onglet Réseau, requêtes « graphql ») et les remplacer ci-dessous.
 * Les identifiants de séries (CHP_…) changent à chaque saison : les relever sur une page d'équipe du site.
 */

export const BFL_URL = 'https://futsalsite-prod.rbfa.be/graphql';

export const BFL_QUERIES = {
  calendar: {
    name: 'GetSeriesCalendar',
    hash: 'bf4ec6f8c53154da0406f98cd9d3562bfb856eee3db4345b589bf2c2a8ca9da9',
    // Texte de la requête (celui du site) : renvoyé quand le serveur ne connaît pas encore l'empreinte.
    text: 'query GetSeriesCalendar($seriesId: ID!, $endDate: String!, $startDate: String!, $language: Language!) { seriesCalendar(seriesId: $seriesId, startDate: $startDate, endDate: $endDate, language: $language) { id state startTime homeTeam { id name clubId logo } awayTeam { id name clubId logo } outcome { status homeTeamGoals homeTeamPenaltiesScored awayTeamGoals awayTeamPenaltiesScored subscript } series { id } officials { lastName firstName status personAssigned } showScore startDateTimeInThePassed } }',
    // Aucun match dans la période : le site répond « null ».
    empty: [],
  },
  match: { name: 'GetMatchDetail', hash: 'e4194e20528d04a046bd71ea20a044dbd445144b1104f5e6f5992cfdcf43a793' },
  // Classement à jour (celui de l'app et du site RBFA). Empreinte = sha256 du texte, envoyé si le serveur ne la connaît pas.
  rankings: {
    name: 'GetSeriesRankings',
    text: 'query GetSeriesRankings($seriesId: ID!, $language: Language!) { seriesRankings(seriesId: $seriesId, language: $language) { id name visibility { showRanking showFairplay } rankings { type teams { teamId name position clubId logo points matchesPlayed matchesWon matchesLost matchesDrawn goalsFor goalsAgainst goalDifference fairplayPercentage } } } }',
  },
};
BFL_QUERIES.rankings.hash = createHash('sha256').update(BFL_QUERIES.rankings.text).digest('hex');

/** Code de division des fichiers RBFA → identifiant de la série sur le site (saison des réglages, src/season.mjs). */
export const BFL_SERIES = {
  season: SETTINGS_SEASON,
  ids: {
    1: 'CHP_134735',
    '2A': 'CHP_134736',
    '2B': 'CHP_134378',
    D1A: 'CHP_132310',
    'U21/1': 'CHP_135199',
    'U21/2A': 'CHP_135200',
    'U21/2B': 'CHP_130462',
    '17A': 'CHP_130119',
    '15A': 'CHP_130120',
  },
  /**
   * Voetbal Vlaanderen (province vl) : Interprovinciale flamande, U17 et U15 (1re et 2e phase).
   * Relevés le 19/12/2026 avec la requête « competitions » du site (discipline Futsal, comité Voetbal Vlaanderen).
   */
  vl: {
    IPFA: 'CHP_135721', IPFB: 'CHP_135720', IPFC: 'CHP_132786', IPFD: 'CHP_134762',
    U17A: 'CHP_134670', U17B: 'CHP_134671', U17C: 'CHP_134672', U17D: 'CHP_134673', U17E: 'CHP_130266', U17F: 'CHP_130268', U17G: 'CHP_130505',
    U15A: 'CHP_134674', U15B: 'CHP_134675', U15C: 'CHP_134676', U15D: 'CHP_134677', U15E: 'CHP_134678', U15F: 'CHP_130267', U15G: 'CHP_132325',
    '2U17A': 'CHP_132234', '2U17B': 'CHP_132235', '2U17C': 'CHP_132236', '2U17D': 'CHP_132237', '2U17E': 'CHP_132238', '2U17F': 'CHP_131513', '2U17G': 'CHP_136690',
    '2U15A': 'CHP_132239', '2U15B': 'CHP_132240', '2U15C': 'CHP_132241', '2U15D': 'CHP_132242', '2U15E': 'CHP_132243', '2U15F': 'CHP_132244', '2U15G': 'CHP_131514',
  },
  /**
   * Coupes nationales : absentes des fichiers de la nuit, lues seulement sur le site (calendrier + fiches de match).
   * Coupe de Belgique messieurs seniors seulement (décision de Bilal, 21/12/2026 : pas les dames).
   * Identifiant relevé le 21/12/2026 sur la page d'équipe du Sporting Anderlecht Futsal.
   */
  cups: {
    CUP: { seriesId: 'CUP_3725', id: 99010, name: 'Coupe de Belgique', short: 'Coupe', competitionId: 991, competition: 'Coupe de Belgique (RBFA)' },
  },
};

/** Code d'une série nationale (« 1 », « 2A », « CUP »…) : celui de la coupe, sinon celui de son premier match. */
export const seriesCode = (nat, s) => s?.code ?? nat?.keys?.get(s?.games?.[0]?.id)?.code;

/** Série de coupe vide (remplie par le calendrier du site). Son code n'est pas publié. */
export function cupSeries(code, def) {
  const s = {
    id: def.id, ref: def.short, short: def.short, name: def.name, division: def.name,
    competitionId: def.competitionId, competition: def.competition, kind: 'coupe',
    rankingUpdatedAt: null, calendarUpdatedAt: null, ranking: [], games: [],
  };
  Object.defineProperty(s, 'code', { value: code, enumerable: false });
  return s;
}

const plain = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Mots qui ne distinguent pas une salle d'une autre. */
const GENERIC = new Set(('hall halle salle sporthal sportzaal sportcomplex sportcentrum complexe complex centre center centrum sportif sportive sports sport ' +
  'omnisports omnisport communal communale gemeentelijke gemeentelijk stedelijke stedelijk de du des la le les het van d l et en rue').split(' '));
/** Nom d'une salle tel qu'on le publie : sans l'étiquette « Cmp: » que la fédération met devant certains noms. */
const hallName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().replace(/^cmp\s*:\s*/i, '');
/** Deux mots courants collés par une faute de frappe (« Complexe Sportifla Garenne ») : ignorés comme eux. */
const glued = (w) => [...GENERIC].some((g) => g.length >= 4 && w.length > g.length && w.startsWith(g) && GENERIC.has(w.slice(g.length)));
/**
 * Clé d'une salle : sa commune + les mots qui la distinguent, sans les mots courants ni le nom de la commune
 * (« Sporthal Maasmechelen Helix » et « Sporthal De Helix », à Maasmechelen : la même salle).
 */
const hallKey = (name, city) => {
  const town = plain(city).replace(/[^a-z0-9]+/g, ' ').trim();
  const inTown = new Set(town.split(' '));
  const all = [...new Set(plain(hallName(name)).split(/[^a-z0-9]+/).filter((w) => w && !GENERIC.has(w) && !glued(w)))].sort();
  const own = all.filter((w) => !inTown.has(w));
  const words = own.length ? own : all;
  return words.length && town ? `${town}|${words.join(' ')}` : null;
};
const STREET = new Set('rue avenue av chaussee chee boulevard bd bld place pl square dreve allee chemin quai route rte straat laan steenweg stwg weg plein dreef lei baan de du des la le les d l aux au van der den het'.split(' '));
/** Clé d'une adresse : code postal + numéro + mots de la rue (« @1090|3|comte jette »), ou null si elle est incomplète. */
const addressKey = (street, zip) => {
  const tokens = plain(street).split(/[^a-z0-9]+/).filter(Boolean);
  const number = tokens.find((w) => /^\d/.test(w));
  const words = [...new Set(tokens.filter((w) => !/^\d/.test(w) && !STREET.has(w)))].sort();
  const z = String(zip ?? '').trim();
  return /^\d{4}$/.test(z) && number && words.length ? `@${z}|${number}|${words.join(' ')}` : null;
};

/**
 * Salles déjà connues (lffs.eu, liste tenue à la main) : pour ne pas créer une deuxième fois la même salle
 * quand le site de la RBFA la nomme. list : [[code, { name, city, street?, zip? }], …]. Une salle est reconnue
 * par son nom dans sa commune, sinon par son adresse (code postal, numéro, rue). Deux salles au même nom dans la
 * même commune, ou à la même adresse : aucune des deux n'est reprise (dans le doute, on ne fusionne pas).
 * Une salle lue sur une fiche (code VL-…) ne sert de référence que par son adresse, jamais par son nom, et jamais
 * devant une salle connue : une fiche qui nomme autrement une salle déjà publiée, à la même adresse, la retrouve.
 */
export function knownHalls(list) {
  const index = new Map();
  const add = (k, code, v) => {
    if (!k) return;
    const seen = index.get(k);
    index.set(k, seen === undefined || seen?.code === code ? { code, venue: { name: v.name, city: v.city ?? null } } : null);
  };
  const sheets = [];
  for (const [code, v] of list ?? []) {
    if (String(code).startsWith('VL-')) {
      sheets.push([code, v]);
      continue;
    }
    add(hallKey(v?.name, v?.city), code, v);
    add(addressKey(v?.street, v?.zip), code, v);
  }
  const taken = new Set(index.keys());
  for (const [code, v] of sheets) {
    const k = addressKey(v?.street, v?.zip);
    if (k && !taken.has(k)) add(k, code, v);
  }
  return index;
}
const findKnown = (known, name, city, street, zip) => known?.get(hallKey(name, city)) ?? known?.get(addressKey(street, zip)) ?? null;

/**
 * Salle d'une fiche de match : celle déjà connue si c'est la même (known), sinon un code stable VL-… ;
 * { code, venue: { name, city }, address?: { street, zip? }, was? } ou null. L'adresse est celle de la fiche (rue et
 * numéro, code postal). was : pour une salle connue, le code VL-… que cette fiche donnerait sans la liste des salles
 * connues (c'est sous ce code qu'elle a pu être publiée avant d'être reconnue).
 */
export function venueOf(location, known = null) {
  const raw = String(location?.name ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return null;
  const city = String(location?.city ?? '').replace(/\s+/g, ' ').trim() || null;
  const street = String(location?.address ?? '').replace(/\s+/g, ' ').trim();
  const zip = String(location?.postalCode ?? '').trim();
  const address = street ? { address: { street, ...(/^\d{4}$/.test(zip) ? { zip } : {}) } } : {};
  // Le code vient du nom tel que la fédération l'écrit : il ne change pas quand on nettoie le nom publié.
  let h = 2166136261;
  const key = `${raw}|${city ?? ''}`.toLowerCase();
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const own = `VL-${(h >>> 0).toString(36).toUpperCase()}`;
  const same = findKnown(known, raw, city, street, zip);
  if (same) return { ...same, ...address, ...(same.code !== own ? { was: own } : {}) };
  return { code: own, venue: { name: hallName(raw), city }, ...address };
}

/** Fiche qui nomme une salle déjà connue : on note le code qu'elle aurait donné (lu par mergeKnownHalls, jamais publié). */
function noteKnown(prov, v) {
  if (!v?.was) return;
  // Note de travail, cachée : elle ne peut pas partir dans les données publiées, même sans mergeKnownHalls.
  if (!prov.vaSeen) Object.defineProperty(prov, 'vaSeen', { value: {}, enumerable: false, configurable: true, writable: true });
  prov.vaSeen[v.was] = { code: v.code, venue: v.venue };
}

/** Salle gardée d'un passage à l'autre : tout sauf sa position (remise à chaque passage, src/geo.mjs). */
const hallEntry = (v) => {
  const { geo, ...keep } = v ?? {};
  return keep;
};
/**
 * Adresse lue sur une fiche de match : gardée avec la salle (street : rue et numéro, zip : code postal).
 * Fiche sans adresse : ad = jour de la demande, pour ne pas la redemander à chaque passage.
 */
function keepAddress(hall, address, day) {
  if (!hall) return;
  if (address?.street) {
    hall.street = address.street;
    if (address.zip) hall.zip = address.zip;
    else delete hall.zip;
    delete hall.ad;
  } else if (!hall.street && day) hall.ad = day;
}

/**
 * Salles lues sur les fiches (codes VL-…) qui sont en fait une salle déjà connue (lffs.eu, liste tenue à la main) :
 * leurs matchs passent au code connu et l'adresse lue suit, pour ne pas avoir deux fois la même salle.
 * Même chose pour une salle qu'une fiche lue à ce passage vient de nommer (prov.vaSeen, voir noteKnown) : le code
 * sous lequel elle était publiée jusque-là disparaît.
 * prov.va garde « ancien code → code gardé » : ce changement de code n'est pas un changement de salle (src/notify.mjs).
 * Renvoie le nombre de salles réunies à ce passage.
 */
export function mergeKnownHalls(prov, known, prev = null) {
  const fresh = {};
  const merge = (code, same) => {
    fresh[code] = same.code;
    const v = prov.venues?.[code];
    if (!v) return;
    const keep = (prov.venues[same.code] ??= { ...same.venue });
    if (v.street && !keep.street) keepAddress(keep, v);
    delete prov.venues[code];
  };
  for (const [code, same] of Object.entries(prov?.vaSeen ?? {})) {
    if (code !== same.code && (prov.venues?.[code] || prev?.venues?.[code])) merge(code, same);
  }
  if (prov) delete prov.vaSeen;
  for (const [code, v] of Object.entries(prov?.venues ?? {})) {
    if (!code.startsWith('VL-') || !prov.venues[code]) continue;
    v.name = hallName(v.name);
    const same = findKnown(known, v.name, v.city, v.street, v.zip);
    if (same && same.code !== code) merge(code, same);
  }
  repoint(prov, fresh);
  aliasTrace(prov, prev?.va, fresh);
  return Object.keys(fresh).length;
}

/** Matchs des salles réunies : ils passent au code gardé (en suivant une chaîne A → B → C jusqu'au bout). */
function repoint(prov, fresh) {
  if (!Object.keys(fresh).length) return;
  const end = (code) => {
    let c = code;
    for (let i = 0; i < 8 && fresh[c] !== undefined && fresh[c] !== c; i++) c = fresh[c];
    return c;
  };
  for (const s of prov.series ?? []) for (const g of s.games ?? []) if (g.venue && fresh[g.venue]) g.venue = end(g.venue);
}

/**
 * Trace des codes de salle réunis (prov.va) : ancien code → code gardé aujourd'hui. Une chaîne (A → B, puis B → C)
 * est raccourcie (A → C et B → C) ; un code redevenu une salle à part entière sort de la trace.
 */
function aliasTrace(prov, before, fresh) {
  const all = { ...(before ?? {}), ...fresh };
  // Un code qui est aujourd'hui une salle de la province n'est plus un ancien code : il ne mène nulle part.
  for (const k of Object.keys(all)) if (prov.venues?.[k]) delete all[k];
  const end = (code) => {
    let c = code;
    for (let i = 0; i < 8 && all[c] !== undefined && all[c] !== c; i++) c = all[c];
    return c;
  };
  const va = {};
  for (const k of Object.keys(all)) {
    const to = end(k);
    if (to !== k) va[k] = to;
  }
  if (Object.keys(va).length) prov.va = va;
  else delete prov.va;
}

/**
 * Deux salles à la même adresse (code postal, numéro, rue) sous deux codes, dont au moins un lu sur une fiche
 * (VL-…) : une seule salle, la même dans toutes les provinces données (Nationale et Flandre ensemble).
 * Salle gardée : la salle déjà connue (code de lffs.eu ou de la liste tenue à la main) s'il y en a exactement une
 * à cette adresse ; sinon celle qui a déjà servi de salle gardée, puis celle qui reçoit le plus de matchs, puis le
 * plus petit code. Deux salles connues à la même adresse ne sont jamais réunies : dans le doute, on ne touche à rien.
 * Renvoie le nombre de codes réunis.
 */
export function mergeSameAddress(provs) {
  const list = (provs ?? []).filter(Boolean);
  const key = new Map(); // code → clé de son adresse (la première province qui la connaît)
  const games = new Map(); // code → nombre de matchs, toutes provinces
  for (const p of list) {
    for (const s of p.series ?? []) for (const g of s.games ?? []) if (g.venue) games.set(g.venue, (games.get(g.venue) ?? 0) + 1);
    for (const [code, v] of Object.entries(p.venues ?? {})) {
      const k = addressKey(v?.street, v?.zip);
      if (k && !key.has(code)) key.set(code, k);
    }
  }
  const groups = new Map();
  for (const [code, k] of key) groups.set(k, [...(groups.get(k) ?? []), code]);
  const kept = new Set(list.flatMap((p) => Object.values(p.va ?? {})));
  const to = {};
  for (const codes of groups.values()) {
    if (codes.length < 2) continue;
    const known = codes.filter((c) => !c.startsWith('VL-'));
    if (known.length > 1) continue;
    const rank = (c) => (kept.has(c) ? 0 : 1);
    const keep = known[0] ?? [...codes].sort((a, b) => rank(a) - rank(b) || (games.get(b) ?? 0) - (games.get(a) ?? 0) || (a < b ? -1 : 1))[0];
    for (const c of codes) if (c !== keep) to[c] = keep;
  }
  const merged = new Set();
  for (const p of list) {
    const fresh = {};
    for (const [code, keep] of Object.entries(to)) {
      if (!p.venues?.[code]) continue;
      p.venues[keep] ??= hallEntry(list.map((x) => x.venues?.[keep]).find(Boolean));
      delete p.venues[code];
      fresh[code] = keep;
      merged.add(code);
    }
    if (!Object.keys(fresh).length) continue;
    repoint(p, fresh);
    aliasTrace(p, p.va, fresh);
  }
  return merged.size;
}

/** Fiches de match lues au plus par passage (une requête par seconde) : 60 en temps normal, 120 en rattrapage
 * (rattrapage étalé : un passage toutes les 30 min, voir src/gate.mjs). */
export const MAX_DETAILS = 60;
export const MAX_DETAILS_CATCHUP = 120;
/** Fiches déjà lues, relues seulement pour les cartons / la composition : limite à part (lecture courte, 1 s chacune). */
export const MAX_REFILLS = 250;
/** Fiches relues une seule fois pour la marque « gardien » : peu par passage, 3 s entre deux (rattrapage lent). */
export const MAX_KEEPER_READS = 40;
export const KEEPER_PAUSE_MS = 3000;
/** Fiches relues une seule fois pour distinguer deux frères de la même équipe (src/noms.mjs) : même lenteur. */
export const MAX_NAME_READS = 60;
/** Rattrapage de la Flandre (beaucoup de matchs de jeunes) : plus de fiches par passage, toujours 1 par seconde. */
export const MAX_DETAILS_CATCHUP_VL = 150;
/** Feuille qui ne colle pas au score : relue une fois par jour pendant ce nombre de jours (la RBFA corrige souvent après coup). */
export const RECHECK_DAYS = 14;
/** Ensuite, une fois par semaine : la RBFA complète parfois une feuille des semaines plus tard (pas les U15 / U17, sans noms). */
export const RECHECK_LATE_DAYS = 7;
const isYouth = (code) => /^(2?U)?1[57]/.test(String(code ?? ''));

/** Faut-il relire aujourd'hui une feuille qui ne colle pas au score ? `last` : jour de la dernière relecture. */
export function recheckDue(date, last, today, code) {
  if (!date || !today || last === today) return false;
  if (dayDiff(date, today) <= RECHECK_DAYS) return true;
  return !isYouth(code) && (!last || dayDiff(last, today) >= RECHECK_LATE_DAYS);
}
/** Au plus ce nombre de relectures par passage (après les fiches nouvelles). */
export const MAX_RECHECKS = 30;
/** Salles des matchs à venir, lues sur la fiche officielle du match : au plus ce nombre de fiches par passage. */
export const MAX_VENUE_LOOKUPS = 40;
/** Premier remplissage (plus de MAX_VENUE_LOOKUPS fiches jamais lues à lire, une par équipe sans salle) :
 * plus de fiches par passage, toujours une requête par seconde. */
export const MAX_VENUE_CATCHUP = 150;
/** Une salle déjà lue est relue quand le match approche (dans les VENUE_SOON jours), si la lecture date de plus de VENUE_STALE jours. */
export const VENUE_SOON = 10;
export const VENUE_STALE = 7;
/** Salle seulement supposée (salle habituelle de l'équipe) : vérifiée sur la fiche dans les VENUE_GUESS jours avant le match. */
export const VENUE_GUESS = 21;

/** Salle habituelle d'une équipe : d'après ses USUAL_LAST derniers matchs à domicile dont la salle a été lue sur la fiche. */
export const USUAL_LAST = 3;
/** Équipe qui reçoit, pour sa salle habituelle : série + nom (en Flandre le nom seul : une même équipe y a un id par phase). */
const homeKey = (prov, s, g) => {
  const name = String(prov?.teams?.[g.home]?.name ?? g.home).toLowerCase();
  return prov?.id === 'vl' ? name : `${s.id}|${name}`;
};

/**
 * Salle habituelle de chaque équipe qui reçoit : Map(équipe → code de la salle).
 * Sources : ses matchs à domicile dont la salle a été lue sur la fiche officielle (g.vs), jamais une salle seulement
 * supposée (g.vh). Parmi les USUAL_LAST plus récents, la salle la plus fréquente ; à égalité, celle du match le plus
 * ancien : un seul match déplacé ne change pas la salle habituelle.
 */
export function usualHalls(prov) {
  const read = new Map();
  for (const s of prov?.series ?? []) {
    for (const g of s.games ?? []) {
      if (!g.venue || !g.vs || g.vh || !prov.venues?.[g.venue]) continue;
      const k = homeKey(prov, s, g);
      if (!read.has(k)) read.set(k, []);
      read.get(k).push([`${g.date ?? ''} ${g.time ?? ''}`, g.venue]);
    }
  }
  const out = new Map();
  for (const [k, list] of read) {
    const last = list.sort((a, b) => b[0].localeCompare(a[0])).slice(0, USUAL_LAST);
    const count = new Map();
    for (const [, v] of last) count.set(v, (count.get(v) ?? 0) + 1);
    let best = null;
    for (const [, v] of last.reverse()) if (best === null || count.get(v) > count.get(best)) best = v;
    out.set(k, best);
  }
  return out;
}

/**
 * Chaque équipe a sa salle habituelle (usualHalls) : ses matchs à domicile sans salle la reçoivent, avec g.vh = 1
 * (salle supposée : vérifiée sur la fiche du match dans les VENUE_GUESS jours avant). Rien n'est gardé d'un passage
 * à l'autre : c'est recalculé à chaque passage. Un match dont la fiche a été lue (g.vs) ou qui a déjà une salle
 * n'est jamais touché. Renvoie le nombre de matchs complétés.
 */
export function spreadUsualHalls(nat) {
  const usual = usualHalls(nat);
  let n = 0;
  for (const s of nat.series ?? []) {
    for (const g of s.games ?? []) {
      if (g.venue || g.vs) continue;
      const code = usual.get(homeKey(nat, s, g));
      if (!code) continue;
      g.venue = code;
      g.vh = 1;
      n++;
    }
  }
  return n;
}

/**
 * Salles dont on ne connaît pas encore la rue : Map(code de la salle → match à venir dont la fiche la donnera).
 * Un seul match par salle : de préférence un match dont la salle est sûre (fiche déjà lue, liste tenue à la main),
 * sinon un match qui devrait s'y jouer (salle habituelle de l'équipe au passage précédent) ; le plus proche d'abord.
 * Une salle dont la fiche a déjà été demandée sans y trouver d'adresse (ad) n'est pas redemandée.
 */
export function addressLookups(nat, today, prevNat = null) {
  const before = new Map();
  for (const s of prevNat?.series ?? []) for (const g of s.games ?? []) if (g.venue) before.set(g.id, g.venue);
  const out = new Map();
  for (const s of nat?.series ?? []) {
    for (const g of s.games ?? []) {
      if (g.status !== 'prevu' || !g.rid || !g.date || !today || g.date < today) continue;
      const code = g.venue ?? before.get(g.id);
      const hall = code ? nat.venues?.[code] : null;
      if (!hall || hall.street || hall.ad) continue;
      const w = out.get(code);
      const sure = (x) => (x.venue === code ? 0 : 1);
      if (!w || sure(g) < sure(w) || (sure(g) === sure(w) && byDate(g, w) < 0)) out.set(code, g);
    }
  }
  return out;
}

/**
 * Matchs à venir dont il faut lire la salle sur la fiche officielle.
 *  - Équipe sans salle habituelle : une seule fiche, celle de son match à domicile le plus proche ; ses autres
 *    matchs recevront la même salle (spreadUsualHalls, spreadHomeVenues).
 *  - Match des VENUE_GUESS prochains jours : sa propre fiche (la salle habituelle n'est qu'une supposition).
 *  - Fiche déjà lue (g.vs = jour de la lecture, publié comme g.gk) : relue quand le match approche.
 *  - Salle dont on ne connaît pas encore la rue : une seule fiche, celle du match le plus proche qui s'y joue
 *    (liste tenue à la main comprise : on n'y prend que l'adresse).
 * Une salle sans g.vs qui ne vient pas d'une fiche (liste tenue à la main, codes NAT-… ou lffs.eu) n'est jamais touchée.
 * Ordre : les matchs proches et les relectures, puis les seniors D1 et D2, puis les dames et la coupe, puis les
 * jeunes ; dans chaque groupe, les plus proches d'abord. prevNat : province déjà publiée (équipes qui ont déjà une salle).
 */
export function venueLookupsDue(nat, today, prevNat = null) {
  const known = new Set(usualHalls(nat).keys());
  for (const s of prevNat?.series ?? []) for (const g of s.games ?? []) if (g.venue) known.add(homeKey(prevNat, s, g));
  const due = [];
  const rank = new Map();
  const add = (g, r) => {
    due.push(g);
    rank.set(g, r);
  };
  const near = new Set();
  const first = new Map();
  for (const s of nat.series ?? []) {
    const later = isLineupSerie(s) ? 1 : isCardSerie(s) ? 2 : 3;
    for (const g of s.games ?? []) {
      if (g.status !== 'prevu' || !g.rid || !g.date || !today || g.date < today) continue;
      const days = dayDiff(g.date, today);
      if (g.vs) {
        // Fiche déjà lue : relue quand le match approche (tous les 2 jours si elle ne donnait pas de salle).
        if (days <= VENUE_SOON && dayDiff(g.vs, today) >= (g.venue ? VENUE_STALE : 2)) add(g, 0);
        continue;
      }
      if (g.venue && !String(g.venue).startsWith('VL-')) continue;
      const k = homeKey(nat, s, g);
      if (days <= VENUE_GUESS) {
        add(g, 0);
        near.add(k);
      } else if (!g.venue && !known.has(k)) {
        const f = first.get(k);
        if (!f || byDate(g, f[0]) < 0) first.set(k, [g, later]);
      }
    }
  }
  // Équipe sans salle : son match le plus proche, sauf si un de ses matchs proches est déjà à lire.
  for (const [k, [g, r]] of first) if (!near.has(k)) add(g, r);
  // Salle sans adresse : un match qui s'y joue, s'il n'est pas déjà à lire.
  for (const g of addressLookups(nat, today, prevNat).values()) if (!rank.has(g)) add(g, 0);
  return due.sort((a, b) => rank.get(a) - rank.get(b) || byDate(a, b));
}
/** Au-delà de ce nombre de matchs joués sans buts, on est en rattrapage (voir aussi src/gate.mjs). */
export const CATCHUP_THRESHOLD = 20;

/** Séries dont on garde les cartons : seniors seulement (codes des fichiers RBFA). */
export const CARD_SERIES = new Set(['1', '2A', '2B', 'D1A', 'CUP']);
/** Même chose, d'après le nom de la série publiée (pour les données déjà publiées, sans code). */
const isCardSerie = (s) => /^(division (1|2a|2b|1 dames)|coupe de belgique)$/i.test(String(s?.name ?? '').trim());

/** Compositions lues avant le match : D1, D2A et D2B seniors seulement (codes des fichiers RBFA). */
export const LINEUP_SERIES = new Set(['1', '2A', '2B']);
/** Même chose, d'après le nom de la série publiée (sans code). */
export const isLineupSerie = (s) => /^division (1|2a|2b)$/i.test(String(s?.name ?? '').trim());
/** On regarde la feuille à partir de ce nombre de minutes avant le coup d'envoi. */
export const LINEUP_BEFORE = 75;
/** Fiches lues au plus par passage pour les compositions d'avant-match (une soirée de D1 + D2 : 18 matchs au plus). */
export const MAX_LINEUPS = 30;
/** Composition connue pour les deux équipes. */
export const bothLineups = (g) => [0, 1].every((side) => (g?.lineup ?? []).some((e) => e[0] === side));

/** Matchs nationaux joués (hors forfait) dont on n'a pas encore la fiche (buts, et cartons pour les seniors). */
export function missingGoals(nat, { goalsOnly = false } = {}) {
  let n = 0;
  for (const s of nat?.series ?? []) {
    const cards = !goalsOnly && isCardSerie(s);
    for (const g of s.games ?? []) {
      if (g.hs == null || g.status === 'forfait') continue;
      if (!Array.isArray(g.goals) || (cards && g.rid && !Array.isArray(g.cards))) n++;
    }
  }
  return n;
}
const SCORERS_SHOWN = 50;
const UA = 'futsal-scores (application Futsal BE ; scores et buteurs des divisions nationales)';

/** Matricule d'une équipe : il apparaît dans l'adresse de son logo (…/logos/clubs/27605.jpg). */
export function matricule(team) {
  const m = /\/clubs\/([A-Z]?\d+)\.\w+$/i.exec(team?.logo ?? '');
  return m ? m[1].replace(/^[A-Z]/i, '') : null;
}

export { shortName };

/** Nom affiché sans connaître l'équipe : « J. Nom ». */
const plainName = (side, first, last) => shortName(first, last);

/** Buts d'une fiche de match : [[minute, côté 0 domicile | 1 extérieur, buteur, 1 si contre son camp]], par minute. */
export function goalsOf(detail, named = plainName) {
  const out = [];
  for (const e of detail?.events ?? []) {
    for (const [side, list] of [[0, e.home], [1, e.away]]) {
      for (const x of list ?? []) {
        const k = String(x.kind ?? '').toLowerCase();
        const own = k.includes('own');
        if (!own && !k.includes('goal') && k !== 'penalty') continue;
        const name = named(side, x.firstName, x.lastName);
        if (!name) continue;
        out.push(own ? [e.minute ?? null, side, name, 1] : [e.minute ?? null, side, name]);
      }
    }
  }
  return out.sort((a, b) => (a[0] ?? 99) - (b[0] ?? 99));
}

const CARD_KIND = { yellow: 'Y', yellowred: 'YR', red: 'R' };

/**
 * Cartons des JOUEURS d'une fiche : [[minute, côté, joueur, 'Y' jaune | 'YR' deuxième jaune | 'R' rouge]], par minute.
 * Un carton dont le nom n'est pas dans la composition de l'équipe (entraîneur, délégué) est ignoré.
 */
export function cardsOf(detail, named = plainName) {
  const players = [new Set(), new Set()];
  const key = (p) => `${String(p?.firstName ?? '').trim().toLowerCase()}|${String(p?.lastName ?? '').replace(/\s+/g, ' ').trim().toLowerCase()}`;
  for (const row of [...(detail?.lineup ?? []), ...(detail?.substitutes ?? [])]) {
    if (row?.home?.lastName) players[0].add(key(row.home));
    if (row?.away?.lastName) players[1].add(key(row.away));
  }
  const out = [];
  for (const e of detail?.events ?? []) {
    for (const [side, list] of [[0, e.home], [1, e.away]]) {
      for (const x of list ?? []) {
        const kind = CARD_KIND[String(x.kind ?? '').toLowerCase()];
        if (!kind || !players[side].has(key(x))) continue;
        const name = named(side, x.firstName, x.lastName);
        if (name) out.push([e.minute ?? null, side, name, kind]);
      }
    }
  }
  return out.sort((a, b) => (a[0] ?? 99) - (b[0] ?? 99));
}

/** Marque « (GK) » de la feuille officielle (champ « badges » ; « (C) » = capitaine, ignoré). */
const isKeeper = (p) => /\bGK\b/i.test(String(p?.badges ?? ''));

/**
 * Composition d'un match (joueurs alignés, pas le staff) :
 * [[côté 0 domicile | 1 extérieur, nom court, numéro, gardien 1 | 0]].
 * Sert aux fiches joueurs (matchs joués). Séries seniors seulement (comme les cartons).
 * Le 4e élément n'existe que depuis décembre 2026 : une entrée à 3 éléments vient d'une lecture plus ancienne
 * (gardien inconnu) ; null = feuille relue sans retrouver ce joueur (gardien inconnu, on ne relit plus).
 */
export function lineupOf(detail, named = plainName) {
  const out = [];
  const seen = new Set();
  for (const row of [...(detail?.lineup ?? []), ...(detail?.substitutes ?? [])]) {
    for (const [side, p] of [[0, row?.home], [1, row?.away]]) {
      if (!p?.lastName) continue;
      const name = named(side, p.firstName, p.lastName);
      if (!name || seen.has(`${side}|${name}`)) continue;
      seen.add(`${side}|${name}`);
      const n = Number.parseInt(p.shirtNumber, 10);
      out.push([side, name, Number.isFinite(n) ? n : null, isKeeper(p) ? 1 : 0]);
    }
  }
  return out;
}

/** Séries sans aucun nom de joueur (U17, U15) : rien à distinguer. */
const noNames = (code) => /1[57][A-Z]?$/.test(String(code));

/** Mêmes buts (ou cartons), aux noms près : même nombre, mêmes minutes, mêmes équipes, mêmes sortes. */
const sameEvents = (a, b) => {
  const k = (l) => (l ?? []).map((e) => [e[0], e[1], e[3] ?? ''].join('|')).sort().join(' ');
  return k(a) === k(b);
};

/** Buts, cartons et composition d'une fiche ; `named` les réécrit avec les noms choisis pour chaque équipe. */
export function sheetOf(detail) {
  const named = (f) => ({ goals: goalsOf(detail, f), cards: cardsOf(detail, f), lineup: lineupOf(detail, f) });
  return { ...named(), named, namesakes: namesakes(detail) };
}

/** Composition publiée avant qu'on lise la marque « gardien » : à relire une seule fois. */
export const keeperUnread = (g) => Array.isArray(g?.lineup) && g.lineup.some((e) => e.length < 4);

/**
 * Reporte la marque « gardien » d'une feuille relue sur la composition déjà publiée, sans rien retirer ni ajouter :
 * mêmes joueurs, mêmes numéros. Joueur absent de la feuille relue (ou feuille vide) : null (inconnu).
 */
export function withKeepers(lineup, fresh) {
  const gk = new Map((fresh ?? []).map((e) => [`${e[0]}|${e[1]}`, e[3] === 1 ? 1 : e[3] === 0 ? 0 : null]));
  return lineup.map((e) => (e.length >= 4 ? e : [e[0], e[1], e[2] ?? null, gk.get(`${e[0]}|${e[1]}`) ?? null]));
}

/**
 * Salles de la Flandre : celle lue sur la fiche du match, sinon celle du passage précédent, sinon la salle
 * où l'équipe qui reçoit a joué son dernier match à domicile connu. Renvoie le nombre de matchs complétés.
 */
export function spreadHomeVenues(vl, prevVl) {
  const prev = new Map();
  for (const s of prevVl?.series ?? []) for (const g of s.games ?? []) if (g.venue) prev.set(g.id, g.venue);
  // Équipe (par son nom : une même équipe a un id par phase) → [date, salle] du dernier match à domicile connu.
  const home = new Map();
  const nameOf = (id) => String(vl.teams?.[id]?.name ?? id).toLowerCase();
  for (const s of vl.series) {
    for (const g of s.games) {
      if (!g.venue && prev.has(g.id)) g.venue = prev.get(g.id);
      // Sources : un match joué, ou un match à venir dont la salle a été lue sur sa fiche officielle (g.vs).
      if (g.venue && vl.venues[g.venue] && (g.hs != null || g.vs)) {
        const k = home.get(nameOf(g.home));
        if (!k || g.date > k[0]) home.set(nameOf(g.home), [g.date, g.venue]);
      }
    }
  }
  let n = 0;
  for (const s of vl.series) {
    for (const g of s.games) {
      if (g.venue && !vl.venues[g.venue]) g.venue = null;
      if (!g.venue && home.has(nameOf(g.home))) {
        g.venue = home.get(nameOf(g.home))[1];
        n++;
      }
    }
  }
  // Salles qui ne servent plus : retirées.
  const used = new Set(vl.series.flatMap((s) => s.games.map((g) => g.venue)).filter(Boolean));
  for (const c of Object.keys(vl.venues)) if (!used.has(c)) delete vl.venues[c];
  return n;
}

const finishedScore = (m) => {
  const o = m?.outcome;
  if (m?.state !== 'finished' || o?.status !== 'finished') return null;
  // Une mention (forfait, arrêté…) : on laisse les fichiers de la RBFA trancher.
  if (o.subscript) return null;
  if (!Number.isInteger(o.homeTeamGoals) || !Number.isInteger(o.awayTeamGoals)) return null;
  return [o.homeTeamGoals, o.awayTeamGoals];
};

/** États du site où un score affiché n'est pas un résultat (reporté, annulé, arrêté, forfait). */
const NO_RESULT = /postpon|cancel|stop|abandon|interrupt|suspend|forfeit/i;
/** État normal d'un match pas encore joué… mais aussi d'un match joué dont la feuille n'est pas clôturée. */
const NOT_STARTED = /^(planned|scheduled|not_?started)$/i;
/** Au-delà, une fiche sans score n'est plus relue pour trouver un score provisoire (minutes). */
const PENDING_MAX = 36 * 60;
/** Fiches lues au plus par passage pour trouver un score provisoire. */
export const MAX_PENDING = 25;

/** Match joué depuis au moins 1 h (pas un score de mi-temps) et toujours sans résultat chez nous. */
const pendingSince = (g, now) => {
  if (!now || g?.hs != null || (g?.status !== 'prevu' && g?.status !== 'a-confirmer')) return null;
  const since = minutesSinceKickoff(g, new Date(now));
  return since != null && since >= 60 ? since : null;
};

/**
 * Score affiché par le site alors que le match n'est pas encore marqué « terminé » (feuille pas clôturée) :
 * repris seulement au moins 1 h après le coup d'envoi, sans mention (forfait, arrêté…) et si le site montre
 * le score. Le site laisse le match « planned » jusqu'à la clôture : 0-0 y veut dire « pas de score ». Sinon null.
 */
export const shownScore = (m, g, now) => {
  const o = m?.outcome;
  if (!o || o.subscript || m.showScore === false) return null;
  if (NO_RESULT.test(m.state ?? '') || NO_RESULT.test(o.status ?? '')) return null;
  const { homeTeamGoals: h, awayTeamGoals: a } = o;
  if (!Number.isInteger(h) || !Number.isInteger(a) || h < 0 || a < 0) return null;
  if (h + a === 0 && (NOT_STARTED.test(m.state ?? '') || NOT_STARTED.test(o.status ?? ''))) return null;
  return pendingSince(g, now) == null ? null : [h, a];
};

/**
 * Score provisoire d'après la fiche du match (la fiche est remplie avant le calendrier) : son score, sinon le
 * compte des buts encodés. Null si la fiche a une mention, est arrêtée / reportée, ou n'a encore aucun but.
 */
export const sheetScore = (d, g, now) => {
  const shown = shownScore(d, g, now);
  if (shown) return shown;
  if (!d || d.showScore === false || d.outcome?.subscript || pendingSince(g, now) == null) return null;
  if (NO_RESULT.test(d.state ?? '') || NO_RESULT.test(d.outcome?.status ?? '')) return null;
  const n = [0, 0];
  for (const [, side, , own] of d.goals ?? []) n[own ? 1 - side : side]++;
  return n[0] + n[1] > 0 ? n : null;
};

const dayDiff = (a, b) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000;

/**
 * Complète nat (sortie de buildNational, avec nat.keys) :
 *   live[code]  liste des matchs du site pour la série (null si la lecture a échoué)
 *   prevNat     province nat publiée précédemment (scores et buts déjà reçus)
 *   fetchGoals  async (bflMatchId) → buts (goalsOf) ; appelée au plus MAX_DETAILS fois
 * Renvoie un petit bilan pour le journal.
 */
/**
 * Classement complété avec les matchs dont le score vient du site en direct : le classement des fichiers RBFA
 * n'est refait qu'une fois par nuit (parfois plus tard), alors que la RBFA affiche déjà les points.
 * Une équipe n'est complétée que si son classement compte moins de matchs que ceux qu'on a avec un score
 * (jamais deux fois le même match). Puis tri : points, victoires, différence de buts, buts marqués.
 * Renvoie le nombre de matchs ajoutés.
 */
export function addToRanking(s, games) {
  const rows = new Map((s.ranking ?? []).map((r) => [r.teamId, r]));
  if (!rows.size || !games.length) return 0;
  const scored = new Map();
  for (const g of s.games ?? []) {
    if (g.hs == null || g.as == null || (g.status !== 'joue' && g.status !== 'forfait')) continue;
    for (const t of [g.home, g.away]) scored.set(t, (scored.get(t) ?? 0) + 1);
  }
  const need = new Map([...rows].map(([id, r]) => [id, (scored.get(id) ?? 0) - (r.played ?? 0)]));
  let added = 0;
  const live = games.filter((g) => g.status === 'joue' && g.hs != null && g.as != null).sort(byDate);
  for (const g of live) {
    const h = rows.get(g.home);
    const a = rows.get(g.away);
    if (!h || !a || !(need.get(g.home) > 0) || !(need.get(g.away) > 0)) continue;
    for (const [r, f, c, id] of [[h, g.hs, g.as, g.home], [a, g.as, g.hs, g.away]]) {
      r.played = (r.played ?? 0) + 1;
      r.goalsFor = (r.goalsFor ?? 0) + f;
      r.goalsAgainst = (r.goalsAgainst ?? 0) + c;
      if (f > c) { r.wins = (r.wins ?? 0) + 1; r.points = (r.points ?? 0) + 3; }
      else if (f === c) { r.draws = (r.draws ?? 0) + 1; r.points = (r.points ?? 0) + 1; }
      else r.losses = (r.losses ?? 0) + 1;
      need.set(id, need.get(id) - 1);
    }
    added++;
  }
  if (!added) return 0;
  const diff = (r) => (r.goalsFor ?? 0) - (r.goalsAgainst ?? 0);
  s.ranking.sort((x, y) => (y.points ?? 0) - (x.points ?? 0) || (y.wins ?? 0) - (x.wins ?? 0) || diff(y) - diff(x) || (y.goalsFor ?? 0) - (x.goalsFor ?? 0) || (x.position ?? 99) - (y.position ?? 99));
  s.ranking.forEach((r, i) => { r.position = i + 1; });
  return added;
}

/**
 * Classement lu sur le site RBFA (à jour dès que le score est encodé) à la place de celui des fichiers.
 * Équipes reconnues par le matricule du club (logo) ; deux équipes du même club : par le nom.
 * Si une seule équipe n'est pas reconnue, on garde le classement des fichiers (complété par addToRanking).
 * Renvoie true si le classement a été remplacé.
 */
export function useLiveRanking(s, teams, mats, names) {
  const list = (Array.isArray(teams) ? teams : []).filter((t) => t && t.position != null);
  if (!list.length) return false;
  const ids = new Set((s.ranking ?? []).map((r) => r.teamId));
  for (const g of s.games ?? []) { ids.add(g.home); ids.add(g.away); }
  const byMat = new Map();
  for (const id of ids) {
    const m = mats?.get(id);
    if (!m) continue;
    if (!byMat.has(m)) byMat.set(m, []);
    byMat.get(m).push(id);
  }
  const norm = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const used = new Set();
  const rows = [];
  for (const t of list) {
    const c = (byMat.get(matricule(t)) ?? []).filter((id) => !used.has(id));
    const id = c.length === 1 ? c[0] : c.find((x) => norm(names?.(x)) === norm(t.name));
    if (id == null) return false;
    used.add(id);
    const n = (v) => (v == null || v === '' ? null : Number(v));
    rows.push({
      position: n(t.position), teamId: id, played: n(t.matchesPlayed), wins: n(t.matchesWon), draws: n(t.matchesDrawn),
      losses: n(t.matchesLost), forfeits: null, goalsFor: n(t.goalsFor), goalsAgainst: n(t.goalsAgainst), points: n(t.points), form: [],
    });
  }
  rows.sort((a, b) => (a.position ?? 99) - (b.position ?? 99));
  s.ranking = rows;
  return true;
}

/**
 * Site RBFA sans réponse : on garde le classement déjà publié (mêmes équipes). Le classement des fichiers
 * ne sert qu'en tout dernier recours, quand aucun classement n'a encore été publié. Renvoie true si gardé.
 */
export function keepPreviousRanking(s, prev) {
  if (!prev?.ranking?.length) return false;
  const ids = new Set((s.ranking ?? []).map((r) => r.teamId));
  for (const g of s.games ?? []) { ids.add(g.home); ids.add(g.away); }
  if (!prev.ranking.every((r) => ids.has(r.teamId))) return false;
  s.ranking = prev.ranking.map((r) => ({ ...r }));
  s.rankingUpdatedAt = prev.rankingUpdatedAt ?? s.rankingUpdatedAt;
  return true;
}

const byDate = (a, b) => `${a.date} ${a.time ?? ''}`.localeCompare(`${b.date} ${b.time ?? ''}`);

export async function applyLive(nat, live, prevNat, { fetchGoals, now, season, maxDetails = MAX_DETAILS, venues = false, venueLookups = 0, venueCatchup = 0, knownVenues = null, keeperReads = MAX_KEEPER_READS, keeperPause = KEEPER_PAUSE_MS, nameReads = MAX_NAME_READS } = {}) {
  const prevGames = new Map();
  for (const s of prevNat?.series ?? []) for (const g of s.games ?? []) prevGames.set(g.id, g);
  const report = { scores: 0, kept: 0, unmatched: 0, pendingRead: 0, lineupsAsked: 0, goalsRead: 0, goalsKept: 0, cardsRead: 0, scorers: [], cards: [] };
  const queue = [];
  const rechecks = [];
  const refills = [];
  const keepers = [];
  const names = [];
  // Deux frères dans la même équipe : chaque fiche lue complète le registre, puis ses noms sont écrits avec lui.
  // Seulement quand aucun match n'attend son score (calm) : tout est publié d'un coup à la fin, la relecture retarderait les scores.
  const reg = registry(prevNat?.twins);
  // Équipe à deux numéros (src/link.mjs) : toujours le numéro publié.
  const teamId = (g, side) => { const id = side === 1 ? g.away : g.home; return prevNat?.aliases?.[id] ?? id; };
  const readSheet = async (g, id, code) => {
    const res = await fetchGoals(id);
    if (!res?.named || noNames(code)) return res;
    for (const [side, last, firsts] of res.namesakes) learn(reg, teamId(g, side), last, firsts);
    return { ...res, ...res.named((side, first, last) => nameIn(reg, teamId(g, side), first, last)) };
  };
  const codeOf = Object.fromEntries([...(nat.keys ?? new Map()).values()].map((k) => [k.code, true]));

  for (const s of nat.series) {
    const games = s.games;
    const keyOf = (g) => nat.keys?.get(g.id);
    const code = seriesCode(nat, s);
    if (!code || !codeOf[code]) continue;
    const byKey = new Map();
    const byPair = new Map();
    for (const g of games) {
      const k = keyOf(g);
      if (!k?.mh || !k?.ma) continue;
      byKey.set(`${k.date}|${k.mh}|${k.ma}`, g);
      const pair = `${k.mh}|${k.ma}`;
      if (!byPair.has(pair)) byPair.set(pair, []);
      byPair.get(pair).push(g);
    }
    const rid = new Map(); // id du match chez nous → id sur le site
    const pending = []; // matchs joués sans score sur le calendrier du site : on regarde leur fiche
    const fromLive = []; // matchs dont le score vient du site (pas encore dans les fichiers ni dans leur classement)

    for (const m of live?.[code] ?? []) {
      const date = String(m.startTime ?? '').slice(0, 10);
      const mh = matricule(m.homeTeam);
      const ma = matricule(m.awayTeam);
      let g = byKey.get(`${date}|${mh}|${ma}`);
      // Match déplacé : même affiche, pas encore de score dans les fichiers, date proche.
      if (!g) {
        const c = (byPair.get(`${mh}|${ma}`) ?? []).filter((x) => x.hs == null && x.date && date && dayDiff(x.date, date) <= 21);
        if (c.length === 1) g = c[0];
      }
      if (!g) {
        report.unmatched++;
        continue;
      }
      rid.set(g.id, m.id);
      // Numéro du match sur le site, publié : les passages suivants lisent sa fiche sans relire tout le calendrier.
      g.rid = String(m.id);
      // Score fini, ou score affiché par le site mais pas encore marqué « terminé » (provisoire) :
      // repris dans les deux cas ; le provisoire est relu aux passages suivants et corrigé s'il change.
      const sc = finishedScore(m) ?? shownScore(m, g, now);
      if (sc && g.hs == null && g.status !== 'forfait') {
        g.hs = sc[0];
        g.as = sc[1];
        g.status = 'joue';
        g.forfeit = null;
        if (!finishedScore(m)) g.prov = 1;
        const p = prevGames.get(g.id);
        if (p?.hs != null && (p.hs !== g.hs || p.as !== g.as)) report.changed = (report.changed ?? 0) + 1;
        fromLive.push(g);
        report.scores++;
      }
      const since = pendingSince(g, now);
      if (since != null && since < PENDING_MAX && m.showScore !== false && !m.outcome?.subscript && !NO_RESULT.test(m.state ?? '')) pending.push({ g, m });
    }

    for (const { g, m } of pending) {
      if (report.pendingRead >= MAX_PENDING) break;
      report.pendingRead++;
      let d = null;
      try {
        d = await readSheet(g, m.id, code);
      } catch (e) {
        console.log(`fiche ${m.id} (match sans score) : ${e.message}`);
        continue;
      }
      const sc = Array.isArray(d) ? sheetScore({ goals: d }, g, now) : sheetScore(d, g, now);
      const show = (x) => `${x?.state ?? '?'}/${x?.outcome?.status ?? '?'} ${x?.outcome?.homeTeamGoals ?? '?'}-${x?.outcome?.awayTeamGoals ?? '?'}`;
      console.log(`match sans score ${code} ${g.date} ${g.time ?? ''} n° ${m.id} : calendrier ${show(m)}, fiche ${show(d)}, ${(Array.isArray(d) ? d : d?.goals ?? []).length} but(s) → ${sc ? `provisoire ${sc.join('-')}` : 'rien'}`);
      if (!sc) continue;
      [g.hs, g.as] = sc;
      g.status = 'joue';
      g.forfeit = null;
      g.prov = 1;
      const p = prevGames.get(g.id);
      if (p?.hs != null && (p.hs !== g.hs || p.as !== g.as)) report.changed = (report.changed ?? 0) + 1;
      fromLive.push(g);
      report.scores++;
    }

    for (const g of games) {
      const p = prevGames.get(g.id);
      if (!g.rid && p?.rid) g.rid = p.rid;
      // Salle déjà lue sur la fiche officielle : gardée, avec le jour de sa lecture.
      if (venues && p?.vs && !g.venue) {
        g.vs = p.vs;
        if (p.venue && !p.vh && prevNat?.venues?.[p.venue]) {
          g.venue = p.venue;
          nat.venues[p.venue] ??= hallEntry(prevNat.venues[p.venue]);
        }
      }
      // Score déjà reçu du site au passage précédent : on le garde même si le site ne répond pas cette fois
      // (sinon le score disparaîtrait puis reviendrait, avec une deuxième notification).
      if (g.hs == null && p?.hs != null && p?.as != null && g.status !== 'remis' && g.status !== 'forfait') {
        g.hs = p.hs;
        g.as = p.as;
        g.status = 'joue';
        if (p.prov) g.prov = 1;
        fromLive.push(g);
        report.kept++;
      }
      if (g.hs == null || g.status === 'forfait') continue;
      const wantCards = CARD_SERIES.has(code);
      if (Array.isArray(p?.goals) && p.hs === g.hs && p.as === g.as) {
        g.goals = p.goals;
        if (wantCards && Array.isArray(p.cards)) g.cards = p.cards;
        if (wantCards && Array.isArray(p.lineup)) g.lineup = p.lineup;
        if (p.gk) g.gk = p.gk;
        if (p.nm != null) g.nm = p.nm;
        if (g.goals.length && !noNames(code)) names.push({ g, id: rid.get(g.id) ?? g.rid, code, cards: wantCards });
        report.goalsKept++;
        // Gardien : feuille qui ne colle pas au score, relue une fois par jour pendant RECHECK_DAYS jours, puis une fois par semaine.
        const today = String(now ?? '').slice(0, 10);
        if (!sheetMatches(g.goals, g.hs, g.as) && recheckDue(g.date, g.gk, today, code) && (rid.has(g.id) || g.rid)) {
          // (la relecture reprend aussi les cartons)
          rechecks.push({ g, id: rid.get(g.id) ?? g.rid, code, cards: wantCards, recheck: true });
        } else if (wantCards && (!g.cards || !g.lineup) && (rid.has(g.id) || g.rid)) {
          // Fiche déjà lue avant qu'on garde les cartons / la composition : relue une fois pour eux.
          refills.push({ g, id: rid.get(g.id) ?? g.rid, code, cards: true, cardsOnly: true });
        } else if (wantCards && keeperUnread(g) && (rid.has(g.id) || g.rid)) {
          // Composition lue avant la marque « gardien » : relue une seule fois, pour cette marque seulement.
          keepers.push({ g, id: rid.get(g.id) ?? g.rid });
        }
      } else if (rid.has(g.id) || g.rid) {
        queue.push({ g, id: rid.get(g.id) ?? g.rid, code, cards: wantCards });
      }
    }
    // Avant le match (D1 et D2 seniors) : composition de la feuille, dès que la RBFA la montre. Relue à chaque
    // passage jusqu'au match (elle peut changer) ; une feuille vide n'efface jamais une composition connue.
    if (LINEUP_SERIES.has(code)) {
      for (const g of games) {
        if (g.status !== 'prevu' && !(g.status === 'joue' && !Array.isArray(g.goals))) continue;
        const p = prevGames.get(g.id);
        if (!g.lineup?.length && p?.lineup?.length && p.date === g.date) g.lineup = p.lineup;
        const since = now && g.status === 'prevu' ? minutesSinceKickoff(g, new Date(now)) : null;
        if (since == null || since < -LINEUP_BEFORE || since >= 60 || !g.rid || report.lineupsAsked >= MAX_LINEUPS) continue;
        report.lineupsAsked++;
        try {
          const d = await readSheet(g, g.rid, code);
          const lineup = Array.isArray(d) ? [] : (d?.lineup ?? []);
          if (lineup.length) g.lineup = lineup;
          console.log(`composition ${code} ${g.date} ${g.time} n° ${g.rid} (${since} min) : ${lineup.filter((e) => e[0] === 0).length} joueur(s) à domicile, ${lineup.filter((e) => e[0] === 1).length} à l'extérieur`);
        } catch (e) {
          console.log(`composition ${g.rid} : ${e.message}`);
        }
      }
    }
    report.rankingAdded = (report.rankingAdded ?? 0) + addToRanking(s, fromLive);
  }

  // Fiches de match : les plus récentes d'abord.
  queue.sort((a, b) => `${b.g.date} ${b.g.time ?? ''}`.localeCompare(`${a.g.date} ${a.g.time ?? ''}`));
  // Relectures du gardien : après les fiches nouvelles, dans la limite restante.
  const work = queue.slice(0, maxDetails);
  rechecks.sort((a, b) => String(b.g.date).localeCompare(String(a.g.date)));
  work.push(...rechecks.slice(0, Math.min(MAX_RECHECKS, Math.max(0, maxDetails - work.length))));
  // Rattrapage des compositions / cartons : à part, sans prendre la place des fiches nouvelles.
  refills.sort((a, b) => `${b.g.date} ${b.g.time ?? ''}`.localeCompare(`${a.g.date} ${a.g.time ?? ''}`));
  work.push(...refills.slice(0, MAX_REFILLS));
  report.rechecked = 0;
  report.fixed = 0;
  for (const { g, id, code, cards: wantCards, cardsOnly, recheck } of work) {
    try {
      // fetchGoals renvoie { goals, cards } (ou seulement la liste des buts : aucun carton).
      const res = await readSheet(g, id, code);
      const goals = Array.isArray(res) ? res : (res?.goals ?? []);
      const cards = Array.isArray(res) ? [] : (res?.cards ?? []);
      const lineup = Array.isArray(res) ? [] : (res?.lineup ?? []);
      // Salle du match (province vl seulement : les fichiers de Voetbal Vlaanderen ne la donnent pas).
      // Jamais à la place d'une salle de la liste tenue à la main (codes NAT-… ou lffs.eu, sans g.vs).
      const v = venues && !Array.isArray(res) && (!g.venue || g.vs || String(g.venue).startsWith('VL-')) ? venueOf(res?.location, knownVenues) : null;
      if (v) {
        noteKnown(nat, v);
        nat.venues[v.code] ??= { ...v.venue };
        g.venue = v.code;
        // Lue sur la fiche : gardée au passage suivant, et source de la salle habituelle de l'équipe.
        const day = String(now ?? '').slice(0, 10);
        if (day) g.vs = day;
        keepAddress(nat.venues[v.code], v.address, day);
      }
      if (recheck) {
        // Relecture : on prend la feuille actuelle de la RBFA (corrigée ou non), une fois par jour.
        g.gk = String(now).slice(0, 10);
        report.rechecked++;
        if (goals.length) {
          if (sheetMatches(goals, g.hs, g.as)) report.fixed++;
          g.goals = goals;
          if (wantCards) g.cards = cards;
          if (!noNames(code)) g.nm = reg.v;
        }
        if (wantCards && lineup.length) g.lineup = lineup;
        continue;
      }
      if (cardsOnly) {
        g.cards = cards;
        if (lineup.length) g.lineup = lineup;
        else g.lineup ??= [];
        report.cardsRead++;
        report.goalsRead++;
        continue;
      }
      // Feuille de match pas encore complète (moins de buts que le score) : on réessaiera plus tard.
      // Après 3 jours, on garde la fiche telle quelle (certaines ne seront jamais complètes).
      const old = g.date && now && dayDiff(g.date, String(now).slice(0, 10)) > 3;
      if (goals.length >= (g.hs ?? 0) + (g.as ?? 0) || old) {
        g.goals = goals;
        if (wantCards) g.cards = cards;
        if (wantCards) g.lineup = lineup;
        if (!noNames(code)) g.nm = reg.v;
      }
      report.goalsRead++;
    } catch (e) {
      report.error = e.message;
      break;
    }
  }
  // Deux frères dans la même équipe : chaque feuille publiée avant ce contrôle est relue une fois (g.nm = version du
  // registre à sa lecture), puis seulement si un de ses noms est devenu ambigu. Seniors d'abord, lentement, et
  // seulement si le site a répondu à tout le reste. Une feuille qui a changé entre-temps garde ses buts et ses cartons.
  async function rereadNames() {
    report.namesRead = 0;
    const due = () => names.filter((x) => x.id && (x.g.nm == null || (x.g.nm < reg.v && unclear(reg, x.g, teamId))))
      .sort((a, b) => Number(b.g.nm != null) - Number(a.g.nm != null) || Number(b.cards) - Number(a.cards) || String(b.g.date).localeCompare(String(a.g.date)));
    while (!report.error && !report.keeperError && report.namesRead < nameReads) {
      const x = due()[0];
      if (!x) break;
      const { g } = x;
      try {
        if (keeperPause) await new Promise((r) => setTimeout(r, keeperPause));
        const res = await readSheet(g, x.id, x.code);
        report.namesRead++;
        g.nm = reg.v;
        if (!res?.named) continue;
        if (sameEvents(res.goals, g.goals)) g.goals = res.goals;
        if (x.cards && sameEvents(res.cards, g.cards)) g.cards = res.cards;
        if (x.cards && res.lineup.length >= (g.lineup?.length ?? 0)) g.lineup = res.lineup;
      } catch (e) {
        report.keeperError = e.message;
      }
    }
    report.namesWaiting = due().length;
    report.twins = Object.values(reg.t).reduce((n, t) => n + Object.keys(t).length, 0);
    if (reg.v) nat.twins = reg;
  }
  // Marque « gardien » des feuilles déjà publiées : à part, lentement, et seulement si tout le reste a répondu.
  // On ne touche qu'au 4e élément des compositions : buts, cartons, joueurs et numéros restent ceux déjà publiés.
  report.keepersRead = 0;
  report.keepersWaiting = keepers.length;
  if (!report.error) {
    keepers.sort((a, b) => `${b.g.date} ${b.g.time ?? ''}`.localeCompare(`${a.g.date} ${a.g.time ?? ''}`));
    for (const { g, id } of keepers.slice(0, Math.max(0, keeperReads))) {
      try {
        if (keeperPause) await new Promise((r) => setTimeout(r, keeperPause));
        const res = await fetchGoals(id);
        g.lineup = withKeepers(g.lineup, Array.isArray(res) ? [] : (res?.lineup ?? []));
        report.keepersRead++;
        report.keepersWaiting--;
      } catch (e) {
        // Le site refuse ou ne répond pas : on s'arrête là, le reste attendra un prochain passage.
        report.keeperError = e.message;
        break;
      }
    }
  }
  await rereadNames();
  report.waiting = Math.max(0, queue.length - maxDetails);

  // Salles des matchs à venir : lues sur la fiche officielle de chaque match (ordre : voir venueLookupsDue).
  report.venuesAsked = 0;
  report.venuesFound = 0;
  report.venuesWaiting = 0;
  report.venuesOther = [];
  if (venues && venueLookups > 0 && !report.error) {
    const today = String(now ?? '').slice(0, 10);
    const due = venueLookupsDue(nat, today, prevNat);
    // Premier remplissage : beaucoup de fiches jamais lues (une par équipe sans salle) ou de salles sans adresse
    // (une fiche par salle) → plus de fiches à ce passage.
    const wanted = new Map([...addressLookups(nat, today, prevNat)].map(([code, g]) => [g, code]));
    const fresh = due.filter((g) => (!g.vs && !g.venue) || wanted.has(g)).length;
    const max = fresh > venueLookups ? Math.max(venueLookups, venueCatchup) : venueLookups;
    report.venuesWaiting = Math.max(0, due.length - max);
    for (const g of due.slice(0, max)) {
      try {
        const res = await fetchGoals(g.rid);
        report.venuesAsked++;
        const asked = nat.venues?.[g.venue ?? wanted.get(g)] ?? null;
        const v = Array.isArray(res) ? null : venueOf(res?.location, knownVenues);
        noteKnown(nat, v);
        if (g.venue && !g.vs && !String(g.venue).startsWith('VL-')) {
          // Salle de la liste tenue à la main : jamais remplacée. On ne prend que son adresse, si la fiche nomme bien
          // cette salle, ou une salle de la même commune (c'est le match à domicile de cette équipe : même endroit,
          // nommé autrement). Tout écart est noté dans le journal du passage, pour relire la liste.
          const same = v?.code === g.venue;
          const town = (c) => plain(c).replace(/[^a-z0-9]+/g, ' ').trim();
          const here = same || (!!v && !!asked && !!town(asked.city) && town(v.venue.city) === town(asked.city));
          keepAddress(asked, here ? v.address : null, today);
          if (here && v.address) report.venuesFound++;
          if (v && !same) report.venuesOther.push(`${g.venue} « ${asked?.name ?? ''} » ≠ fiche « ${v.venue.name} », ${v.venue.city ?? '?'}`);
          continue;
        }
        g.vs = today;
        // La salle dont on voulait l'adresse : demande notée, même si la fiche nomme une autre salle.
        keepAddress(asked, null, today);
        if (!v) continue;
        nat.venues[v.code] ??= { ...v.venue };
        keepAddress(nat.venues[v.code], v.address, today);
        g.venue = v.code;
        report.venuesFound++;
      } catch (e) {
        report.error = e.message;
        break;
      }
    }
  }

  // Meilleurs buteurs : seulement si toutes les fiches des matchs joués de la série sont lues.
  for (const s of nat.series) {
    const played = s.games.filter((g) => counted(g, now));
    // Un match introuvable sur le site (pas de numéro RBFA) ne bloque pas le classement s'il ne peut plus
    // arriver : daté de plus de 3 jours, ou daté dans le futur alors qu'il a déjà un score (donnée anormale).
    const today = String(now ?? '').slice(0, 10);
    const lost = (g) => !g.rid && !Array.isArray(g.goals) && (g.date > today || daysBetween(g.date, today) > 3);
    if (!played.length || played.some((g) => !Array.isArray(g.goals) && !lost(g))) continue;
    // Pas de classement si trop de matchs n'ont jamais été trouvés sur le site (série non lue, ou mal reliée) :
    // il serait faux. Au plus 1 match sur 20 (1 match toléré dans une petite série).
    if (played.filter(lost).length > Math.max(1, played.length / 20)) continue;
    const tally = new Map();
    for (const g of played) {
      for (const [, side, name, own] of g.goals ?? []) {
        if (own) continue;
        const team = side === 0 ? g.home : g.away;
        const key = `${team}|${name}`;
        const t = tally.get(key) ?? { name, team, goals: 0 };
        t.goals++;
        tally.set(key, t);
      }
    }
    const rows = [...tally.values()].sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name, 'fr')).slice(0, SCORERS_SHOWN);
    let rank = 0;
    s.scorers = {
      updatedAt: now,
      season: season ?? null,
      source: { label: 'Belgian Futsal League (RBFA)', url: 'https://belgianfutsalleague.be' },
      rows: rows.map((r, i) => {
        if (i === 0 || r.goals !== rows[i - 1].goals) rank = i + 1;
        return [rank, r.name, [r.team], [nat.teams[String(r.team)]?.name ?? ''], r.goals];
      }),
    };
    report.scorers.push(s.short);
  }

  // Cartons (seniors) : seulement si toutes les fiches des matchs joués de la série ont leurs cartons.
  for (const s of nat.series) {
    const code = seriesCode(nat, s);
    if (!CARD_SERIES.has(code)) continue;
    const today = String(now ?? '').slice(0, 10);
    const played = s.games.filter((g) => counted(g, now));
    const lost = (g) => !g.rid && !Array.isArray(g.cards) && (g.date > today || daysBetween(g.date, today) > 3);
    if (!played.length || played.some((g) => !Array.isArray(g.cards) && !lost(g))) continue;
    const players = new Map();
    const teams = new Map();
    for (const t of s.ranking ?? []) if (t.teamId != null) teams.set(t.teamId, { team: t.teamId, y: 0, r: 0 });
    for (const g of played) {
      for (const [, side, name, kind] of g.cards ?? []) {
        const team = side === 0 ? g.home : g.away;
        const key = `${team}|${name}`;
        const p = players.get(key) ?? { name, team, y: 0, r: 0 };
        const t = teams.get(team) ?? { team, y: 0, r: 0 };
        // Deuxième jaune (« YR ») : compté comme un rouge (exclusion), pas comme un jaune de plus.
        if (kind === 'Y') { p.y++; t.y++; } else { p.r++; t.r++; }
        players.set(key, p);
        teams.set(team, t);
      }
    }
    const teamName = (id) => nat.teams[String(id)]?.name ?? '';
    s.cards = {
      updatedAt: now,
      season: season ?? null,
      source: { label: 'Belgian Futsal League (RBFA)', url: 'https://belgianfutsalleague.be' },
      // Joueur : [nom, [id équipe], [nom équipe], jaunes, rouges] ; rouges puis jaunes d'abord.
      rows: [...players.values()]
        .sort((a, b) => b.r - a.r || b.y - a.y || a.name.localeCompare(b.name, 'fr'))
        .map((p) => [p.name, [p.team], [teamName(p.team)], p.y, p.r]),
      // Équipe (fair-play) : [id, nom, jaunes, rouges] ; points 1 par jaune, 3 par rouge, le moins d'abord.
      teams: [...teams.values()]
        .sort((a, b) => a.y + 3 * a.r - (b.y + 3 * b.r) || a.r - b.r || teamName(a.team).localeCompare(teamName(b.team), 'fr'))
        .map((t) => [t.team, teamName(t.team), t.y, t.r]),
    };
    report.cards.push(s.short);
  }
  return report;
}

/** Requête GraphQL pré-enregistrée. */
async function query(q, variables, fetchImpl, withText = false) {
  const body = { operationName: q.name, variables, extensions: { persistedQuery: { version: 1, sha256Hash: q.hash } } };
  if (withText) body.query = q.text;
  const r = await fetchImpl(BFL_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error(`${q.name} : HTTP ${r.status}`);
  const j = await r.json();
  if (j.errors?.length) {
    const msg = j.errors[0].message ?? 'erreur';
    // Empreinte inconnue de ce serveur (cache des requêtes) : une seule nouvelle tentative, avec le texte s'il est connu.
    if (/PersistedQueryNotFound/i.test(msg) && !withText) {
      await pause(1000);
      return query(q, variables, fetchImpl, true);
    }
    throw new Error(`${q.name} : ${msg}`);
  }
  const v = j.data ? Object.values(j.data)[0] : null;
  if (v == null) {
    if (q.empty && j.data) return q.empty;
    throw new Error(`${q.name} : réponse vide`);
  }
  return v;
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Les 10 derniers jours (passage rapide). */
export function recentWindow(now) {
  const fmt = (t) => new Date(t).toISOString().slice(0, 10).replace(/-/g, '/');
  const t = Date.parse(now);
  return [[fmt(t - 10 * 86400000), fmt(t + 86400000)]];
}

/**
 * Périodes demandées au site : du 1er juillet à aujourd'hui (+1 jour), par tranches de 3 mois au plus
 * (une saison entière d'un coup est refusée par le site pour les grandes séries : erreur 502).
 * Dates au format du site (AAAA/MM/JJ).
 */
export function seasonWindows(season, now) {
  const [y1] = String(season ?? '').split('-').map(Number);
  if (!y1) return [];
  const fmt = (t) => new Date(t).toISOString().slice(0, 10).replace(/-/g, '/');
  const start = Date.UTC(y1, 6, 1);
  const end = Math.min(Date.parse(now) + 86400000, Date.UTC(y1 + 1, 5, 30));
  const out = [];
  for (let from = start; from <= end; ) {
    const d = new Date(from);
    const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 3, 1);
    out.push([fmt(from), fmt(Math.min(next - 86400000, end))]);
    from = next;
  }
  return out;
}

/** Lit le site et complète nat. Ne lève jamais d'erreur : tout problème est écrit dans le journal. */
export async function addLive(nat, prevNat, season, now, { recentOnly = false, fetchImpl = fetch, ids = BFL_SERIES.ids, cups = ids === BFL_SERIES.ids ? BFL_SERIES.cups : {}, label = 'direct RBFA', venues = false, maxCatchup = MAX_DETAILS_CATCHUP, venueLookups = 0, venueCatchup = 0, knownVenues = null, calm = false } = {}) {
  // Registre des homonymes : gardé même si le site ne répond pas.
  if (prevNat?.twins) nat.twins = prevNat.twins;
  if (season !== BFL_SERIES.season) {
    // Les numéros des séries changent chaque saison : avec ceux de la saison d'avant, le site renverrait ses anciens matchs.
    // Rien n'est lu (ni scores en direct, ni buts, ni cartons, ni coupe) tant qu'ils ne sont pas relevés ; le gardien le signale.
    console.log(`${label} : identifiants des séries pour ${BFL_SERIES.season}, saison actuelle ${season} → à relever (src/bfl.mjs), lecture en direct coupée`);
    return null;
  }
  // Passage rapide (soir de match) : seulement les 10 derniers jours. Passage complet : toute la saison.
  // Rattrapage (beaucoup de fiches manquantes) : toute la saison et 300 fiches, même en passage rapide.
  const catchup = missingGoals(prevNat) > CATCHUP_THRESHOLD || !prevNat;
  // Toute la saison seulement si des matchs sans buts n'ont pas encore leur numéro sur le site
  // (premier rattrapage) ou au passage complet ; sinon les 10 derniers jours suffisent.
  const unknown = (prevNat?.series ?? []).some((x) => (x.games ?? []).some((g) => g.hs != null && g.status !== 'forfait' && !Array.isArray(g.goals) && !g.rid));
  void unknown;
  // Calendrier : toute la saison, par tranches de 3 mois (une demande plus longue échoue souvent),
  // trois essais par tranche (le site renvoie parfois une erreur 500/502).
  const windows = seasonWindows(season, `${String(season).split('-')[1]}-07-15T00:00:00Z`);
  const live = {};
  const liveRankings = {};
  let failed = 0;
  // Coupes : une série vide, remplie par le calendrier du site.
  for (const [code, def] of Object.entries(cups ?? {})) {
    if (!nat.series.some((x) => x.id === def.id)) nat.series.push(cupSeries(code, def));
  }
  const cupCodes = new Set(Object.keys(cups ?? {}));
  const all = { ...ids, ...Object.fromEntries(Object.entries(cups ?? {}).map(([c, d]) => [c, d.seriesId])) };
  for (const [code, seriesId] of Object.entries(all)) {
    const list = [];
    let broken = false;
    for (const [startDate, endDate] of windows) {
      let part;
      for (let attempt = 1; attempt <= 3 && part === undefined; attempt++) {
        try {
          await pause(attempt * 1000);
          const p = await query(BFL_QUERIES.calendar, { seriesId, startDate, endDate, language: 'fr' }, fetchImpl);
          if (!Array.isArray(p)) throw new Error('calendrier illisible');
          part = p;
        } catch (e) {
          if (attempt === 3) console.log(`${label} ${code} ${startDate} : ${e.message}`);
        }
      }
      if (part === undefined) {
        broken = true;
        break;
      }
      list.push(...part);
    }
    if (!broken) live[code] = list;
    else {
      failed++;
      live[code] = null;
    }
    // Classement : lu même si le calendrier n'a pas répondu ; deux essais (le site renvoie parfois une erreur 500).
    // Pas de classement pour une coupe.
    for (let attempt = 1; attempt <= 2 && liveRankings[code] === undefined && !cupCodes.has(code); attempt++) {
      try {
        await pause(attempt * 1000);
        const rk = await query(BFL_QUERIES.rankings, { seriesId, language: 'fr' }, fetchImpl);
        liveRankings[code] = rk?.visibility?.showRanking === false ? null : ((rk?.rankings ?? []).find((x) => x.type === 'generalRanking')?.teams ?? null);
      } catch (e) {
        if (/réponse vide/.test(e.message)) liveRankings[code] = null; // série pas encore commencée
        else if (attempt === 2) console.log(`${label} ${code} classement : ${e.message}`);
      }
    }
  }
  const fetchGoals = async (matchId) => {
    await pause(1000);
    const detail = await query(BFL_QUERIES.match, { matchId: String(matchId), language: 'fr' }, fetchImpl);
    return { ...sheetOf(detail), location: detail?.location ?? null, state: detail?.state ?? null, outcome: detail?.outcome ?? null, showScore: detail?.showScore };
  };
  // Calendrier du site à la place de celui des fichiers ; site sans réponse : matchs déjà publiés ; sinon fichiers.
  const cal = { site: [], previous: [], files: [] };
  const prevSeries = new Map((prevNat?.series ?? []).map((x) => [x.id, x]));
  for (const s of nat.series) {
    const code = seriesCode(nat, s);
    if (!code || !(code in live)) continue;
    if (Array.isArray(live[code]) && live[code].length) {
      const r = useSiteCalendar(nat, s, code, live[code], { refPrefix: nat.id === 'vl' ? 'VV' : 'RBFA', cup: cupCodes.has(code) });
      if (r.skipped) {
        cal.files.push(code);
        console.log(`${label} ${code} : calendrier du site non utilisé (${r.skipped}), fichiers gardés`);
      } else {
        cal.site.push(code);
        if (r.added || r.dropped || r.newTeams) console.log(`${label} ${code} : ${r.added} match(s) ajouté(s), ${r.dropped} retiré(s), ${r.newTeams} équipe(s) nouvelle(s)`);
      }
    } else if (live[code] === null && usePreviousCalendar(nat, s, code, prevSeries.get(s.id), prevNat?.teams)) {
      cal.previous.push(code);
    } else cal.files.push(code);
  }
  // Coupe sans aucun match (site muet et rien de publié avant) : pas de série vide dans l'app.
  nat.series = nat.series.filter((x) => !(x.kind === 'coupe' && cupCodes.has(seriesCode(nat, x)) && !x.games.length));
  console.log(`${label} : calendrier du site pour ${cal.site.length} série(s)${cal.previous.length ? `, déjà publié pour ${cal.previous.join(', ')}` : ''}${cal.files.length ? `, fichiers pour ${cal.files.join(', ')}` : ''}`);
  try {
    const r = await applyLive(nat, live, prevNat, { fetchGoals, now, season, maxDetails: catchup ? maxCatchup : MAX_DETAILS, venues, venueLookups, venueCatchup, knownVenues, nameReads: calm ? MAX_NAME_READS : 0 });
    // Classements du site (à jour) à la place de ceux des fichiers.
    const done = [];
    for (const s of nat.series) {
      const code = seriesCode(nat, s);
      if (!code || !liveRankings[code]) continue;
      if (useLiveRanking(s, liveRankings[code], nat.mats, (id) => nat.teams?.[id]?.name)) {
        s.rankingUpdatedAt = now;
        done.push(code);
      } else console.log(`${label} ${code} : classement du site non reconnu`);
    }
    // Sans le site : le classement déjà publié, jamais celui des fichiers (sauf s'il n'y en a pas encore).
    const prevById = new Map((prevNat?.series ?? []).map((x) => [x.id, x]));
    const kept = [];
    for (const s of nat.series) {
      const code = seriesCode(nat, s);
      if (code && done.includes(code)) continue;
      if (s.kind === 'coupe') continue;
      // Le site a répondu mais ses équipes ne correspondent pas (ou pas de classement) : seule source = fichiers.
      if (code && liveRankings[code] !== undefined) continue;
      const p = prevById.get(s.id);
      if (keepPreviousRanking(s, p)) kept.push(code ?? s.id);
    }
    if (kept.length) console.log(`${label} : site sans classement, classement déjà publié gardé pour ${kept.join(', ')}`);
    console.log(`${label} : classements du site pour ${done.join(', ') || 'aucune série'}`);
    console.log(
      `${label} : ${r.scores} score(s) en avance sur les fichiers${r.changed ? ` (dont ${r.changed} corrigé(s))` : ""}, ${r.kept} gardé(s) du passage précédent, ` +
        `${r.unmatched} match(s) non reconnu(s) ; fiches lues ${r.goalsRead}, gardées ${r.goalsKept}, en attente ${r.waiting}` +
        ` ; gardien : ${r.rechecked} feuille(s) relue(s), ${r.fixed} corrigée(s)` +
        `${r.venuesAsked ? ` ; salles : ${r.venuesFound} lue(s) sur ${r.venuesAsked} fiche(s) de matchs à venir${r.venuesWaiting ? `, ${r.venuesWaiting} en attente` : ''}${r.venuesOther?.length ? ` ; liste tenue à la main à relire : ${r.venuesOther.join(' | ')}` : ''}` : ''}` +
        `${r.error ? ` (arrêt : ${r.error})` : ''} ; buteurs : ${r.scorers.join(', ') || 'aucune série complète'}` +
        ` ; cartons : ${r.cards.join(', ') || 'aucune série complète'} (${r.cardsRead} fiche(s) relue(s) pour eux)` +
        `${r.keepersRead || r.keepersWaiting ? ` ; gardiens de but : ${r.keepersRead} feuille(s) relue(s), ${r.keepersWaiting} en attente${r.keeperError ? ` (arrêt : ${r.keeperError})` : ''}` : ''}` +
        `${r.namesRead || r.namesWaiting || r.twins ? ` ; homonymes dans une équipe : ${r.twins} ; ${r.namesRead} feuille(s) relue(s) pour eux, ${r.namesWaiting} en attente` : ''}`,
    );
    return r;
  } catch (e) {
    console.log(`${label} : ${e.message}`);
    // Même en cas d'erreur : le classement déjà publié, pas celui des fichiers.
    const prevById = new Map((prevNat?.series ?? []).map((x) => [x.id, x]));
    for (const s of nat.series) keepPreviousRanking(s, prevById.get(s.id));
    return null;
  }
}

/** La feuille donne exactement le score (buts par équipe, contre son camp pour l'autre équipe). */
export function sheetMatches(goals, hs, as) {
  const n = [0, 0];
  for (const [, side, , own] of goals ?? []) n[own ? 1 - side : side]++;
  return n[0] === hs && n[1] === as;
}

/**
 * Match qui compte pour les buteurs et les cartons : joué, pas un forfait, et pas daté dans le futur. Un match arrêté puis
 * reprogrammé garde son score et sa feuille sur le site jusqu'à dropFutureScores : ses buts ne comptent pas.
 */
function counted(g, now) {
  return g.hs != null && g.status !== 'forfait' && !(now && g.date && g.date > brusselsToday(new Date(now)));
}

/** Jours entre deux dates 'AAAA-MM-JJ' (b - a). */
function daysBetween(a, b) {
  return (Date.parse(b) - Date.parse(a)) / 86400000;
}

/** Date du jour à Bruxelles (AAAA-MM-JJ). */
export function brusselsToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * Un match dont la date est encore à venir ne peut pas être terminé : c'est un match arrêté puis reprogrammé
 * (le site garde le score au moment de l'arrêt). On le remet « à jouer », sans score ni feuille de match,
 * pour qu'il ne compte ni dans les résultats ni dans les statistiques. Un score négatif devient « à confirmer ».
 */
export function dropFutureScores(data, today = brusselsToday()) {
  let n = 0;
  for (const p of data.provinces ?? [])
    for (const s of p.series ?? [])
      for (const g of s.games ?? []) {
        // Score négatif (« 11 - -1 » sur le site) : impossible, le résultat est à confirmer.
        if ((g.hs != null && g.hs < 0) || (g.as != null && g.as < 0)) {
          g.status = 'a-confirmer';
          g.hs = null;
          g.as = null;
          delete g.goals;
          delete g.cards;
          delete g.lineup;
          n++;
          continue;
        }
        if (g.status !== 'joue' || !g.date || g.date <= today) continue;
        g.status = 'prevu';
        g.hs = null;
        g.as = null;
        g.forfeit = null;
        delete g.goals;
        delete g.cards;
        delete g.lineup;
        delete g.gk;
        n++;
      }
  return n;
}
