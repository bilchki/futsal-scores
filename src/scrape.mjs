/**
 * Lit les pages publiques « Compétitions » de lffs.eu COMME UN VISITEUR :
 * ouvre la page, choisit une série dans le menu « Par série », clique sur « Calendrier complet »,
 * et récupère les données que la page reçoit pour s'afficher.
 *
 * - Aucune requête directe vers les serveurs de données : seule la page fait ses requêtes.
 * - Au moins 10 secondes entre deux actions (délai demandé par robots.txt de lffs.eu).
 * - Rien n'est écrit sur disque ici : les données brutes passent directement au nettoyage.
 * - Relevé « scores » (plan) : seulement les provinces qui ont un match terminé sans score ;
 *   la page de la province donne déjà les matchs de la semaine avec leurs scores. On ne rouvre
 *   que la semaine précédente si un match attendu n'y est pas, et le classement des séries
 *   où un score vient d'arriver.
 */
import { chromium } from 'playwright';
import { PROVINCES } from './merge.mjs';
import { cleanGame } from './sanitize.mjs';

const SITE = 'https://www.lffs.eu';
const DELAY_MS = Number(process.env.DELAY_MS ?? 10_000);
const USER_AGENT = 'Mozilla/5.0 (compatible; futsal-scores/1.0; +https://github.com/bilchki/futsal-scores)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(...a) {
  console.log(new Date().toISOString().slice(11, 19), ...a);
}

/** Attend une réponse de la page dont le chemin et les paramètres correspondent. */
function makeWaiter(page) {
  const seen = [];
  page.on('response', async (r) => {
    const u = r.url();
    if (!u.includes('/bpleagues/v1/proxy')) return;
    try {
      const sp = new URL(u).searchParams;
      const body = await r.json();
      seen.push({ path: sp.get('_path'), params: Object.fromEntries(sp), body, at: Date.now() });
    } catch {
      /* réponse illisible : ignorée */
    }
  });
  return {
    seen,
    async wait(match, timeoutMs = 25_000, since = 0) {
      const end = Date.now() + timeoutMs;
      while (Date.now() < end) {
        const hit = seen.find((x) => x.at >= since && match(x));
        if (hit) return hit;
        await sleep(250);
      }
      return null;
    },
  };
}

async function scrapeProvince(browser, def, { full, limit, pending = null }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, userAgent: USER_AGENT });
  const w = makeWaiter(page);
  const out = { ok: false, series: [], weekGames: [], rankings: {}, fullGames: {} };
  let lastAction = Date.now();
  const polite = async () => {
    const wait = lastAction + DELAY_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastAction = Date.now();
  };
  try {
    await page.goto(SITE + def.path, { waitUntil: 'networkidle', timeout: 90_000 });
    lastAction = Date.now();
    // Matchs de la semaine en cours (chargés à l'ouverture, pour toute la province)
    const week = await w.wait((x) => x.path === 'game/byMyLeague' && x.params.start_date && x.params.organization_id);
    if (!week) throw new Error('matchs de la semaine non reçus');
    const orgId = week.params.organization_id;
    out.weekGames.push(...(week.body.elements ?? []));
    const serieResp = await w.wait((x) => x.path === 'serie/byMyLeague' && x.params.organization_id === orgId && !x.params.competition_id);
    out.series = serieResp?.body?.elements ?? [];
    log(`${def.id}: org ${orgId}, ${out.series.length} séries, ${out.weekGames.length} matchs cette semaine`);

    const root = page.locator('#bps-multi-competition-games-sc');

    // Semaine précédente (scores encodés tard). En relevé « scores » : seulement si un match attendu manque.
    const missing = pending ? [...pending].filter((id) => !out.weekGames.some((g) => Number(g.id) === id)) : null;
    if (!missing || missing.length) try {
      const head = (await root.innerText()).match(/Semaine (\d+) - Du/);
      if (head) {
        await polite();
        const t0 = Date.now();
        const prev = root.locator('a', { hasText: new RegExp(`^\\s*Semaine ${Number(head[1]) - 1} DU`, 'i') }).first();
        await prev.evaluate((el) => el.click());
        const r = await w.wait((x) => x.path === 'game/byMyLeague' && x.params.start_date && x.params.organization_id === orgId, 25_000, t0);
        if (r) out.weekGames.push(...(r.body.elements ?? []));
        log(`${def.id}: semaine précédente ${r ? r.body.elements?.length + ' matchs' : 'non reçue'}`);
      }
    } catch (e) {
      log(`${def.id}: semaine précédente impossible (${e.message.split('\n')[0]})`);
    }

    // Menu « Par série » : celui dont les choix sont les noms des séries
    const names = out.series.map((s) => String(s.name).trim());
    const selects = root.locator('.multiselect');
    let serieSelect = null;
    for (let i = 0; i < (await selects.count()); i++) {
      const opts = await selects.nth(i).locator('li.multiselect__element').allInnerTexts();
      const clean = opts.map((t) => t.trim());
      if (clean.length && names.filter((n) => clean.includes(n)).length >= Math.min(3, names.length)) {
        serieSelect = selects.nth(i);
        break;
      }
    }
    if (!serieSelect) throw new Error('menu « Par série » introuvable');

    // Relevé « scores » : classement seulement des séries où un match attendu a changé (score, forfait, remise).
    let todo = limit ? out.series.slice(0, limit) : out.series;
    if (pending) {
      const changed = new Set(out.weekGames.filter((g) => pending.has(Number(g.id)) && cleanGame(g).status !== 'prevu').map((g) => Number(g.serie_id)));
      todo = out.series.filter((s) => changed.has(Number(s.id)));
      log(`${def.id}: ${pending.size} match(s) attendu(s), ${changed.size} série(s) à mettre à jour`);
    }
    for (const s of todo) {
      const name = String(s.name).trim();
      try {
        await polite();
        const t0 = Date.now();
        await serieSelect.click();
        await serieSelect.locator('li.multiselect__element', { hasText: name }).filter({ has: page.locator(`span:text-is("${name.replace(/"/g, '\\"')}")`) }).first().click();
        const rk = await w.wait((x) => x.path === 'ranking/byMyLeague' && String(x.params.serie_id) === String(s.id), 20_000, t0);
        if (rk?.body?.elements?.length) out.rankings[s.id] = rk.body.elements;
        let nFull = '-';
        // Séries sans classement (coupes, certaines séries de jeunes) : la page charge
        // directement tout le calendrier dès la sélection, sans onglet à cliquer.
        const direct = await w.wait((x) => x.path === 'game/byMyLeague' && String(x.params.serie_id) === String(s.id) && !x.params.start_date, rk?.body?.elements?.length ? 1_500 : 8_000, t0);
        if (direct?.body?.elements?.length) {
          out.fullGames[s.id] = direct.body.elements;
          nFull = `${direct.body.elements.length} (direct)`;
        } else if (full) {
          await polite();
          const t1 = Date.now();
          await root.getByText('Calendrier complet', { exact: true }).first().click();
          const g = await w.wait((x) => x.path === 'game/byMyLeague' && String(x.params.serie_id) === String(s.id), 25_000, t1);
          if (g?.body?.elements?.length) out.fullGames[s.id] = g.body.elements;
          nFull = g ? g.body.elements?.length : 'non reçu';
          // Revenir à l'onglet Résumé pour la série suivante
          await root.getByText('Résumé', { exact: true }).first().click().catch(() => {});
        }
        log(`${def.id} ${s.short_name}: classement ${rk ? rk.body.elements?.length : 'non reçu'}, calendrier ${nFull}`);
      } catch (e) {
        log(`${def.id} ${s.short_name}: erreur (${e.message.split('\n')[0]})`);
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
    out.ok = true;
  } catch (e) {
    log(`${def.id}: ÉCHEC (${e.message.split('\n')[0]})`);
  } finally {
    await page.close();
  }
  return out;
}

export async function scrapeAll({ full = false, only = null, limit = 0, plan = null } = {}) {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
  const captured = {};
  try {
    for (const def of PROVINCES) {
      if (only && !only.includes(def.id)) continue;
      if (plan && !plan[def.id]) {
        captured[def.id] = { skipped: true };
        continue;
      }
      captured[def.id] = await scrapeProvince(browser, def, { full: plan ? false : full, limit, pending: plan?.[def.id] ?? null });
      await sleep(DELAY_MS);
    }
  } finally {
    await browser.close();
  }
  return captured;
}
