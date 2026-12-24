# Procédure de vérification visuelle de la 0.6.2 (#67)

Statut : **procédure courte, non exécutée.** Elle couvre ce que les tests ne peuvent pas voir (rendu de la page, bouton, thèmes, fermeture et réouverture). Les décisions de reprise (mission visée, concurrence, double clic) sont testées par `scripts/ci/test-suspension-view.mjs` avec des doubles ; ici on regarde l'écran.

## Préparation (données factices, rien de l'utilisateur)
Tout est jetable et séparé : dossier de données `MYRMIND_HOME`, dossier de configuration `MYRMIND_CONFIG_HOME`, profil et extensions de VS Code, projet. Le « modèle » est un **faux serveur local** (`scripts/visual-fixture-provider.mjs`, boucle locale seulement, aucune clé, aucun appel réel) ; la configuration jetable ne déclare que ce fournisseur (`local`, modèle `fk`).
1. Dossiers : `V=<dossier jetable>` avec `home`, `cfg`, `proj`, `ud`, `ext` vides.
2. Faux fournisseur, puis données : `node scripts/visual-fixture-provider.mjs 18997 &` (arrêter ensuite ce processus par son identifiant) ; `MYRMIND_HOME=$V/home MYRMIND_CONFIG_HOME=$V/cfg node scripts/visual-fixture-suspended.mjs $V/proj 18997`. Le script refuse tout dossier non vide ou sans variables explicites. Il crée :
   - **conversation A** : `visual-1` (suspendue) suivie de `visual-2` (suspendue, la dernière) ;
   - **conversation B** : `visual-3` (suspendue, seule).
3. Hôte de développement (VS Code connecté à cette machine : aucun second affichage n'est possible, c'est une fenêtre d'extension de **votre** VS Code) : ouvrir le dossier du dépôt de la branche, puis **Exécuter et déboguer → « MYRMIND 0.6.2 - visual check »** (F5). Le fichier `.vscode/launch.json` correspondant (non versionné) fixe `--extensionDevelopmentPath=<dépôt>/vscode`, `--user-data-dir`, `--extensions-dir`, le dossier projet jetable et les deux variables `MYRMIND_*`. Cela n'installe rien : la 0.6.1 installée et ses données ne sont pas touchées.
4. **Avant tout clic** — contrôle d'isolation dans la fenêtre d'hôte : ouvrir MYRMIND → Settings : seul le fournisseur `local` / modèle `fk` doit exister. Si autre chose apparaît (vos fournisseurs réels), **arrêter** : les variables n'ont pas été appliquées ; ne rien cliquer.
5. Conversations : bouton d'historique de MYRMIND, ouvrir la conversation A ou B.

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
