/**
 * Une même équipe porte parfois deux numéros :
 *   - en Hainaut surtout, le numéro de la coupe n'est pas celui du championnat ;
 *   - en Flandre, les U15 et U17 reçoivent un nouveau numéro pour la 2e phase (janvier).
 * Celui qui suit l'équipe dans l'app ne verrait alors qu'une partie de ses matchs, et plus aucune notification
 * pour les autres. Ici, on garde UN numéro par équipe (celui du championnat, ou de la 1re phase) et on l'écrit
 * partout ; l'autre numéro est publié dans `aliases` (numéro abandonné → numéro gardé) pour que l'app et les
 * notifications retrouvent ceux qui le suivaient.
 *
 * Deux équipes ne sont reliées que si c'est sûr : même nom court (ou même nom), même catégorie d'âge, et un seul
 * candidat de chaque côté. Dans le doute, rien n'est relié. Le calcul repart des données à chaque relevé :
 * il donne toujours le même résultat pour les mêmes données.
 */

const norm = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

/** Catégorie d'âge d'une série d'après son nom. « équipes premières » ne veut pas dire « préminimes ». */
export function ageGroup(name) {
  const n = String(name ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/veteran|\bvet/.test(n)) return 'vet';
  if (/dame|\bdam/.test(n)) return 'dames';
  const u = /\bu(\d\d)\b/.exec(n);
  if (u) return `u${u[1]}`;
  if (/diablotin|\bdia[a-c0-9]*\b/.test(n)) return 'dia';
  if (/pre-?minim|\bprem?[a-c0-9]?\b/.test(n)) return 'prem';
  if (/minime|\bmin[a-c0-9]*\b/.test(n)) return 'min';
  if (/cadet|\bcad[a-c0-9]*\b/.test(n)) return 'cad';
  if (/scolaire|\bsco[a-c0-9]*\b/.test(n)) return 'sco';
  if (/espoir|jeune/.test(n)) return 'jeunes';
  return 'sen';
}

const isPhase2 = (s) => /2e phase|2de fase|phase 2/i.test(`${s?.name ?? ''} ${s?.short ?? ''}`);

const teamsOf = (s) => {
  const ids = new Set();
  for (const g of s.games ?? []) for (const id of [g.home, g.away]) if (id != null) ids.add(id);
  for (const r of s.ranking ?? []) if (r.teamId != null) ids.add(r.teamId);
  return ids;
};

/** Catégorie d'âge d'une coupe : celle de la majorité de ses équipes déjà connues en championnat, sinon celle de son nom. */
function cupAge(s, champAge) {
  const count = new Map();
  let n = 0;
  for (const id of teamsOf(s)) {
    const a = champAge.get(id);
    if (!a) continue;
    count.set(a, (count.get(a) ?? 0) + 1);
    n++;
  }
  const [top] = [...count].sort((x, y) => y[1] - x[1]);
  return n >= 3 && top[1] / n >= 0.6 ? top[0] : ageGroup(s.name ?? s.short);
}

/** Liens sûrs d'une province : Map(numéro abandonné → numéro gardé). */
export function findLinks(p) {
  const links = new Map();
  const name = (id) => norm(p.teams?.[id]?.name);
  const short = (id) => norm(p.teams?.[id]?.short ?? p.teams?.[id]?.name);
  const series = p.series ?? [];
  const champs = series.filter((s) => s.kind !== 'coupe');

  // 1. Deuxième phase : même nom (ou « X A » devenu « X ») dans la même catégorie d'âge.
  const first = champs.filter((s) => !isPhase2(s));
  const firstIds = new Set(first.flatMap((s) => [...teamsOf(s)]));
  const byAge = new Map(); // âge → numéros de la 1re phase
  for (const s of first) {
    const a = ageGroup(s.name ?? s.short);
    if (!byAge.has(a)) byAge.set(a, new Set());
    for (const id of teamsOf(s)) byAge.get(a).add(id);
  }
  const wanted = new Map(); // numéro gardé → numéros qui le réclament (deux = doute, rien n'est relié)
  const ask = (alias, keep) => wanted.set(keep, [...(wanted.get(keep) ?? []), alias]);
  for (const s of champs.filter(isPhase2)) {
    const pool = [...(byAge.get(ageGroup(s.name ?? s.short)) ?? [])];
    const here = [...teamsOf(s)].filter((id) => !firstIds.has(id));
    for (const id of here) {
      const n = name(id);
      if (!n) continue;
      let c = pool.filter((x) => name(x) === n);
      if (!c.length) {
        // « FT Galaxy-Aalst A » en 1re phase, « FT Galaxy-Aalst » en 2e : seulement si le club n'a qu'une équipe de chaque côté.
        const near = pool.filter((x) => name(x).startsWith(n));
        const mine = here.filter((x) => name(x).startsWith(n));
        if (near.length === 1 && mine.length === 1 && name(near[0]) === `${n}a`) c = near;
      }
      if (c.length === 1) ask(id, c[0]);
    }
  }

  // 2. Coupe : même nom court (ou même nom) qu'une seule équipe de championnat de la même catégorie d'âge.
  const champAge = new Map();
  for (const s of champs) for (const id of teamsOf(s)) if (!champAge.has(id)) champAge.set(id, ageGroup(s.name ?? s.short));
  const cups = series.filter((s) => s.kind === 'coupe');
  const ages = new Map(); // équipe de coupe seulement → catégories d'âge de ses coupes
  for (const s of cups) {
    const a = cupAge(s, champAge);
    for (const id of teamsOf(s)) if (!champAge.has(id)) ages.set(id, (ages.get(id) ?? new Set()).add(a));
  }
  for (const [id, set] of ages) {
    if (set.size !== 1) continue;
    const [a] = set;
    const pool = [...champAge].filter(([, x]) => x === a).map(([x]) => x);
    let c = pool.filter((x) => short(x) === short(id) || name(x) === name(id) || short(x) === name(id));
    if (c.length > 1) c = c.filter((x) => name(x) === name(id));
    if (c.length !== 1) continue;
    // L'équipe de championnat joue déjà cette coupe sous son propre numéro : celle-ci est une autre équipe du club.
    if (cups.some((s) => teamsOf(s).has(id) && teamsOf(s).has(c[0]))) continue;
    ask(id, c[0]);
  }

  for (const [keep, list] of wanted) if (list.length === 1 && list[0] !== keep) links.set(list[0], keep);
  // Pas de chaîne : un numéro gardé n'est pas lui-même abandonné.
  for (const [alias, keep] of [...links]) if (links.has(keep)) links.delete(alias);
  return links;
}

const swap = (links, id) => (id != null && links.has(id) ? links.get(id) : id);

/** Écrit le numéro gardé partout dans la province. */
function rewrite(p, links) {
  for (const s of p.series ?? []) {
    for (const g of s.games ?? []) {
      g.home = swap(links, g.home);
      g.away = swap(links, g.away);
    }
    for (const r of s.ranking ?? []) r.teamId = swap(links, r.teamId);
    for (const row of s.scorers?.rows ?? []) if (Array.isArray(row[2])) row[2] = row[2].map((id) => swap(links, id));
    for (const row of s.cards?.rows ?? []) if (Array.isArray(row[1])) row[1] = row[1].map((id) => swap(links, id));
    for (const row of s.cards?.teams ?? []) row[0] = swap(links, row[0]);
  }
  for (const alias of links.keys()) delete p.teams?.[alias];
}

/**
 * Relie les numéros d'une même équipe dans toutes les provinces de data (modifiée sur place).
 * Les liens déjà publiés (previous) sont gardés tant que le numéro abandonné n'est pas redevenu une équipe à part.
 * Renvoie { [province]: nombre de liens trouvés à ce relevé }.
 */
export function linkTeams(data, previous = null) {
  const report = {};
  const before = new Map((previous?.provinces ?? []).map((p) => [p.id, p.aliases ?? {}]));
  for (const p of data?.provinces ?? []) {
    const links = findLinks(p);
    if (links.size) rewrite(p, links);
    const aliases = {};
    for (const [alias, keep] of Object.entries(before.get(p.id) ?? {})) {
      if (!p.teams?.[alias] && p.teams?.[keep]) aliases[alias] = keep;
    }
    for (const [alias, keep] of links) aliases[alias] = keep;
    if (Object.keys(aliases).length) p.aliases = aliases;
    else delete p.aliases;
    if (links.size) report[p.id] = links.size;
  }
  return report;
}

/** Map(numéro gardé → numéros abandonnés) de toutes les provinces : pour prévenir aussi ceux qui suivent l'ancien numéro. */
export function aliasIndex(data) {
  const out = new Map();
  for (const p of data?.provinces ?? []) {
    for (const [alias, keep] of Object.entries(p.aliases ?? {})) out.set(Number(keep), [...(out.get(Number(keep)) ?? []), Number(alias)]);
  }
  return out;
}
