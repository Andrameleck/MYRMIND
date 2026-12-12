# Cyber Breaker

Casse-brique néon en HTML/CSS/JavaScript, sans dépendance ni build. Graphismes dessinés sur canvas, sons synthétisés avec WebAudio (après le premier clic ou la première touche).

## Lancer

Ouvrir `index.html` directement dans un navigateur (`file://`), aucun serveur nécessaire. Le HTML charge uniquement `style.css`, `engine.js` et `game.js`.

## Commandes

| Action | Commande |
|---|---|
| Raquette | souris, ou ← → / A D |
| Lancer la balle / continuer / nouvelle partie | clic, Espace, ↑ ou Entrée |
| Pause / reprise | P ou Échap (pause automatique si la fenêtre perd le focus) |
| Son | M |
| Recommencer au niveau 1 | R |
| Choisir un niveau | touches 1 à 5 (nouvelle partie à ce niveau) |

3 vies, score, multiplicateur (+1 par brique détruite, max ×10, remis à ×1 au contact de la raquette).
Briques : normale (cyan), renforcée (magenta, 3 coups), explosive (jaune, détruit les voisines), indestructible (gris hachuré, ignorée pour finir le niveau).
Bonus (durée renouvelée à la valeur pleine au ramassage, barres visibles en haut) : M multi-balles 15 s (une seule balle gardée à l'expiration), P perforation 8 s, W élargissement 12 s, S ralentissement 10 s.

## Tests (Node, sans navigateur ni dépendance)

```
node --test cyber-breaker/tests/engine.test.cjs
```

Résultat réel (Node 22.22.1) : `tests 37, pass 37, fail 0` en environ 0,4 s.

Portée exacte de la preuve de jouabilité : la « terminabilité » de chaque niveau est démontrée par **un seul joueur simulé heuristique, avec une seule graine par niveau**, et la réaccessibilité des briques destructibles est garantie structurellement par `validate` (et recontrôlée par un flood fill indépendant). Ce n'est donc **pas** une preuve que chaque disposition est terminable par tout joueur ou toute trajectoire ; c'est une vérification de non-régression sur les cinq niveaux livrés.
Couverture : validité et accessibilité des 5 niveaux (validateur et flood fill indépendant), 5 niveaux réellement terminés par un joueur simulé puis victoire, 1000 trajectoires à 1200 px/s sans traversée, raquette, murs, coins, impacts simultanés, score/multiplicateur/plafond, briques R/I/X et chaîne d'explosions, les 4 bonus (ramassage, renouvellement non additif, expiration, une balle conservée, cumul), pause, vies et multi-balles, entrées hostiles, déterminisme.

Contrôle de sensibilité des tests (mutations de copie du moteur hors dépôt, tests rouges comme attendu) : brique ignorée aux grandes vitesses → 3 échecs ; raquette sans collision → 6 échecs ; balle conservée = première → 1 échec ; renouvellement additif → 2 échecs ; pas de remise à zéro du multiplicateur → 1 échec.

## Vérification navigateur

Voir `BROWSER-CHECK.md` (Chromium headless sur `file://`, console vide, parcours lancement/pause/niveaux/fin de partie). Le son n'a pas pu être écouté en headless : à vérifier à l'oreille.
