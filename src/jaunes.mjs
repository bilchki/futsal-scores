/**
 * Relevé des cartes jaunes de la LFFS (page publique « Cartes jaunes » de lffs.eu, une page par province).
 *
 * Pour chaque membre, le relevé donne son club et la semaine de chaque carte jaune, par cycles de trois,
 * puis la semaine de suspension qui suit la troisième (règlement organique, art. 192.2).
 * Il ne donne ni l'équipe ni la catégorie d'âge : tout est rangé par club.
 *
 * Ce qui est publié : « P. Nom » (initiale du prénom, jamais le numéro de membre), le matricule du club,
 * les semaines des cartes et celles des suspensions. Les joueurs qui ont demandé à ne pas apparaître
 * sont retirés par src/hide.mjs, comme partout ailleurs.
 *
 * Lu COMME UN VISITEUR, une page après l'autre, avec le même délai que le reste du site (robots.txt : 10 s).
 */
import { chromium } from 'playwright';

const URL_BASE = 'https://scripts.lffs.eu/cartes_jaunes.php?province=';
/** Province publiée → code de la page du relevé. L'Interprovinciale n'a pas de relevé à elle : ses clubs sont dans leur province. */
export const YELLOW_PAGES = { bbw: 'BW', hainaut: 'HA', liege: 'LI', luxembourg: 'LU', namur: 'NA' };
export const YELLOW_SOURCE = { label: 'Relevé des cartes jaunes de lffs.eu', url: 'https://www.lffs.eu/cartes-jaunes/' };
/** Nombre de cartes avant suspension si la page ne le dit plus (art. 192.2). */
export const DEFAULT_LIMIT = 3;
/** En dessous, la page est considérée comme vide ou en panne : le relevé précédent est gardé. */
const MIN_ROWS = 10;
const DELAY_MS = Number(process.env.DELAY_MS ?? 10_000);
const USER_AGENT = 'Mozilla/5.0 (compatible; futsal-scores/1.0; +https://github.com/bilchki/futsal-scores)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** « VAN DEN BERG » → « Van Den Berg », « O'NEIL-DUPONT » → « O'Neil-Dupont ». */
const titleCase = (s) => s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, sep, c) => sep + c.toUpperCase());
const isUpper = (w) => /\p{Lu}/u.test(w) && !/\p{Ll}/u.test(w);

/**
 * « BOUCHEZ Diego (883343) » → « D. Bouchez ». Le numéro de membre n'est jamais gardé.
 * Le nom de famille est la partie en capitales ; si tout est en capitales, le dernier mot est pris pour le prénom.
 */
export function memberName(cell) {
  const words = clean(String(cell ?? '').replace(/\([^)]*\)/g, ' ')).split(' ').filter(Boolean);
  if (!words.length) return null;
  let n = 0;
  while (n < words.length && isUpper(words[n])) n++;
  if (n === 0) n = 1;
  if (n === words.length && words.length > 1) n = words.length - 1;
  const last = titleCase(words.slice(0, n).join(' '));
  const first = words[n];
  return first ? `${first[0].toUpperCase()}. ${last}` : last;
}

const week = (cell) => {
  const m = /\d+/.exec(String(cell ?? ''));
  const n = m ? Number(m[0]) : NaN;
  return n >= 1 && n <= 60 ? n : null;
};

/**
 * Lit un relevé. `head` : le texte au-dessus du tableau ; `rows` : les lignes du tableau, cellule par cellule
 * (MEMBRE, CLUB, MATRICULE, puis des groupes CJ1 CJ2 CJ3 SUS.).
 * Renvoie { limit, clubs: { matricule: nom }, rows: [[nom, matricule, [semaines des cartes], [semaines de suspension]]] }
 * ou null si ce n'est pas un relevé.
 */
export function parseYellow(head, rows) {
  const header = (rows ?? []).find((r) => /^membre$/i.test(clean(r[0])));
  if (!header) return null;
  const limit = Number(/avant suspension\s*:\s*(\d+)/i.exec(String(head ?? ''))?.[1]) || DEFAULT_LIMIT;
  // Colonnes de suspension, d'après l'en-tête ; sans en-tête lisible : une suspension après chaque groupe de `limit` cartes.
  const sus = new Set(header.map((c, i) => (/^sus/i.test(clean(c)) ? i : -1)).filter((i) => i >= 3));
  const clubs = {};
  const out = [];
  for (const r of rows) {
    if (r === header || r.length < 4) continue;
    const name = memberName(r[0]);
    const club = Number(/\d+/.exec(String(r[2] ?? ''))?.[0]);
    if (!name || !club) continue;
    const yellows = [];
    const suspended = [];
    for (let i = 3; i < r.length; i++) {
      const w = week(r[i]);
      if (w == null) continue;
      const isSus = sus.size ? sus.has(i) : (i - 3) % (limit + 1) === limit;
      (isSus ? suspended : yellows).push(w);
    }
    if (!yellows.length) continue;
    clubs[club] ??= clean(r[1]);
    out.push([name, club, yellows, suspended]);
  }
  // Deux membres du même club qui donnent le même « P. Nom » : impossible de les distinguer, on ne publie ni l'un ni l'autre.
  const seen = new Map();
  for (const r of out) seen.set(`${r[1]}|${r[0]}`, (seen.get(`${r[1]}|${r[0]}`) ?? 0) + 1);
  const rowsOut = out.filter((r) => seen.get(`${r[1]}|${r[0]}`) === 1).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], 'fr'));
  return { limit, clubs, rows: rowsOut };
}

/**
 * Lundi de la semaine 1 de la saison LFFS (AAAA-MM-JJ), déduit des matchs publiés (chacun a sa semaine et sa date).
 * Sert à l'app pour savoir dans quelle semaine on est.
 */
export function weekOne(data) {
  const votes = new Map();
  for (const p of data?.provinces ?? []) {
    if (!(p.id in YELLOW_PAGES) && p.id !== 'ip') continue;
    for (const s of p.series ?? []) {
      for (const g of s.games ?? []) {
        if (!g.week || !/^\d{4}-\d{2}-\d{2}$/.test(g.date ?? '')) continue;
        const d = new Date(`${g.date}T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - (g.week - 1) * 7);
        const k = d.toISOString().slice(0, 10);
        votes.set(k, (votes.get(k) ?? 0) + 1);
      }
    }
  }
  return [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/**
 * Assemble ce qui est publié. `read` : { [province]: résultat de parseYellow ou null } ; une province illisible
 * ou presque vide garde son relevé précédent. Renvoie { yellow, report } ; yellow est null si rien n'a jamais été lu.
 */
export function buildYellow(read, previous, now, data) {
  const provinces = {};
  const report = [];
  for (const id of Object.keys(YELLOW_PAGES)) {
    const fresh = read?.[id];
    const old = previous?.provinces?.[id];
    if (fresh && fresh.rows.length >= MIN_ROWS) {
      provinces[id] = { updatedAt: now, limit: fresh.limit, clubs: fresh.clubs, rows: fresh.rows };
      report.push(`${id} ${fresh.rows.length} membres`);
    } else if (old) {
      provinces[id] = old;
      report.push(`${id} relevé précédent gardé`);
    } else report.push(`${id} illisible`);
  }
  if (!Object.keys(provinces).length) return { yellow: null, report };
  return { yellow: { updatedAt: now, source: YELLOW_SOURCE, weekOne: weekOne(data) ?? previous?.weekOne ?? null, provinces }, report };
}

/** Ouvre les cinq relevés, l'un après l'autre. Une page qui échoue donne null (le relevé précédent sera gardé). */
export async function readYellow({ only = null, log = console.log } = {}) {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
  const out = {};
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, userAgent: USER_AGENT });
    for (const [id, code] of Object.entries(YELLOW_PAGES)) {
      if (only && !only.includes(id)) continue;
      try {
        await sleep(DELAY_MS);
        await page.goto(URL_BASE + code, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        const raw = await page.evaluate(() => {
          const table = document.querySelector('table');
          return {
            head: (document.body.innerText || '').split('MEMBRE')[0].slice(0, 2000),
            rows: table ? [...table.rows].map((tr) => [...tr.cells].map((c) => c.textContent.trim())) : [],
          };
        });
        out[id] = parseYellow(raw.head, raw.rows);
      } catch (e) {
        out[id] = null;
        log(`cartes jaunes ${id}: lecture impossible (${String(e.message).split('\n')[0]})`);
      }
    }
  } finally {
    await browser.close();
  }
  return out;
}
