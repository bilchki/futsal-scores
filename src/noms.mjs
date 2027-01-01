/**
 * Deux joueurs de la même équipe avec la même initiale et le même nom (des frères) : « J. Geens » ne suffit plus.
 * Ils gardent juste assez de lettres du prénom pour ne pas être confondus : « Jo. Geens » et « Ja. Geens ».
 * Tous les autres joueurs restent « J. Nom ».
 *
 * Le registre (publié dans la province, champ « twins ») ne contient que ces noms affichés, jamais un prénom entier :
 *   { v: version, t: { [équipe]: { 'J. Geens': ['Ja. Geens', 'Jo. Geens'] } } }
 * Il garde le même nom au même joueur d'un match à l'autre, même quand un seul des deux frères joue.
 */
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const plain = (s) => clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** « Rafael », « Sanna Morais De Assis » → « R. Sanna Morais De Assis ». */
export function shortName(first, last) {
  const l = clean(last);
  const f = clean(first);
  if (!l) return f || null;
  return f ? `${f[0].toUpperCase()}. ${l}` : l;
}

/** Nom court d'un nom du registre : « Jo. Geens » (ou « Jo Geens », prénom entier) → « J. Geens ». */
const key = (first, last) => plain(shortName(first, last));

/** « JOHAN », 3 → « Joh. Geens ». */
const label = (first, n, last) => {
  const f = clean(first);
  const t = f === f.toUpperCase() ? f.toLowerCase() : f;
  return `${t[0].toUpperCase()}${t.slice(1, n).trimEnd()}. ${clean(last)}`;
};

/**
 * Homonymes d'une fiche : [[côté, nom court, [prénoms]]]. Deux lignes au même numéro de maillot sont la même
 * personne écrite deux fois ; un prénom écrit avec ou sans accent aussi.
 */
export function namesakes(detail) {
  const groups = new Map();
  for (const row of [...(detail?.lineup ?? []), ...(detail?.substitutes ?? [])]) {
    for (const [side, p] of [[0, row?.home], [1, row?.away]]) {
      if (!clean(p?.firstName) || !clean(p?.lastName)) continue;
      const k = `${side}|${key(p.firstName, p.lastName)}`;
      const g = groups.get(k) ?? { side, last: clean(p.lastName), people: [] };
      const shirt = Number.parseInt(p.shirtNumber, 10);
      const same = g.people.some((x) => plain(x.first) === plain(p.firstName) || (Number.isFinite(shirt) && x.shirt === shirt));
      if (!same) g.people.push({ first: clean(p.firstName), shirt });
      groups.set(k, g);
    }
  }
  return [...groups.values()].filter((g) => g.people.length > 1).map((g) => [g.side, g.last, g.people.map((x) => x.first)]);
}

/** Registre de la province, repris du passage précédent. */
export const registry = (prev) => ({ v: prev?.v ?? 0, t: JSON.parse(JSON.stringify(prev?.t ?? {})) });

const entry = (reg, team, first, last) => {
  const all = reg?.t?.[String(team)];
  if (!all) return null;
  const k = key(first, last);
  const base = Object.keys(all).find((x) => plain(x) === k);
  return base ? { base, labels: all[base] } : null;
};
/** Début de prénom d'un nom du registre : « Jo. Geens » → « jo ». */
const prefix = (name, last) => plain(name.slice(0, name.length - clean(last).length - 2));

/** Nom connu de ce joueur dans le registre, ou null. Le plus précis gagne (« Joh. » avant « Jo. »). */
const known = (e, first, last) => {
  const f = plain(first);
  return e.labels.filter((l) => f.startsWith(prefix(l, last))).sort((a, b) => b.length - a.length)[0] ?? null;
};

/** Ajoute les homonymes d'une fiche. Un nom déjà donné n'est changé que s'il ne distingue plus les joueurs. */
export function learn(reg, team, last, firsts) {
  const e = entry(reg, team, firsts[0], last) ?? { base: shortName(firsts[0], last), labels: [] };
  const names = firsts.map((f) => known(e, f, last));
  const ok = names.map((n) => n && names.filter((x) => x === n).length === 1);
  if (ok.every(Boolean)) return false;
  // Le nom partagé par deux joueurs de la fiche disparaît ; les autres restent.
  const labels = e.labels.filter((l) => !names.some((n, i) => n === l && !ok[i]));
  firsts.forEach((f, i) => {
    if (ok[i]) return;
    const others = [...firsts.filter((x) => x !== f).map(plain), ...e.labels.filter((l) => labels.includes(l)).map((l) => prefix(l, last))];
    let n = 1;
    while (n < clean(f).length && others.some((o) => o.startsWith(plain(clean(f).slice(0, n))))) n++;
    labels.push(label(f, n, last));
  });
  reg.t[String(team)] = { ...reg.t[String(team)], [e.base]: [...new Set(labels)].sort((a, b) => a.localeCompare(b, 'fr')) };
  reg.v++;
  return true;
}

/** Nom affiché d'un joueur : « J. Geens », ou « Jo. Geens » s'il a un homonyme dans son équipe. */
export function nameIn(reg, team, first, last) {
  const e = entry(reg, team, first, last);
  return (e && clean(first) && known(e, first, last)) || shortName(first, last);
}

/** La fiche porte encore un nom qui ne dit pas lequel des homonymes a joué. */
export function unclear(reg, game, teamId = (g, side) => (side === 1 ? g.away : g.home)) {
  const bad = (side, name) => {
    const all = reg.t[String(teamId(game, side))];
    if (!all || typeof name !== 'string') return false;
    return Object.entries(all).some(([base, labels]) => !labels.includes(name) && (plain(name) === plain(base) || plain(baseName(name)) === plain(base)));
  };
  return [...(game.goals ?? []), ...(game.cards ?? [])].some((x) => bad(x[1], x[2])) || (game.lineup ?? []).some((x) => bad(x[0], x[1]));
}

/** « Jo. Geens » → « J. Geens » (les autres noms ne changent pas). */
export const baseName = (name) => String(name ?? '').replace(/^(\p{L})[\p{L}'’ -]*\. /u, '$1. ');
