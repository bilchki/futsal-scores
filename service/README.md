# Service d'abonnements aux notifications

Garde, par téléphone : jeton Expo Push anonyme, équipes suivies, préférences, date de mise à jour (purge après 180 jours sans mise à jour). Rien d'autre.

## Variables
- `DATABASE_URL` (ou `SCALINGO_POSTGRESQL_URL`) : PostgreSQL ; chiffrement réglé par l'adresse (`?sslmode=require`).
- `ROBOT_KEY` : clé secrète partagée avec le robot (32 caractères minimum), jamais dans l'app.
- `TRUST_PROXY=1` derrière le proxy de l'hébergeur ; `PORT` fourni par l'hébergeur.

## Mise en service
1. Déployer ce dossier (`npm start`), base PostgreSQL attachée.
2. Dans GitHub (dépôt futsal-scores) : variable `NOTIFY_URL` = adresse du service, secret `NOTIFY_KEY` = `ROBOT_KEY`.
3. Dans l'app : `EXPO_PUBLIC_PUSH_URL` = adresse du service, puis build EAS.

## Tests
`npm test` (PostgreSQL embarqué PGlite).
