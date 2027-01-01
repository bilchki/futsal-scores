/**
 * Point d'entrée du robot.
 *   FULL=1           relit aussi le calendrier complet de chaque série (sinon : automatique le lundi matin)
 *   ONLY=bbw,ip      limite à certaines provinces (tests)
 *   LIMIT=3          limite le nombre de séries par province (tests)
 *   PREVIOUS_URL=... adresse de la version publiée précédente
 *   OUT=public/donnees.json
 *   NATIONALE=1      ajoute le futsal national (fichiers RBFA) ; sinon la Nationale n'est pas publiée
 */
import fs from 'node:fs';
import path from 'node:path';
import { scrapeAll } from './scrape.mjs';
import { FORMAT_VERSION, merge, validate } from './merge.mjs';
import { buildCalendars } from './agenda.mjs';
import { planEvents } from './notify.mjs';
import { applyGeo, loadGeo } from './geo.mjs';
import { fetchFlanders, fetchNational } from './rbfa.mjs';
import { addScorers } from './buteurs.mjs';
import { addLive, BFL_SERIES, dropFutureScores, knownHalls, MAX_DETAILS_CATCHUP_VL, MAX_VENUE_CATCHUP, MAX_VENUE_LOOKUPS, mergeKnownHalls, mergeSameAddress, spreadHomeVenues, spreadUsualHalls } from './bfl.mjs';
import { applyLogos, readLogos } from './logos.mjs';
import { isCalm, pendingByProvince } from './gate.mjs';
import { hidePlayers, parseHidden } from './hide.mjs';
import { linkTeams } from './link.mjs';
import { keepMatchIds } from './moved.mjs';
import { dataSeason, provinceSeason } from './season.mjs';
import { buildYellow, readYellow } from './jaunes.mjs';
import { buildPalmares, readPalmares } from './palmares.mjs';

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
// Joueurs qui ont demandé à ne pas apparaître : cachés dans tout ce qui est publié.
const hidden = parseHidden(process.env.JOUEURS_CACHES);
const hide = (d) => { const n = hidePlayers(d, hidden); if (hidden.length) console.log(`Joueurs cachés à leur demande : ${hidden.length} (${n} endroit(s))`); };
hide(previous);

// REBUILD_ONLY=1 : republie les données actuelles sans relire le site (ex. nouveaux agendas).
if (process.env.REBUILD_ONLY === '1') {
  if (previous?.version !== FORMAT_VERSION) throw new Error('REBUILD_ONLY : aucune donnée publiée au bon format');
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  console.log(`Salles placées sur la carte : ${applyGeo(previous, loadGeo())}`);
  fs.writeFileSync(OUT, JSON.stringify(previous));
  writeCalendars(previous);
  process.exit(0);
}
const firstRun = previous?.version !== FORMAT_VERSION;
// MODE=scores (décidé par src/gate.mjs) : seulement les provinces avec un match terminé sans score.
const scoresOnly = process.env.MODE === 'scores' && !firstRun && !!previous?.completeAt;
// Relecture des anciennes feuilles (deux frères dans une équipe) : jamais quand un match attend son score.
const calm = !scoresOnly && isCalm(previous);
const plan = scoresOnly ? pendingByProvince(previous) : null;
const full = !scoresOnly && (process.env.FULL === '1' || firstRun || (weekday === 'Mon' && hour < 12));
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const limit = Number(process.env.LIMIT ?? 0);
console.log(`Passage ${scoresOnly ? `SCORES (${Object.keys(plan).join(',') || 'aucune province lffs.eu'})` : full ? 'COMPLET' : 'rapide'} — ${only ? only.join(',') : 'toutes les provinces'}${limit ? `, ${limit} séries max` : ''}`);

const captured = await scrapeAll({ full, only, limit, plan });
const { data, report } = merge(previous, captured, new Date().toISOString(), { complete: !scoresOnly });
await addNational(data, previous);
await addFlanders(data, previous);
{
  // Une même salle sous deux codes, à la même adresse (Nationale et Flandre ensemble) : une seule salle.
  // Une province gardée telle quelle (lecture impossible à ce passage) n'est pas touchée.
  const before = new Set(previous?.provinces ?? []);
  const sameAddress = mergeSameAddress(data.provinces.filter((p) => (p.id === 'nat' || p.id === 'vl') && !before.has(p)));
  if (sameAddress) console.log(`Salles réunies (même adresse sous deux codes) : ${sameAddress}`);
}
// Une même équipe avec deux numéros (coupe et championnat, 1re et 2e phase) : un seul numéro partout.
// Saison publiée : celle des matchs, toutes provinces comprises (src/season.mjs).
data.season = dataSeason(data) ?? data.season;
if (data.season !== previous?.season && previous?.season) console.log(`Saison publiée : ${previous.season} → ${data.season}`);
await addYellow(data, previous);
await addPalmares(data, previous);
const linked = linkTeams(data, previous);
if (Object.keys(linked).length) console.log(`Équipes reliées (une équipe, deux numéros) : ${Object.entries(linked).map(([p, n]) => `${p} ${n}`).join(', ')}`);
hide(data);
const future = dropFutureScores(data);
if (future) console.log(`Scores impossibles retirés (match à venir déjà « joué », score négatif) : ${future}`);
console.log(report.join('\n'));
const problems = validate(data, previous);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
if (problems.length) {
  console.error('PUBLICATION ANNULÉE :', problems.join(' ; '));
  if (previous) fs.writeFileSync(OUT, JSON.stringify(previous));
  process.exitCode = 1;
} else {
  console.log(`Salles placées sur la carte : ${applyGeo(data, loadGeo())}`);
  // Changements à notifier : envoyés par une étape séparée, après la publication des données.
  // Entre 0 h 30 et 7 h rien ne part : l'état d'avant la nuit des matchs concernés voyage dans les données (data.hold).
  const { events, hold } = planEvents(previous, data);
  if (hold) data.hold = hold;
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log(`Écrit : ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} Ko)`);
  writeCalendars(data);
  fs.mkdirSync('notif', { recursive: true });
  fs.writeFileSync('notif/events.json', JSON.stringify(events));
  console.log(`Notifications à envoyer : ${events.length} événements${hold ? ` ; ${Object.keys(hold.games).length} match(s) gardé(s) jusqu'à 7 h (heures calmes)` : ''}`);
}

/**
 * Relevé des cartes jaunes de la LFFS (src/jaunes.mjs) : cinq pages, relues aux passages normaux seulement
 * (pas aux passages « scores », qui doivent rester courts ; pas aux essais limités à une province).
 * Sinon, ou si la lecture échoue, le relevé précédent est gardé tel quel. CARTES=0 coupe la lecture.
 */
async function addYellow(d, prev) {
  const old = prev?.yellow ?? null;
  if (scoresOnly || only || limit || process.env.CARTES === '0') {
    if (old) d.yellow = old;
    return;
  }
  try {
    const { yellow, report: lines } = buildYellow(await readYellow(), old, d.updatedAt, d);
    if (yellow) d.yellow = yellow;
    console.log(`Cartes jaunes LFFS : ${lines.join(', ')}`);
  } catch (e) {
    if (old) d.yellow = old;
    console.log(`Cartes jaunes LFFS : lecture impossible (${String(e.message).split('\n')[0]}), relevé précédent ${old ? 'gardé' : 'absent'}`);
  }
}

/**
 * Palmarès de l'ABFS publié par la LFFS (src/palmares.mjs) : une page, relue aux passages complets (une fois par semaine)
 * ou tant qu'aucun palmarès n'est publié. Sinon, ou si la lecture échoue, le précédent est gardé. PALMARES=0 coupe la lecture.
 */
async function addPalmares(d, prev) {
  const old = prev?.palmares ?? null;
  if (old) d.palmares = old;
  if (scoresOnly || only || limit || process.env.PALMARES === '0' || (old && !full)) return;
  try {
    const p = buildPalmares(await readPalmares(), old, d.updatedAt);
    if (p) d.palmares = p;
    console.log(`Palmarès : ${p === old ? 'page illisible, précédent gardé' : `${p?.sections.length ?? 0} listes, ${p?.sections.reduce((n, s) => n + s.rows.length, 0) ?? 0} lignes`}`);
  } catch (e) {
    console.log(`Palmarès : lecture impossible (${String(e.message).split('\n')[0]}), précédent ${old ? 'gardé' : 'absent'}`);
  }
}

/** Un agenda .ics par équipe, à côté de donnees.json (dossier agenda/). */
function writeCalendars(d) {
  const dir = path.join(path.dirname(OUT), 'agenda');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  let bytes = 0;
  const files = buildCalendars(d);
  for (const [name, content] of files) {
    fs.writeFileSync(path.join(dir, name), content);
    bytes += Buffer.byteLength(content);
  }
  console.log(`Agendas : ${files.size} équipes (${(bytes / 1e6).toFixed(1)} Mo)`);
}

/**
 * Flandre (Voetbal Vlaanderen) : Interprovinciale flamande, U17 et U15. Même principe que la Nationale :
 * fichiers de la nuit, puis scores du soir, buts et salles par le site de la RBFA. Seulement avec NATIONALE=1.
 * En cas d'échec, la version précédente est gardée.
 */
async function addFlanders(d, prev) {
  if (process.env.NATIONALE !== '1') return;
  const prevVl = (prev?.provinces ?? []).find((p) => p.id === 'vl') ?? null;
  let vl = null;
  try {
    vl = await fetchFlanders(d.updatedAt);
    console.log(`vl: ${vl.series.length} séries, ${vl.series.reduce((n, s) => n + s.games.length, 0)} matchs (Voetbal Vlaanderen)`);
    console.log(`vl: ${keepMatchIds(vl, prevVl)} match(s) déplacé(s) gardent leur numéro`);
    vl.venues = Object.fromEntries(Object.entries(prevVl?.venues ?? {}).map(([c, v]) => [c, { ...v }]));
    // Salles : lues sur la fiche officielle des matchs à venir (pas aux passages « scores », qui doivent rester courts),
    // avec leur adresse, sans créer une deuxième fois une salle déjà connue (lffs.eu, liste de la Nationale).
    const halls = knownHalls(knownList(d, prev));
    await addLive(vl, prevVl, provinceSeason(vl) ?? d.season, d.updatedAt, { recentOnly: scoresOnly, calm, ids: BFL_SERIES.vl, label: 'direct Flandre', venues: true, maxCatchup: MAX_DETAILS_CATCHUP_VL, venueLookups: scoresOnly ? 0 : MAX_VENUE_LOOKUPS, venueCatchup: MAX_VENUE_CATCHUP, knownVenues: halls });
    console.log(`vl: ${spreadHomeVenues(vl, prevVl)} match(s) avec la salle habituelle de l'équipe qui reçoit`);
    const same = mergeKnownHalls(vl, halls, prevVl);
    if (same) console.log(`vl: ${same} salle(s) réunie(s) avec une salle déjà connue`);
    const nLogos = applyLogos(vl, readLogos());
    console.log(`vl: ${nLogos} équipe(s) avec le logo de leur club (accord écrit)`);
  } catch (e) {
    vl = prevVl;
    console.log(`vl: lecture Voetbal Vlaanderen impossible (${e.message}), version précédente ${vl ? 'conservée' : 'absente'}`);
  }
  if (!vl) return;
  const i = d.provinces.findIndex((p) => p.id === 'nat');
  d.provinces = d.provinces.filter((p) => p.id !== 'vl');
  d.provinces.splice(i + 1, 0, vl);
}

/**
 * Salles déjà connues, pour reconnaître celles que les fiches de match nomment : lffs.eu (avec l'adresse officielle
 * des salles de Bruxelles et du Brabant, data/salles-adresses.json), la liste tenue à la main (data/salles-nationale.json)
 * et les salles de la Nationale et de la Flandre déjà publiées (avec l'adresse lue sur une fiche).
 */
function knownList(d, prev) {
  const read = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
  const homes = read('../data/salles-nationale.json');
  const official = read('../data/salles-adresses.json');
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const list = [];
  for (const p of d.provinces) {
    if (p.id === 'nat' || p.id === 'vl') continue;
    for (const [code, v] of Object.entries(p.venues ?? {})) {
      const a = official[code];
      // Deux villes portent parfois le même code : l'adresse officielle ne vaut que pour la sienne.
      const here = a?.street && norm(a.locality) === norm(v.city);
      list.push([code, here ? { name: v.name, city: v.city, street: `${a.street} ${a.number ?? ''}`.trim(), zip: a.postalCode } : v]);
    }
  }
  const published = (prev?.provinces ?? []).filter((p) => p.id === 'nat' || p.id === 'vl').flatMap((p) => Object.entries(p.venues ?? {}));
  return [...list, ...Object.entries(homes.venues ?? {}), ...published];
}

/** Futsal national (RBFA) : ajouté seulement avec NATIONALE=1. En cas d'échec, la version précédente est gardée. */
async function addNational(d, prev) {
  if (process.env.NATIONALE !== '1') return;
  let nat = null;
  try {
    const homes = JSON.parse(fs.readFileSync(new URL('../data/salles-nationale.json', import.meta.url), 'utf8'));
    nat = await fetchNational(d.updatedAt, homes);
    // Nom et commune des salles : ceux de lffs.eu si la salle y est connue, sinon ceux de la liste.
    const known = Object.assign({}, ...d.provinces.map((p) => p.venues ?? {}));
    for (const s of nat.series) for (const g of s.games) if (g.venue && !nat.venues[g.venue]) nat.venues[g.venue] = { ...(homes.venues?.[g.venue] ?? known[g.venue] ?? { name: g.venue, city: null }) };
    for (const v of Object.values(nat.venues)) delete v.geo;
    console.log(`nat: ${nat.series.length} séries, ${nat.series.reduce((n, s) => n + s.games.length, 0)} matchs (RBFA)`);
    // Meilleurs buteurs de la D1 (Futsal Belgium) : un échec garde le classement précédent.
    const prevNat = (prev?.provinces ?? []).find((p) => p.id === 'nat');
    // Adresse déjà lue sur une fiche de match (ou demande déjà faite, ad) : gardée avec la salle.
    for (const [c, v] of Object.entries(nat.venues)) {
      const p = prevNat?.venues?.[c];
      if (p?.street) Object.assign(v, { street: p.street, ...(p.zip ? { zip: p.zip } : {}) });
      else if (p?.ad) v.ad = p.ad;
    }
    console.log(`nat: ${keepMatchIds(nat, prevNat)} match(s) déplacé(s) gardent leur numéro`);
    // Scores en direct, buts de chaque match et meilleurs buteurs (site Belgian Futsal League de la RBFA).
    // Avant Futsal Belgium : la D1 n'y est lue que si le direct n'a pas encore tous les buts.
    // Salles : la liste tenue à la main (D1) reste ; pour les autres équipes, la salle est lue sur la fiche officielle
    // d'un seul de leurs matchs à domicile, puis donnée à tous les autres (spreadUsualHalls) ; chaque match est vérifié
    // sur sa propre fiche quand il approche. Au plus MAX_VENUE_LOOKUPS fiches par passage (MAX_VENUE_CATCHUP pendant
    // le premier remplissage), sans créer une deuxième fois une salle déjà connue.
    const halls = knownHalls(knownList(d, prev));
    // Saison de la Nationale : celle de ses propres matchs (les provinces ne changent pas toutes de saison le même jour).
    const natSeason = provinceSeason(nat) ?? d.season;
    await addLive(nat, prevNat, natSeason, d.updatedAt, { recentOnly: scoresOnly, calm, venues: true, venueLookups: scoresOnly ? 0 : MAX_VENUE_LOOKUPS, venueCatchup: MAX_VENUE_CATCHUP, knownVenues: halls });
    console.log(`nat: ${spreadUsualHalls(nat)} match(s) avec la salle habituelle de l'équipe qui reçoit`);
    // Salle lue sur une fiche mais déjà connue sous un autre code (nom écrit autrement, même adresse) : une seule salle.
    const same = mergeKnownHalls(nat, halls, prevNat);
    if (same) console.log(`nat: ${same} salle(s) réunie(s) avec une salle déjà connue`);
    const used = new Set(nat.series.flatMap((s) => s.games.map((g) => g.venue)).filter(Boolean));
    for (const c of Object.keys(nat.venues)) {
      if (!used.has(c)) delete nat.venues[c];
      else delete nat.venues[c].geo;
    }
    const noHall = nat.series.reduce((n, s) => n + s.games.filter((g) => g.status === 'prevu' && !g.venue).length, 0);
    console.log(`nat: ${noHall} match(s) à venir sans salle`);
    if (!nat.series.find((s) => s.id === 99000)?.scorers) await addScorers(nat, prevNat, natSeason, d.updatedAt);
    // Logos des clubs qui l'ont accepté (data/logos.json, fichiers dans site/logos/).
    const nLogos = applyLogos(nat, readLogos());
    console.log(`nat: ${nLogos} équipe(s) avec le logo de leur club (accord écrit)`);
  } catch (e) {
    nat = (prev?.provinces ?? []).find((p) => p.id === 'nat') ?? null;
    console.log(`nat: lecture RBFA impossible (${e.message}), version précédente ${nat ? 'conservée' : 'absente'}`);
  }
  if (!nat) return;
  d.provinces = [nat, ...d.provinces.filter((p) => p.id !== 'nat')];
  d.source = { label: 'Données publiques de lffs.eu et de la RBFA', url: 'https://www.lffs.eu/' };
  d.notice = 'Application indépendante, non affiliée à la LFFS ni à la RBFA. Vérifiez les informations importantes sur lffs.eu et rbfa.be.';
}
