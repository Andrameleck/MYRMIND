# Procédure de vérification visuelle de la 0.6.2 (#67)

Statut : **procédure courte, non exécutée.** Elle couvre ce que les tests ne peuvent pas voir (rendu de la page, bouton, thèmes, fermeture et réouverture). Les décisions de reprise (mission visée, concurrence, double clic) sont testées par `scripts/ci/test-suspension-view.mjs` avec des doubles ; ici on regarde l'écran.

## Préparation (données factices, rien de l'utilisateur)
Tout est jetable et séparé : dossier de données `MYRMIND_HOME`, dossier de configuration `MYRMIND_CONFIG_HOME`, profil et extensions de VS Code, projet. Le « modèle » est un **faux serveur local** (`scripts/visual-fixture-provider.mjs`, boucle locale seulement, aucune clé, aucun appel réel) ; la configuration jetable ne déclare que ce fournisseur (`local`, modèle `fk`).

**Ne pas lancer la commande `code` depuis un terminal.** Ici VS Code est un client distant : la commande `code` est celle du serveur distant, elle **ignore** `--user-data-dir`, `--extensions-dir` et `--extensionDevelopmentPath` et ouvre une fenêtre de **votre** VS Code avec la vraie extension. Cela s'est produit une fois pendant la préparation (une fenêtre sur le projet factice, sans variable `MYRMIND_*`) : aucune donnée réelle n'a été modifiée selon les dates des fichiers, ce qui n'est pas une preuve exhaustive. Le lancement se fait uniquement par F5 (étape 3).

1. **Régénérer la fixture** dans un dossier durable (hors dépôt, hors données MYRMIND ; le script refuse sinon, et refuse un dossier non vide) :
   `node scripts/visual-fixture-prepare.mjs <dossier>` (port 18997 par défaut). Il crée `home`, `cfg`, `proj`, `ud`, `ext`, démarre le faux fournisseur (boucle locale, identifiant gardé dans `provider.pid`), construit les missions, et écrit `launch.json` et `ud/User/settings.json` (`myrmind.root` = ce dépôt). Il crée :
   - **conversation A** : `visual-1` (suspendue) suivie de `visual-2` (suspendue, la dernière) ;
   - **conversation B** : `visual-3` (suspendue, seule).
2. Copier `<dossier>/launch.json` vers `.vscode/launch.json` du dépôt (non versionné).
3. **Hôte de développement** : dans **votre** fenêtre VS Code ouverte sur ce dépôt (le dossier de la branche), **Exécuter et déboguer → « MYRMIND visual check »** (F5). Cela n'installe rien : la 0.6.1 installée et ses données ne sont pas touchées. Ouvrir ensuite la vue MYRMIND dans la fenêtre d'hôte (sans lancer de mission).
4. **Contrôle d'isolation, avant tout clic et toute mission** : `node scripts/visual-fixture-check.mjs <dossier>`. Il lit les processus moteur (`app/cli.mjs`) de l'utilisateur et affiche, pour chacun, le chemin du moteur, son dossier courant et **seulement** `MYRMIND_HOME` et `MYRMIND_CONFIG_HOME` (rien du reste de l'environnement, aucun contenu d'identifiant, aucun fichier des données réelles) ; il vérifie que le moteur de ce dépôt tourne avec les dossiers jetables et que la configuration jetable ne déclare que `local`. Un moteur d'un autre chemin (l'extension installée dans une autre fenêtre) est listé comme `other` et n'est pas l'hôte. Code de sortie 0 = « ISOLATED » pour les processus vus à cet instant ; sinon **ne rien cliquer**, arrêter et proposer une autre méthode. Cette preuve ne couvre pas ce que le reste de la machine fait des données réelles.
5. Conversations : bouton d'historique de MYRMIND, ouvrir la conversation A ou B.
6. **Fin** : `node scripts/visual-fixture-prepare.mjs --stop <dossier>` arrête uniquement le faux fournisseur démarré par le script (il vérifie que l'identifiant est bien celui de ce processus).

## À vérifier (cocher)
| # | Scénario | Attendu |
|---|---|---|
| 1 | Ouvrir la conversation de `visual-1` | message « **Suspended** — not finished, not running… » avec motif (inactivité), nombre d'étapes, durée ; **aucun** libellé « Completed/Failed/Cancelled » ni « paused » |
| 2 | Texte de promesse | dit que la reprise continue la **même** mission, n'efface rien, **ne garantit pas** qu'une opération externe ne soit pas répétée, ne restaure pas une session distante |
| 3 | Action | un **bouton** « Resume this mission » sous le message (pas un bloc de questions) |
| 4 | Double clic rapide | un seul lancement ; le bouton se désactive au premier clic ; pas de deuxième mission |
| 5 | Pendant l'exécution | le bouton est absent ; le champ d'envoi indique que la mission travaille |
| 6 | Après reprise (conversation B, `visual-3`, avec le faux fournisseur : quelques secondes, 3 requêtes locales) | le message de suspension disparaît ; l'état **Completed** est affiché ; la conversation n'est pas dupliquée ; Failed et Cancelled ne sont couverts que par un test unitaire de libellé |
| 7 | Conversation A (`visual-1` puis `visual-2`, toutes deux suspendues) | seule `visual-2`, la dernière, propose le bouton ; `visual-1` est décrite sans bouton |
| 8 | Texte ordinaire « Resume this mission (recommended) » tapé à la main dans le champ d'envoi | traité comme un message ordinaire : aucune reprise |
| 9 | Changement de conversation juste après le clic | aucune reprise d'une autre conversation ; au pire une notification « not resumed (…) » |
| 10 | Fermer puis rouvrir VS Code (mêmes dossiers jetables) | la mission est toujours présentée suspendue, avec le même motif |
| 11 | Thèmes clair et sombre | message et bouton lisibles, contraste suffisant |
| 12 | Message du journal contenant des guillemets inverses | rendu comme du texte, sans casser la mise en page |

## Limites
Cette procédure ne vérifie ni la livraison ni l'installation de la 0.6.2 (soumises à validation) ; elle ne démontre rien sur une session distante. Un échec bloque la fusion de la PR.
