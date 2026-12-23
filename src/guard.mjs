/**
 * Gardien des données : repère les anomalies dans les données publiées
 * (feuilles de match qui ne collent pas au score, buts en double, minutes impossibles, matchs joués sans score).
 * Ne modifie rien : il produit une liste et le texte du ticket GitHub (voir src/guard-cli.mjs).
 * Le ticket est public : jamais de nom de joueur, ni dans le texte ni dans les clés (un joueur peut demander son retrait).
 * La relecture des feuilles anormales est faite par src/bfl.mjs (RECHECK_DAYS).
 */

import { SETTINGS_SEASON, staleSettings } from './season.mjs';

/** Durée pendant laquelle une anomalie est suivie (et la feuille relue chaque jour). */
export const GUARD_DAYS = 14;
/** Un match terminé depuis plus de ce délai sans score est signalé. */
export const NO_SCORE_HOURS = 36;

const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;

/** Buts par équipe d'une feuille [minute, côté (0 visité, 1 visiteur), nom, contre son camp]. */
export function sheetCount(goals) {
  const n = [0, 0];
  for (const [, side, , own] of goals) n[own ? 1 - side : side]++;
  return n;
}

/**
 * Anomalies des données. Chaque entrée : { key, kind, province, series, date, home, away, score, detail }.
 * kind : 'trop-de-buts' (feuille avec plus de buts que le score), 'double' (même but deux fois),
 *        'minute' (minute impossible), 'sans-score' (match joué depuis plus de 36 h sans score).
 * Les feuilles incomplètes (moins de buts que le score) sont seulement comptées : c'est fréquent et sans erreur affichée.
 */
export function findAnomalies(data, now = new Date().toISOString()) {
  const list = [];
  const incomplete = {};
  const old = {};
  const today = String(now).slice(0, 10);
  for (const p of data?.provinces ?? []) {
    const team = (id) => p.teams?.[id]?.name ?? String(id);
    for (const s of p.series ?? []) {
      for (const g of s.games ?? []) {
        if (!g.date) continue;
        const age = days(g.date, today);
        const base = { province: p.id, series: s.name ?? s.short ?? '', date: g.date, home: team(g.home), away: team(g.away), score: g.hs != null ? `${g.hs}-${g.as}` : null };
        // Match joué sans score (statut « prévu », date et heure passées depuis plus de 36 h).
        if (g.status === 'prevu' && g.hs == null && age <= GUARD_DAYS) {
          const start = Date.parse(`${g.date}T${g.time ?? '20:00'}:00Z`);
          if ((Date.parse(now) - start) / 3600000 > NO_SCORE_HOURS) list.push({ ...base, key: `${p.id}:${g.id}:sans-score`, kind: 'sans-score', detail: 'joué depuis plus de 36 h, toujours sans score' });
        }
        if (!Array.isArray(g.goals) || g.hs == null || g.status === 'forfait') continue;
        const [h, a] = sheetCount(g.goals);
        if (h > g.hs || a > g.as) {
          if (age <= GUARD_DAYS) list.push({ ...base, key: `${p.id}:${g.id}:trop-de-buts`, kind: 'trop-de-buts', detail: `la feuille compte ${h}-${a} pour un score de ${g.hs}-${g.as}` });
          else old[p.id] = (old[p.id] ?? 0) + 1;
        } else if (h < g.hs || a < g.as) {
          incomplete[p.id] = (incomplete[p.id] ?? 0) + 1;
        }
        if (age > GUARD_DAYS) continue;
        const seen = new Set();
        for (const [minute, side, name] of g.goals) {
          const k = `${minute}|${side}|${name}`;
          const pub = `${minute}|${side}`;
          const club = side === 1 ? base.away : base.home;
          if (minute != null && seen.has(k)) list.push({ ...base, key: `${p.id}:${g.id}:double:${pub}`, kind: 'double', detail: `un même but de ${club} noté deux fois à la ${minute}e minute` });
          seen.add(k);
          if (minute != null && (minute < 0 || minute > 50)) list.push({ ...base, key: `${p.id}:${g.id}:minute:${pub}`, kind: 'minute', detail: `un but de ${club} à la ${minute}e minute` });
        }
      }
    }
  }
  list.sort((x, y) => y.date.localeCompare(x.date) || x.key.localeCompare(y.key));
  return { list, incomplete, old, todo: seasonTodo(data, now) };
}

/**
 * Réglages de saison dépassés (src/season.mjs) : une ligne « à faire » dans le ticket, sans rapport avec un match.
 * Elle reste tant que les réglages ne sont pas refaits pour la nouvelle saison.
 */
export function seasonTodo(data, now = new Date().toISOString()) {
  const season = staleSettings(data, now);
  if (!season) return [];
  return [{
    key: `reglages:saison:${season}`,
    text: `**Nouvelle saison ${season}** : les réglages relevés à la main datent de ${SETTINGS_SEASON} (numéros des séries nationales, flamandes et de la coupe, salles de Division 1, page de l'Interprovinciale, zones du classement dans l'app). Tant qu'ils ne sont pas refaits, la Nationale et la Flandre de la nouvelle saison n'ont ni score en direct, ni buts, ni cartons. La liste complète est en tête de src/season.mjs.`,
  }];
}

const PROVINCE = { nat: 'Nationale', vl: 'Flandre', bbw: 'Bruxelles-Brabant wallon', hainaut: 'Hainaut', liege: 'Liège', luxembourg: 'Luxembourg', namur: 'Namur', ip: 'Interprovinciale' };
const KIND = { 'trop-de-buts': 'Feuille avec trop de buts', double: 'But noté deux fois', minute: 'Minute impossible', 'sans-score': 'Match sans score' };
const dmy = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const line = (x) => `- **${KIND[x.kind]}** · ${PROVINCE[x.province] ?? x.province} ${x.series} · ${dmy(x.date)} · ${x.home} ${x.score ?? '–'} ${x.away} : ${x.detail}`;

/** Marqueur caché dans le ticket : clés des anomalies déjà signalées. */
const MARK = /<!-- gardien:(.*?) -->/s;
/** Ancienne clé (jusqu'au 22/12/2026) : elle finissait par le nom du buteur. */
const NAMED = /^(.*:(?:double|minute):-?\d+\|\d)\|.*$/;
export const keysOf = (body) => {
  const m = MARK.exec(body ?? '');
  return new Set(m ? m[1].split(',').filter(Boolean).map((k) => k.replace(NAMED, '$1')) : []);
};
/** Le ticket contient encore d'anciennes clés avec un nom : il doit être réécrit, même sans rien de nouveau. */
export const hasNames = (body) => (MARK.exec(body ?? '')?.[1] ?? '').split(',').some((k) => NAMED.test(k));

/** Texte complet du ticket (liste à jour). */
export function issueBody({ list, incomplete, old, todo = [] }, now) {
  const out = [
    `Liste tenue à jour par le gardien du robot (dernier contrôle : ${String(now).slice(0, 16).replace('T', ' ')} UTC).`,
    '',
    `Le robot relit chaque jour, pendant ${GUARD_DAYS} jours, les feuilles de match qui ne collent pas au score : si la RBFA les corrige, elles disparaissent d'ici.`,
    '',
  ];
  if (todo.length) out.push(`### À faire (${todo.length})`, '', ...todo.map((t) => `- ${t.text}`), '');
  if (list.length) out.push(`### À vérifier (${list.length})`, '', ...list.map(line), '');
  else out.push('Aucune anomalie à vérifier.', '');
  const inc = Object.entries(incomplete).map(([p, n]) => `${PROVINCE[p] ?? p} ${n}`);
  if (inc.length) out.push(`Pour information, feuilles incomplètes (moins de buteurs que de buts, l'app l'indique) : ${inc.join(', ')}.`);
  const o = Object.entries(old).map(([p, n]) => `${PROVINCE[p] ?? p} ${n}`);
  if (o.length) out.push(`Feuilles avec trop de buts, de plus de ${GUARD_DAYS} jours (plus relues) : ${o.join(', ')}.`);
  out.push('', `<!-- gardien:${[...todo, ...list].map((x) => x.key).join(',')} -->`);
  return out.join('\n');
}

/**
 * Que faire du ticket : { action: 'rien' | 'creer' | 'mettre-a-jour' | 'fermer', comment?, body? }.
 * Un commentaire (qui envoie une notification) seulement pour les nouvelles anomalies.
 */
export function plan(found, openIssue, now) {
  const body = issueBody(found, now);
  const todo = found.todo ?? [];
  const all = [...todo, ...found.list];
  if (!all.length) return openIssue ? { action: 'fermer', comment: 'Tout est réglé : plus aucune anomalie à vérifier.' } : { action: 'rien' };
  if (!openIssue) return { action: 'creer', body };
  const before = keysOf(openIssue.body);
  const fresh = found.list.filter((x) => !before.has(x.key));
  const freshTodo = todo.filter((x) => !before.has(x.key));
  const gone = [...before].filter((k) => !all.some((x) => x.key === k)).length;
  if (!fresh.length && !freshTodo.length && !gone && !hasNames(openIssue.body)) return { action: 'rien' };
  const parts = [];
  if (freshTodo.length) parts.push('À faire :', '', ...freshTodo.map((t) => `- ${t.text}`), '');
  if (fresh.length) parts.push(`Nouvelles anomalies (${fresh.length}) :`, '', ...fresh.map(line));
  if (gone) parts.push('', `${gone} anomalie(s) réglée(s) depuis le dernier contrôle.`);
  return { action: 'mettre-a-jour', body, comment: fresh.length || freshTodo.length ? parts.join('\n') : null };
}
