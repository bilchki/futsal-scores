/**
 * Palmarès des compétitions nationales de l'ABFS, tel que la LFFS le publie (page « Compétitions nationales » de lffs.eu) :
 * champions, vainqueurs de coupe et de supercoupe, finales de jeunes. Des noms de clubs et des scores, aucune personne.
 *
 * La page ne change qu'une fois par an : elle est lue aux passages complets seulement (une fois par semaine),
 * COMME UN VISITEUR, et le palmarès précédent est gardé le reste du temps ou si la lecture échoue.
 */
import { chromium } from 'playwright';

const PAGE_URL = 'https://www.lffs.eu/competitions-nationales/';
export const PALMARES_SOURCE = { label: 'Palmarès publié par la LFFS (lffs.eu)', url: PAGE_URL };
/** En dessous, la page est considérée comme cassée : le palmarès précédent est gardé. */
const MIN_ROWS = 40;
const DELAY_MS = Number(process.env.DELAY_MS ?? 10_000);
const USER_AGENT = 'Mozilla/5.0 (compatible; futsal-scores/1.0; +https://github.com/bilchki/futsal-scores)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const SEASON = /^(\d{4})\s*[/-]\s*(\d{4}|\d{2})(?!\d)\s*(.*)$/;

/** « 1984/1985 ZVK Hasselt » → ['1984/85', 'ZVK Hasselt'] ; autre chose : null. */
export function seasonLine(text) {
  const m = SEASON.exec(clean(text));
  if (!m) return null;
  return [`${m[1]}/${m[2].slice(-2)}`, clean(m[3]) || null];
}

/**
 * @param raw [{ title, table: cellules[][] | null, lines: string[] }] : une entrée par bloc de la page.
 * @returns [{ title, cols?, rows: [saison, ...cases] }] ou null si la page ne ressemble plus à un palmarès.
 */
export function parsePalmares(raw) {
  const out = [];
  const seen = new Set();
  for (const block of raw ?? []) {
    const title = clean(block?.title).replace(/\s+ABFS$/i, '');
    // La page emboîte parfois un bloc dans un autre : le même titre ne compte qu'une fois.
    if (!title || seen.has(title)) continue;
    seen.add(title);
    if (Array.isArray(block.table)) {
      const head = block.table[0] ?? [];
      const cols = !seasonLine(head[0]) ? head.slice(1).map(clean) : null;
      const rows = [];
      for (const r of block.table) {
        const s = seasonLine(r[0]);
        if (!s) continue;
        const cells = r.slice(1).map((c) => clean(c) || null);
        while (cells.length && cells[cells.length - 1] == null) cells.pop();
        if (cells[0]) rows.push([s[0], ...cells]);
      }
      if (rows.length) out.push({ title, ...(cols?.some(Boolean) ? { cols } : {}), rows });
      continue;
    }
    // Bloc sans tableau : une ligne par saison ; une ligne courte sans saison ouvre un sous-titre (catégories de jeunes).
    let current = { title, rows: [] };
    for (const line of block.lines ?? []) {
      const s = seasonLine(line);
      if (s) {
        if (s[1]) current.rows.push(s);
      } else if (clean(line) && clean(line).length <= 40) {
        if (current.rows.length) out.push(current);
        current = { title: `${title} : ${clean(line)}`, rows: [] };
      }
    }
    if (current.rows.length) out.push(current);
  }
  const total = out.reduce((n, s) => n + s.rows.length, 0);
  return total >= MIN_ROWS ? out : null;
}

/** Ouvre la page du palmarès et rend ses blocs bruts (titre, tableau ou lignes). */
export async function readPalmares() {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, userAgent: USER_AGENT });
    await sleep(DELAY_MS);
    await page.goto(PAGE_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    return await page.evaluate(() =>
      [...document.querySelectorAll('div.section')]
        .map((s) => {
          const h = s.querySelector('h2');
          const body = s.querySelector('.section-text');
          if (!h || !body) return null;
          const t = body.querySelector('table');
          return {
            title: h.innerText.trim(),
            table: t ? [...t.rows].map((tr) => [...tr.cells].map((c) => c.innerText.trim())) : null,
            lines: t ? [] : body.innerText.split('\n').map((x) => x.trim()).filter(Boolean),
          };
        })
        .filter(Boolean),
    );
  } finally {
    await browser.close();
  }
}

/** Ce qui est publié : le palmarès lu, ou le précédent si la lecture ne donne rien d'utilisable. */
export function buildPalmares(raw, previous, now) {
  const sections = parsePalmares(raw);
  if (!sections) return previous ?? null;
  return { updatedAt: now, source: PALMARES_SOURCE, sections };
}
