/**
 * Démarrage : variables d'environnement
 *   DATABASE_URL (ou SCALINGO_POSTGRESQL_URL)  base PostgreSQL
 *   ROBOT_KEY                                  clé partagée avec le robot (32 caractères min.)
 *   PORT                                       port HTTP (fourni par l'hébergeur)
 *   TRUST_PROXY=1                              derrière le proxy de l'hébergeur (adresse IP réelle)
 */
import http from 'node:http';
import pg from 'pg';
import { createHandler } from './app.mjs';
import { makeStore, migrate } from './store.mjs';

const url = process.env.DATABASE_URL ?? process.env.SCALINGO_POSTGRESQL_URL;
if (!url) throw new Error('DATABASE_URL manquante');
// Chiffrement : réglé par l'adresse de la base (ex. ?sslmode=require), jamais de certificat accepté à l'aveugle.
const pool = new pg.Pool({ connectionString: url, max: 5 });
await migrate(pool);
const handler = createHandler({ store: makeStore(pool), robotKey: process.env.ROBOT_KEY, trustProxy: process.env.TRUST_PROXY === '1' });
const port = Number(process.env.PORT ?? 8080);
http.createServer(handler).listen(port, () => console.log(`Service de notifications prêt (port ${port})`));
