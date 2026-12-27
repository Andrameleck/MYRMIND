# Recette manuelle unique après la 0.6.12 (#67, #82, #113)

Environ 10 minutes, dans votre VS Code, sur des données jetables et un faux fournisseur local. Aucun appel réel, aucune donnée réelle utilisée. À faire après la fusion et l'installation de la 0.6.12, dépôt sur `dev`.

## Préparation
1. Dans un terminal, à la racine du dépôt (le dossier `~/myrmind-recette` ne doit pas exister, ou être vide) :
   `node scripts/visual-fixture-prepare.mjs ~/myrmind-recette`
2. `mkdir -p .vscode && cp -n ~/myrmind-recette/launch.json .vscode/launch.json`
3. VS Code, sur ce dépôt : **Exécuter et déboguer → « MYRMIND visual check »** (F5). Ne pas lancer la commande `code`.
4. Dans la nouvelle fenêtre : ouvrir MYRMIND → **Settings**. Seul le fournisseur `local` / modèle `fk` doit apparaître.
5. `node scripts/visual-fixture-check.mjs ~/myrmind-recette` doit répondre **ISOLATED**. Sinon, **arrêter là** (puis « Fin »).

## Dans la fenêtre de test
Passer au **thème clair** et réduire la barre latérale à une largeur étroite (environ 300 px).

| # | Geste | Attendu | Issue | OK ? |
|---|---|---|---|---|
| 1 | Menu des permissions (sans rien choisir) | trois niveaux lisibles, exigence de plateforme et limite connue écrites une seule fois, en tête | #82 | |
| 2 | Choisir « Native access allowed », lire la boîte, **Annuler** | boîte native avec l'exigence de plateforme et la limite connue ; le niveau reste « Managed access » | #82 | |
| 3 | Historique | les cartes portent un bouton **Open** (pas « Resume ») | #113 | |
| 4 | Ouvrir la conversation à deux missions (bouton Open) | « Opening the conversation… » aussitôt ; puis deux messages « Suspended », un seul bouton « Resume this mission », sur le dernier | #113, #67 | |
| 5 | Ouvrir « make sum.sh add (alone) » | même indicateur ; un message « Suspended » lisible, non tronqué ; bouton « Resume this mission » actif après un bref instant | #67, #113 | |
| 6 | Cliquer « Resume this mission », **chronomètre lancé au clic** | immédiatement « Resuming… » et « Preparing the resume… » (le mot « Suspended » disparaît) ; puis « Mission resumed — waiting for its first agent… » (parfois très bref) ; puis l'exécution | #113, #67 | |
| 7 | Arrêter le chronomètre quand un agent apparaît au travail | environ 2 s ; jusqu'à une trentaine de secondes si HIVE attend son évaluation suivante | #113 | durée : |
| 8 | Pendant tout le déroulement | un seul lancement, rien ne se déplace sous le pointeur, pas de boîte de confirmation ; à la fin « Completed » et plus de message de suspension | #67, #113 | |

## Fin
1. Fermer la fenêtre de test.
2. `node scripts/visual-fixture-prepare.mjs --stop ~/myrmind-recette`
3. `rm .vscode/launch.json vscode/root.txt` (les deux fichiers créés par la recette ; si `.vscode/launch.json` existait avant, ne pas le supprimer).
4. Remettre votre thème. Le dossier `~/myrmind-recette` peut être supprimé ensuite.

## Résultat à me transmettre
Les cases cochées, la durée du point 7, et pour tout écart : le numéro et ce qui s'est affiché.
