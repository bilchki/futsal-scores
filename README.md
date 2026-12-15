# futsal-scores

Robot qui relève **trois fois par soir (vers 21h, 22h et minuit, heure de Bruxelles)** les scores, calendriers et classements **publics** du futsal francophone belge sur [lffs.eu](https://www.lffs.eu/), et les publie dans un fichier JSON pour une application mobile.

**Projet indépendant, non affilié à la LFFS.**

## Comment il lit le site
- Il ouvre les pages publiques « Compétitions » (5 provinces + interprovinciale) **comme un visiteur**, dans un vrai navigateur, et choisit chaque série dans le menu de la page.
- Il n'envoie **aucune requête directe** aux serveurs de données et ne contourne aucune protection.
- Il attend **au moins 10 secondes** entre deux actions (délai demandé par le `robots.txt` de lffs.eu).
- Le calendrier complet n'est relu que le lundi matin ; les autres passages ne lisent que les classements et les matchs récents.

## Données personnelles
Ne sont **jamais** repris : noms des arbitres, contacts des clubs (e-mails, téléphones), codes d'encodage des matchs, frais, logos. Chaque objet est reconstruit champ par champ (`src/sanitize.mjs`) et une vérification bloque la publication si un champ interdit apparaît.

## Sûreté
Si une page est en panne ou renvoie trop peu de données, la version précédente est conservée.

## Données publiées
https://bilchki.github.io/futsal-scores/donnees.json

## Agendas des équipes
À chaque relevé, un agenda par équipe est publié : `https://bilchki.github.io/futsal-scores/agenda/<identifiant>.ics`.
On s'y abonne depuis l'agenda du téléphone (lien `webcal://`) ; les matchs (date, heure, salle, résultat, report) se mettent à jour tout seuls.
Pour republier les données et les agendas sans relire le site : lancer le workflow avec l'option « rebuild_only ».

## Développement
```
npm install
npm test
BROWSER_CHANNEL=msedge ONLY=bbw LIMIT=3 OUT=tmp/test.json npm run update
```

## Positions des salles (carte de l'app)

`data/salles-geo.json` donne la position de chaque salle, recopiée dans `donnees.json` (`venues.<code>.geo` = `[latitude, longitude, précision]`, précision `a` adresse, `s` salle trouvée par son nom, `c` centre de la commune).
Il est rempli à la main, une fois, avec `node src/geocode.mjs` (seulement les salles qui manquent), grâce à Nominatim d'OpenStreetMap : une requête par seconde au plus, résultats gardés en cache. Le relevé lui-même n'interroge jamais OpenStreetMap.
Positions © les contributeurs d'OpenStreetMap, licence ODbL. Adresses officielles : `data/salles-adresses.json` (liste des salles LFFS 2025-2026).
