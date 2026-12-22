/**
 * Agendas par équipe (format iCalendar, .ics) : on s'y abonne une fois depuis l'agenda du téléphone
 * (iPhone, Google Agenda…) et les matchs se mettent à jour tout seuls après chaque relevé.
 * Contenu : uniquement des informations publiques déjà présentes dans donnees.json.
 */
import { expandProvince } from './compact.mjs';

const MATCH_MINUTES = 90;
const PRODID = '-//futsal-scores//Agenda equipe//FR';

/** « 2026-12-12 » + « 20:30 » heure de Bruxelles → instant UTC. */
export function brusselsToUtc(date, time) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const offsetAt = (t) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        .formatToParts(new Date(t))
        .map((x) => [x.type, x.value]),
    );
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  let t = wall - offsetAt(wall);
  t = wall - offsetAt(t);
  return new Date(t);
}

const stamp = (dt) => dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const dayStamp = (date) => date.replace(/-/g, '');
const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([;,])/g, '\\$1');

/** Coupe les lignes à 75 octets (RFC 5545), sans couper un caractère UTF-8. */
export function fold(line) {
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

function nextDay(date) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function event(g, serie, dtstamp) {
  const home = g.home.name ?? 'À déterminer';
  const away = g.away.name ?? 'À déterminer';
  const scored = (g.status === 'joue' || g.status === 'forfait') && g.homeScore != null && g.awayScore != null;
  const title = `${g.status === 'remis' ? 'REMIS — ' : ''}${home} ${scored ? `${g.homeScore}–${g.awayScore}` : '–'} ${away}${g.status === 'forfait' ? ' (forfait)' : ''}`;
  const lines = ['BEGIN:VEVENT', `UID:${g.id}@futsal-scores`, `DTSTAMP:${dtstamp}`];
  if (g.time) {
    const start = brusselsToUtc(g.date, g.time);
    lines.push(`DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + MATCH_MINUTES * 60000))}`);
  } else {
    lines.push(`DTSTART;VALUE=DATE:${dayStamp(g.date)}`, `DTEND;VALUE=DATE:${dayStamp(nextDay(g.date))}`);
  }
  lines.push(`SUMMARY:${esc(title)}`);
  if (g.venue?.name) lines.push(`LOCATION:${esc([g.venue.name, g.venue.city].filter(Boolean).join(', '))}`);
  const desc = [
    `${serie.competition ?? ''}${serie.name ? ` — ${serie.name}` : ''}`.trim(),
    g.ref ? `Match ${g.ref}` : '',
    g.status === 'remis' ? 'Match remis : nouvelle date à confirmer.' : '',
    !g.time ? 'Heure à confirmer.' : '',
    'Source : lffs.eu (relevé automatique). Futsal Score est une application indépendante, non affiliée à la LFFS.',
  ].filter(Boolean);
  lines.push(`DESCRIPTION:${esc(desc.join('\n'))}`);
  if (g.status === 'remis') lines.push('STATUS:CANCELLED');
  lines.push('TRANSP:OPAQUE', 'END:VEVENT');
  return lines;
}

/** Renvoie Map(« <idÉquipe>.ics » → contenu) pour toutes les équipes de toutes les provinces. */
export function buildCalendars(data) {
  const byTeam = new Map(); // id → { name, events: Map(gameId → lines) }
  const dtstamp = stamp(new Date(data.updatedAt ?? Date.now()));
  for (const raw of data.provinces ?? []) {
    const p = expandProvince(raw);
    for (const s of p.series) {
      for (const g of s.games) {
        if (!g.date) continue;
        for (const side of [g.home, g.away]) {
          if (side.id == null) continue;
          if (!byTeam.has(side.id)) byTeam.set(side.id, { name: side.name, events: new Map() });
          byTeam.get(side.id).events.set(g.id, { date: `${g.date} ${g.time ?? ''}`, lines: event(g, s, dtstamp) });
        }
      }
    }
  }
  const files = new Map();
  for (const [id, t] of byTeam) {
    const events = [...t.events.values()].sort((a, b) => a.date.localeCompare(b.date));
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      `PRODID:${PRODID}`,
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${esc(`${t.name ?? 'Équipe'} — futsal`)}`,
      `X-WR-CALDESC:${esc('Matchs relevés deux fois par jour sur lffs.eu par Futsal Score (application indépendante, non affiliée à la LFFS).')}`,
      'X-WR-TIMEZONE:Europe/Brussels',
      'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
      'X-PUBLISHED-TTL:PT12H',
      ...events.flatMap((e) => e.lines),
      'END:VCALENDAR',
    ];
    files.set(`${id}.ics`, lines.map(fold).join('\r\n') + '\r\n');
  }
  // Ancien numéro d'une équipe (src/link.mjs) : le même agenda, pour ceux qui s'y étaient abonnés.
  for (const p of data.provinces ?? []) {
    for (const [alias, keep] of Object.entries(p.aliases ?? {})) {
      if (files.has(`${keep}.ics`) && !files.has(`${alias}.ics`)) files.set(`${alias}.ics`, files.get(`${keep}.ics`));
    }
  }
  return files;
}
