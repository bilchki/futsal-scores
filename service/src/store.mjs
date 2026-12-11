/**
 * Stockage PostgreSQL des abonnements aux notifications.
 * `db` est un objet avec `query(sql, params) → { rows }` : pg.Pool en production, PGlite dans les tests.
 * Données gardées par téléphone : jeton Expo Push, équipes suivies, préférences, date de mise à jour. Rien d'autre.
 */
export const INACTIVE_DAYS = 180;

export async function migrate(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS subscriptions (
      token      text PRIMARY KEY,
      teams      integer[] NOT NULL,
      prefs      jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
  await db.query('CREATE INDEX IF NOT EXISTS subscriptions_teams ON subscriptions USING gin (teams)');
}

export function makeStore(db) {
  return {
    async upsert(token, teams, prefs) {
      await db.query(
        `INSERT INTO subscriptions (token, teams, prefs, updated_at) VALUES ($1, $2::integer[], $3::jsonb, now())
         ON CONFLICT (token) DO UPDATE SET teams = EXCLUDED.teams, prefs = EXCLUDED.prefs, updated_at = now()`,
        [token, teams, JSON.stringify(prefs)],
      );
    },
    async remove(tokens) {
      if (!tokens.length) return 0;
      const r = await db.query('DELETE FROM subscriptions WHERE token = ANY($1::text[])', [tokens]);
      return r.affectedRows ?? r.rowCount ?? 0;
    },
    /** Abonnements qui suivent au moins une des équipes (et purge des abonnements inactifs). */
    async forTeams(teams) {
      await db.query(`DELETE FROM subscriptions WHERE updated_at < now() - interval '${INACTIVE_DAYS} days'`);
      if (!teams.length) return [];
      const r = await db.query('SELECT token, teams, prefs FROM subscriptions WHERE teams && $1::integer[]', [teams]);
      return r.rows.map((x) => ({ token: x.token, teams: x.teams.map(Number), prefs: typeof x.prefs === 'string' ? JSON.parse(x.prefs) : x.prefs }));
    },
    async count() {
      const r = await db.query('SELECT count(*)::int AS n FROM subscriptions');
      return r.rows[0].n;
    },
  };
}
