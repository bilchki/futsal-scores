/**
 * Routes HTTP (sans framework).
 *   PUT    /v1/abonnement        { token, teams, prefs }  — l'app (teams vide = désinscription)
 *   DELETE /v1/abonnement        { token }                — l'app
 *   POST   /v1/destinataires     { teams }                — robot uniquement (clé secrète)
 *   POST   /v1/jetons-invalides  { tokens }               — robot uniquement (clé secrète)
 *   GET    /sante
 * Aucune donnée de requête n'est écrite dans les journaux.
 */
import crypto from 'node:crypto';

export const MAX_TEAMS = 10;
export const MAX_BODY = 4096;
export const PREF_KEYS = ['resultat', 'horaire', 'salle', 'remise', 'rappel'];
const TOKEN_RE = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,120}\]$/;

export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function validToken(t) {
  return typeof t === 'string' && TOKEN_RE.test(t);
}

export function parseTeams(v, max = MAX_TEAMS) {
  if (!Array.isArray(v) || v.length > max) throw new HttpError(400, 'EQUIPES_INVALIDES');
  const out = [...new Set(v)];
  if (!out.every((x) => Number.isInteger(x) && x > 0 && x < 2_000_000_000)) throw new HttpError(400, 'EQUIPES_INVALIDES');
  return out;
}

export function parsePrefs(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'PREFERENCES_INVALIDES');
  const out = {};
  for (const k of PREF_KEYS) {
    if (typeof v[k] !== 'boolean') throw new HttpError(400, 'PREFERENCES_INVALIDES');
    out[k] = v[k];
  }
  return out;
}

/** Limite simple en mémoire : `limit` requêtes par fenêtre de `windowMs`, par adresse IP. */
export function makeRateLimiter({ limit = 30, windowMs = 10 * 60_000, now = () => Date.now() } = {}) {
  const hits = new Map();
  return (key) => {
    const t = now();
    const h = hits.get(key);
    if (!h || t - h.start > windowMs) {
      hits.set(key, { start: t, n: 1 });
      if (hits.size > 50_000) for (const [k, v] of hits) if (t - v.start > windowMs) hits.delete(k);
      return true;
    }
    h.n++;
    return h.n <= limit;
  };
}

function sameSecret(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

async function readJson(req) {
  if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) throw new HttpError(415, 'JSON_ATTENDU');
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw new HttpError(413, 'TROP_GROS');
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null') ?? {};
  } catch {
    throw new HttpError(400, 'JSON_INVALIDE');
  }
}

function send(res, status, body) {
  const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  if (body === undefined) {
    res.writeHead(status, headers).end();
    return;
  }
  res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
}

export function createHandler({ store, robotKey, trustProxy = false, rateLimit = makeRateLimiter() }) {
  if (!robotKey || robotKey.length < 32) throw new Error('ROBOT_KEY manquante ou trop courte (32 caractères minimum)');
  const clientIp = (req) => (trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '') || req.socket.remoteAddress || '?';
  const requireRobot = (req) => {
    const auth = String(req.headers.authorization ?? '');
    if (!auth.startsWith('Bearer ') || !sameSecret(auth.slice(7), robotKey)) throw new HttpError(401, 'NON_AUTORISE');
  };

  return async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      const route = `${req.method} ${url.pathname}`;
      if (route === 'GET /sante') return send(res, 200, { ok: true });

      if (route === 'PUT /v1/abonnement' || route === 'DELETE /v1/abonnement') {
        if (!rateLimit(clientIp(req))) throw new HttpError(429, 'TROP_DE_REQUETES');
        const body = await readJson(req);
        if (!validToken(body.token)) throw new HttpError(400, 'JETON_INVALIDE');
        if (req.method === 'DELETE') {
          await store.remove([body.token]);
          return send(res, 204);
        }
        const teams = parseTeams(body.teams);
        if (!teams.length) await store.remove([body.token]);
        else await store.upsert(body.token, teams, parsePrefs(body.prefs));
        return send(res, 204);
      }

      if (route === 'POST /v1/destinataires') {
        requireRobot(req);
        const body = await readJson(req);
        const teams = parseTeams(body.teams, 5000);
        return send(res, 200, { subscriptions: await store.forTeams(teams) });
      }

      if (route === 'POST /v1/jetons-invalides') {
        requireRobot(req);
        const body = await readJson(req);
        if (!Array.isArray(body.tokens) || body.tokens.length > 1000 || !body.tokens.every(validToken)) throw new HttpError(400, 'JETON_INVALIDE');
        return send(res, 200, { removed: await store.remove(body.tokens) });
      }

      throw new HttpError(404, 'INTROUVABLE');
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.code });
      console.error('Erreur interne :', e?.code ?? e?.name ?? 'inconnue');
      return send(res, 500, { error: 'ERREUR_INTERNE' });
    }
  };
}
