/**
 * Positions des salles (pour la carte de l'app).
 * Le cache data/salles-geo.json est rempli une fois par scripts/geocode.mjs (OpenStreetMap / Nominatim),
 * puis recopié dans donnees.json à chaque passage : aucune requête de géocodage pendant le relevé.
 * Deux villes portent parfois le même code de salle (FLOR, JEME) : leur clé est alors « CODE@ville ».
 *   geo: [latitude, longitude, précision] — précision : 'a' adresse, 's' salle trouvée par son nom, 'c' centre de la commune.
 */
import fs from 'node:fs';

export const GEO_FILE = new URL('../data/salles-geo.json', import.meta.url);

const slug = (s) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** Codes de salle portés par deux villes différentes selon la province (FLOR : Florenville et Florennes). */
export function sharedCodes(data) {
  const cities = new Map();
  for (const p of data?.provinces ?? []) {
    for (const [code, v] of Object.entries(p.venues ?? {})) if (v?.city) cities.set(code, (cities.get(code) ?? new Set()).add(slug(v.city)));
  }
  return new Set([...cities].filter(([, c]) => c.size > 1).map(([code]) => code));
}

/** Clé du cache : le code de la salle, suivi de sa ville quand deux villes portent le même code (« FLOR@florennes »). */
export const geoKey = (code, city, shared) => (shared.has(code) ? `${code}@${slug(city)}` : code);

export function loadGeo(file = GEO_FILE) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

const PRECISION = { a: 0, s: 1, c: 2 };
const placedAt = (g) => !!g && Number.isFinite(g.lat) && Number.isFinite(g.lng);

/**
 * Ajoute geo aux salles connues du cache (ne modifie que les salles, renvoie le nombre de salles placées).
 * Salle réunie avec une autre (va : ancien code → code gardé, src/bfl.mjs) : la position trouvée sous l'ancien code
 * vaut pour la salle gardée, tant que le cache n'en a pas d'aussi précise sous son propre code.
 */
export function applyGeo(data, geo) {
  let placed = 0;
  const shared = sharedCodes(data);
  for (const p of data?.provinces ?? []) {
    const old = new Map();
    for (const [from, to] of Object.entries(p.va ?? {})) old.set(to, [...(old.get(to) ?? []), from]);
    for (const [code, v] of Object.entries(p.venues ?? {})) {
      const found = [geo[geoKey(code, v.city, shared)], ...(old.get(code) ?? []).map((c) => geo[c])].filter(placedAt);
      const g = found.sort((a, b) => (PRECISION[a.precision] ?? 3) - (PRECISION[b.precision] ?? 3))[0];
      if (g) {
        v.geo = [Math.round(g.lat * 1e5) / 1e5, Math.round(g.lng * 1e5) / 1e5, g.precision];
        placed++;
      } else if (shared.has(code)) {
        // Code partagé par deux villes et pas encore placé pour celle-ci : surtout pas la position de l'autre ville.
        delete v.geo;
      }
    }
  }
  return placed;
}
