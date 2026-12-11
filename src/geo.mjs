/**
 * Positions des salles (pour la carte de l'app).
 * Le cache data/salles-geo.json est rempli une fois par scripts/geocode.mjs (OpenStreetMap / Nominatim),
 * puis recopié dans donnees.json à chaque passage : aucune requête de géocodage pendant le relevé.
 *   geo: [latitude, longitude, précision] — précision : 'a' adresse, 's' salle trouvée par son nom, 'c' centre de la commune.
 */
import fs from 'node:fs';

export const GEO_FILE = new URL('../data/salles-geo.json', import.meta.url);

export function loadGeo(file = GEO_FILE) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

/** Ajoute geo aux salles connues du cache (ne modifie que les salles, renvoie le nombre de salles placées). */
export function applyGeo(data, geo) {
  let placed = 0;
  for (const p of data?.provinces ?? []) {
    for (const [code, v] of Object.entries(p.venues ?? {})) {
      const g = geo[code];
      if (g && Number.isFinite(g.lat) && Number.isFinite(g.lng)) {
        v.geo = [Math.round(g.lat * 1e5) / 1e5, Math.round(g.lng * 1e5) / 1e5, g.precision];
        placed++;
      }
    }
  }
  return placed;
}
