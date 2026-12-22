/**
 * Nationale et Flandre : le numéro d'un match est tiré de sa date (fichiers de la RBFA et de Voetbal Vlaanderen).
 * Un match déplacé, ou remis puis reprogrammé, devenait donc « un autre match » : aucune notification, et ce qui
 * était rattaché à l'ancien numéro (notification reçue, lien partagé) ne menait plus nulle part.
 *
 * Ici, le match garde le numéro déjà publié : dans une série, une affiche (équipe qui reçoit, équipe visiteuse)
 * ne se joue qu'une fois. Un match nouveau qui porte la même affiche qu'un match publié disparu est ce match-là.
 * À appeler juste après la lecture des fichiers, avant tout ce qui retrouve un match par son numéro.
 */
const byDate = (a, b) => `${a.date ?? ''} ${a.time ?? ''}`.localeCompare(`${b.date ?? ''} ${b.time ?? ''}`);

/** fresh : province lue à l'instant (modifiée sur place) ; prev : la même province, déjà publiée. Renvoie le nombre de matchs repris. */
export function keepMatchIds(fresh, prev) {
  if (!fresh?.series?.length || !prev?.series?.length) return 0;
  // Équipes reliées (src/link.mjs) : la version publiée porte le numéro gardé, la lecture du jour pas encore.
  const real = (id) => prev.aliases?.[id] ?? id;
  const fixture = (g) => (g.home == null || g.away == null ? null : `${real(g.home)}|${real(g.away)}`);
  let n = 0;
  for (const s of fresh.series) {
    const o = prev.series.find((x) => x.id === s.id);
    if (!o?.games?.length) continue;
    const now = new Set(s.games.map((g) => g.id));
    const before = new Set(o.games.map((g) => g.id));
    const group = (games, known) => {
      const out = new Map();
      for (const g of games) {
        const k = fixture(g);
        if (k && !known.has(g.id)) out.set(k, [...(out.get(k) ?? []), g]);
      }
      return out;
    };
    const gone = group(o.games, now);
    for (const [k, list] of group(s.games, before)) {
      const old = (gone.get(k) ?? []).sort(byDate);
      list.sort(byDate);
      for (let i = 0; i < Math.min(old.length, list.length); i++) {
        const g = list[i];
        const key = fresh.keys?.get(g.id);
        if (key) {
          fresh.keys.delete(g.id);
          fresh.keys.set(old[i].id, key);
        }
        g.id = old[i].id;
        n++;
      }
    }
  }
  return n;
}
