/**
 * Joueurs qui ont demandé à ne pas apparaître (droit d'opposition, voir site/confidentialite.html).
 * La liste vient du secret GitHub JOUEURS_CACHES, jamais de ce dépôt (public) : une ligne par joueur,
 * « S. Nom » ou « S. Nom | morceau du nom de l'équipe » (pour ne pas cacher un homonyme).
 * Appliqué juste avant la publication, à toutes les séries et au relevé des cartes jaunes de la LFFS.
 * Le journal ne donne que des nombres.
 */
import { baseName } from './noms.mjs';

export const HIDDEN = 'Joueur masqué';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

export function parseHidden(text) {
  return String(text ?? '').split(/\r?\n/).map((l) => l.split('|')).map(([name, team]) => ({ name: norm(name), team: norm(team) })).filter((x) => x.name);
}

/**
 * Deux frères dans la même équipe s'affichent « Jo. Geens » et « Ja. Geens » (src/noms.mjs). Dans le doute, on cache :
 * « J. Geens » dans la liste cache les deux ; « Jo. Geens » cache ce joueur et un « J. Geens » resté ambigu, pas son frère.
 */
const sameName = (wanted, name) => {
  const k = norm(name);
  const base = norm(baseName(name));
  const listBase = norm(baseName(wanted));
  return wanted === k || (base === listBase && (wanted === listBase || k === base));
};

/** Cache les joueurs de la liste dans `data` (modifié sur place). Renvoie le nombre d'endroits touchés. */
export function hidePlayers(data, list) {
  if (!list.length) return 0;
  let n = 0;
  for (const p of data?.provinces ?? []) {
    const teamName = (id) => { const t = p.teams?.[String(id)]; return norm(`${t?.name ?? ''} ${t?.short ?? ''}`); };
    const match = (name, teams) => { return list.some((x) => sameName(x.name, name) && (!x.team || teams.some((t) => t.includes(x.team)))); };
    // Registre des homonymes : un nom caché n'y reste pas non plus (il est réappris, puis caché, si la fiche est relue).
    for (const [id, t] of Object.entries(p.twins?.t ?? {})) {
      for (const [base, labels] of Object.entries(t)) if (match(base, [teamName(id)]) || labels.some((l) => match(l, [teamName(id)]))) delete t[base];
    }
    for (const s of p.series ?? []) {
      for (const g of s.games ?? []) {
        const team = (side) => [teamName(side === 1 ? g.away : g.home)];
        for (const e of [...(g.goals ?? []), ...(g.cards ?? [])]) if (match(e[2], team(e[1]))) { e[2] = HIDDEN; n++; }
        if (g.lineup) {
          const kept = g.lineup.filter((e) => !match(e[1], team(e[0])));
          n += g.lineup.length - kept.length;
          g.lineup = kept;
        }
      }
      // Classements : la ligne disparaît (aussi celle, anonyme, calculée à partir de buts déjà masqués).
      const keep = (name, ids, names) => name !== HIDDEN && !match(name, [...(ids ?? []).map(teamName), ...(names ?? []).map(norm)]);
      for (const [table, at] of [[s.scorers, 1], [s.cards, 0]]) {
        if (!table?.rows) continue;
        const kept = table.rows.filter((r) => keep(r[at], r[at + 1], r[at + 2]));
        n += table.rows.length - kept.length;
        table.rows = kept;
      }
    }
  }
  // Relevé des cartes jaunes de la LFFS : rangé par club, le nom du club sert à ne pas cacher un homonyme.
  for (const y of Object.values(data?.yellow?.provinces ?? {})) {
    const kept = (y.rows ?? []).filter((r) => !list.some((x) => sameName(x.name, r[0]) && (!x.team || norm(y.clubs?.[r[1]]).includes(x.team))));
    n += (y.rows ?? []).length - kept.length;
    y.rows = kept;
  }
  return n;
}
