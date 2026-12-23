/**
 * Géocodage des salles, à lancer à la main (pas dans le relevé) :
 *   node src/geocode.mjs [chemin ou URL de donnees.json]
 * Service : Nominatim d'OpenStreetMap, dans le respect de sa politique d'usage :
 * une requête par seconde au plus, identification de l'application, résultats gardés en cache
 * (data/salles-geo.json) pour ne jamais redemander une salle déjà placée.
 * Les données sont © les contributeurs d'OpenStreetMap (licence ODbL) : l'app l'affiche sur la carte.
 */
import fs from 'node:fs';
import { GEO_FILE, geoKey, loadGeo, sharedCodes } from './geo.mjs';

const SRC = process.argv[2] ?? 'https://bilchki.github.io/futsal-scores/donnees.json';
const UA = process.env.GEOCODE_UA ?? 'futsal-scores-geocoder/1.0 (+https://github.com/bilchki/futsal-scores)';
const ADDRESSES = JSON.parse(fs.readFileSync(new URL('../data/salles-adresses.json', import.meta.url), 'utf8'));
// Belgique (large) : refuse tout résultat hors du pays.
const BE = { s: 49.45, n: 51.55, w: 2.5, e: 6.45 };
const norm = (s) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let last = 0;
async function nominatim(params) {
  const wait = 1100 - (Date.now() - last);
  if (wait > 0) await sleep(wait);
  last = Date.now();
  const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ format: 'jsonv2', countrycodes: 'be', limit: '1', addressdetails: '1', 'accept-language': 'fr', ...params })}`;
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (r.status === 429 || r.status === 403) throw new Error(`Nominatim refuse (${r.status}) : arrêt`);
  if (!r.ok) return null;
  const [hit] = await r.json();
  if (!hit) return null;
  const lat = Number(hit.lat), lng = Number(hit.lon);
  if (!(lat > BE.s && lat < BE.n && lng > BE.w && lng < BE.e)) return null;
  return { lat, lng, hit };
}

/** Le résultat doit être dans la bonne commune (sinon « Complexe sportif, Olne » peut tomber n'importe où). */
function inCity(hit, city) {
  if (!city) return true;
  const c = norm(city).replace(/\b(st|ste)\b/g, (m) => (m === 'st' ? 'saint' : 'sainte'));
  const a = hit.address ?? {};
  // Pas display_name ni county : « arrondissement de Thuin » ferait passer une salle de Beaumont pour Thuin.
  const hay = norm([a.city, a.town, a.village, a.municipality, a.suburb, a.city_district, a.hamlet, a.neighbourhood].join(' ')).replace(/\b(st|ste)\b/g, (m) => (m === 'st' ? 'saint' : 'sainte'));
  return c.split(' ').filter((w) => w.length > 2).every((w) => hay.includes(w));
}

/** « Rue de l'Enseignement 1 » → « 1 Rue de l'Enseignement » (ordre attendu par Nominatim : numéro puis rue). */
const numberFirst = (street) => {
  const m = /^(.*\D)[\s,]+(\d+\s?[a-zA-Z]?)$/.exec(String(street ?? '').trim());
  return m ? `${m[2]} ${m[1].trim()}` : String(street ?? '').trim();
};

/** addressOnly : salle déjà placée par son nom ou au centre de la commune, qu'on ne replace que par son adresse. */
async function locate(code, v, addressOnly = false) {
  // Adresse officielle : seulement si elle est bien dans la ville de cette salle (codes partagés par deux villes).
  const wrongCity = shared.has(code) && ADDRESSES[code]?.locality && norm(ADDRESSES[code].locality) !== norm(v.city);
  // Sinon l'adresse lue par le robot sur la fiche officielle d'un match (venues.<code>.street et .zip).
  const off = wrongCity ? undefined : (ADDRESSES[code] ?? (v.street ? { street: numberFirst(v.street), postalCode: v.zip, locality: v.city } : undefined));
  if (off?.street) {
    const street = off.number ? `${off.number} ${off.street}` : off.street.replace(/,\s*(\d+\w*)$/, ' $1');
    const r = await nominatim({ street, ...(off.postalCode ? { postalcode: off.postalCode } : {}), city: off.locality, country: 'Belgique' });
    if (r) return { lat: r.lat, lng: r.lng, precision: 'a' };
  }
  if (addressOnly) return null;
  const city = off?.locality ?? v.city;
  if (v.name && city) {
    const r = await nominatim({ q: `${v.name}, ${city}` });
    if (r && inCity(r.hit, city) && !['place', 'boundary'].includes(r.hit.category)) return { lat: r.lat, lng: r.lng, precision: 's' };
  }
  if (city) {
    const r = await nominatim({ q: `${city}, Belgique` });
    if (r && inCity(r.hit, city)) return { lat: r.lat, lng: r.lng, precision: 'c' };
  }
  return null;
}

const data = SRC.startsWith('http') ? await (await fetch(SRC)).json() : JSON.parse(fs.readFileSync(SRC, 'utf8'));
const shared = sharedCodes(data);
const venues = new Map();
for (const p of data.provinces) {
  for (const [code, v] of Object.entries(p.venues ?? {})) {
    const key = geoKey(code, v.city, shared);
    // Une même salle dans deux provinces : on garde la version qui a l'adresse.
    if (!venues.has(key) || (v.street && !venues.get(key).v.street)) venues.set(key, { code, v });
  }
}
const geo = loadGeo();
// À placer : les salles sans position, et celles placées seulement par leur nom ou au centre de la commune dont le
// robot a lu l'adresse depuis (une seule nouvelle tentative par salle : t = 1 dans le cache).
const again = (key, v) => !!geo[key] && geo[key].precision !== 'a' && !geo[key].t && !!v.street;
const todo = [...venues].filter(([key, { v }]) => !geo[key] || again(key, v));
console.log(`${venues.size} salles, ${todo.length} à placer (dont ${todo.filter(([key, { v }]) => again(key, v)).length} à replacer par leur adresse)`);
const stats = { a: 0, s: 0, c: 0, none: 0, kept: 0 };
const save = () => {
  const sorted = Object.fromEntries(Object.keys(geo).sort().map((k) => [k, geo[k]]));
  fs.writeFileSync(GEO_FILE, JSON.stringify(sorted).replace(/},"/g, '},\n"') + '\n');
};
for (const [key, { code, v }] of todo) {
  const had = geo[key];
  const g = await locate(code, v, !!had);
  if (g) {
    geo[key] = g;
    stats[g.precision]++;
    save();
  } else if (had) {
    // Adresse introuvable : la position d'avant reste, et on ne redemande plus.
    geo[key] = { ...had, t: 1 };
    stats.kept++;
    save();
  } else stats.none++;
  console.log(`${key.padEnd(5)} ${g ? g.precision : had ? `${had.precision} (gardée)` : '—'}  ${v.name ?? ''}, ${v.city ?? ''}`);
}
console.log(`Terminé : ${stats.a} par adresse, ${stats.s} par nom de salle, ${stats.c} au centre de la commune, ${stats.kept} gardées telles quelles, ${stats.none} non placées`);
