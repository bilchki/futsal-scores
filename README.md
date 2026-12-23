# futsal-scores

Robot qui relève les scores, calendriers et classements **publics** du futsal belge et les publie dans un fichier JSON pour l'application mobile **Futsal BE** :
- **futsal francophone** (5 provinces + Interprovinciale) sur [lffs.eu](https://www.lffs.eu/) ;
- **divisions nationales** (D1, D2, dames, jeunes) sur le site et les fichiers publics de la RBFA, avec les buteurs, les cartons et la composition des matchs des séries seniors, et la Coupe de Belgique seniors (site de la RBFA) ;
- **Flandre** (Interprovinciale flamande, U17 et U15) sur les pages publiques de Voetbal Vlaanderen.

Il reçoit un signal toutes les 15 minutes (GitHub et une horloge Supabase), mais ne lit les sites que si c'est utile (un match sans score, des données trop anciennes) : voir `src/gate.mjs`. Le site n'est republié qu'à ce moment-là.

**Projet indépendant, non affilié à la LFFS.**

## Comment il lit lffs.eu
- Il ouvre les pages publiques « Compétitions » (5 provinces + interprovinciale) **comme un visiteur**, dans un vrai navigateur, et choisit chaque série dans le menu de la page.
- Il n'envoie **aucune requête directe** aux serveurs de données et ne contourne aucune protection.
- Il attend **au moins 10 secondes** entre deux actions (délai demandé par le `robots.txt` de lffs.eu).
- Le calendrier complet n'est relu que le lundi matin ; les autres passages ne lisent que les classements et les matchs récents.

## Données personnelles
Ne sont **jamais** repris : noms des arbitres, contacts des clubs (e-mails, téléphones), codes d'encodage des matchs, frais.
Les **joueurs** sont repris avec l'initiale du prénom et le nom de famille : buts, cartons et présence pour les séries nationales seniors ; buts seulement pour les U21 nationaux et l'Interprovinciale flamande ; aucun nom en U17 et U15.
Un joueur qui ne veut pas apparaître est caché partout (secret `JOUEURS_CACHES`, voir `src/hide.mjs`).
Les **logos** de `site/logos/` ne sont publiés qu'avec l'accord écrit de chaque club.
Chaque objet est reconstruit champ par champ (`src/sanitize.mjs`) et une vérification bloque la publication si un champ interdit apparaît.

## Sûreté
Si une page est en panne ou renvoie trop peu de données, la version précédente est conservée.

## Pages du site
https://bilchki.github.io/futsal-scores/ : présentation de l'app, support, [confidentialité](https://bilchki.github.io/futsal-scores/confidentialite.html) et [suppression du compte](https://bilchki.github.io/futsal-scores/suppression-compte.html) (fichiers de `site/`).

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
Il est rempli à la main, une fois, avec `node src/geocode.mjs` (seulement les salles qui manquent, et celles dont le robot a lu l'adresse depuis), grâce à Nominatim d'OpenStreetMap : une requête par seconde au plus, résultats gardés en cache. Le relevé lui-même n'interroge jamais OpenStreetMap.

Salles de la Nationale et de la Flandre : lues sur la fiche officielle des matchs (site de la RBFA), une fiche par équipe puis la fiche de chaque match quand il approche. Le robot garde aussi l'adresse de la fiche (`venues.<code>.street` = rue et numéro, `.zip` = code postal ; `.ad` = jour où la fiche a été lue sans y trouver d'adresse). Une salle lue sur une fiche mais déjà connue (lffs.eu, `data/salles-nationale.json`) prend le code connu, et deux salles écrites différemment mais à la même adresse (code postal, numéro, rue) n'en font qu'une : `va` (par province) garde « ancien code → code gardé », pour que ce changement de code ne soit jamais annoncé comme un changement de salle, et la salle gardée reprend la position trouvée sous l'ancien code tant que le cache n'en a pas d'aussi précise sous le sien.
Positions © les contributeurs d'OpenStreetMap, licence ODbL. Adresses officielles : `data/salles-adresses.json` (liste des salles LFFS 2025-2026).
