/**
 * Point d'entrée du robot.
 *   FULL=1           relit aussi le calendrier complet de chaque série (sinon : automatique le lundi matin)
 *   ONLY=bbw,ip      limite à certaines provinces (tests)
 *   LIMIT=3          limite le nombre de séries par province (tests)
 *   PREVIOUS_URL=... adresse de la version publiée précédente
 *   OUT=public/donnees.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { scrapeAll } from './scrape.mjs';
import { FORMAT_VERSION, merge, validate } from './merge.mjs';

const OUT = process.env.OUT ?? 'public/donnees.json';

function brusselsNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', weekday: 'short', hour: '2-digit', hour12: false }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { weekday: parts.weekday, hour: Number(parts.hour) };
}

async function loadPrevious() {
  if (process.env.PREVIOUS_URL) {
    try {
      const r = await fetch(process.env.PREVIOUS_URL, { headers: { 'cache-control': 'no-cache' } });
      if (r.ok) return await r.json();
      console.log(`Version précédente indisponible (${r.status}) : premier passage ?`);
    } catch (e) {
      console.log(`Version précédente illisible : ${e.message}`);
    }
  }
  if (fs.existsSync(OUT)) return JSON.parse(fs.readFileSync(OUT, 'utf8'));
  return null;
}

const { weekday, hour } = brusselsNow();
const previous = await loadPrevious();
const firstRun = previous?.version !== FORMAT_VERSION;
const full = process.env.FULL === '1' || firstRun || (weekday === 'Mon' && hour < 12);
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const limit = Number(process.env.LIMIT ?? 0);
console.log(`Passage ${full ? 'COMPLET' : 'rapide'} — ${only ? only.join(',') : 'toutes les provinces'}${limit ? `, ${limit} séries max` : ''}`);

const captured = await scrapeAll({ full, only, limit });
const { data, report } = merge(previous, captured, new Date().toISOString());
console.log(report.join('\n'));
const problems = validate(data, previous);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
if (problems.length) {
  console.error('PUBLICATION ANNULÉE :', problems.join(' ; '));
  if (previous) fs.writeFileSync(OUT, JSON.stringify(previous));
  process.exitCode = 1;
} else {
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log(`Écrit : ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} Ko)`);
}
