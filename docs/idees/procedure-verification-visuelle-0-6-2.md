# Procédure de vérification visuelle de la 0.6.2 (#67)

Statut : **procédure courte, non exécutée.** Elle couvre ce que les tests ne peuvent pas voir (rendu de la page, bouton, thèmes, fermeture et réouverture). Les décisions de reprise (mission visée, concurrence, double clic) sont testées par `scripts/ci/test-suspension-view.mjs` avec des doubles ; ici on regarde l'écran.

## Préparation (données factices, rien de l'utilisateur)
1. Dossiers jetables vides : `T=$(mktemp -d)`.
2. `MYRMIND_HOME=$T/home node scripts/visual-fixture-suspended.mjs $T/proj` : crée un projet factice et une mission `visual-1` **suspendue** (modèle factice, aucun fournisseur, aucun appel réseau). Le script refuse de tourner sans `MYRMIND_HOME` explicite ni sur un dossier non vide.
3. Lancer VS Code **sans installer** la 0.6.2, dans un profil jetable : `MYRMIND_HOME=$T/home code --user-data-dir $T/vscode --extensionDevelopmentPath=<dépôt>/vscode $T/proj` (hôte de développement ; la 0.6.1 installée et ses données ne sont pas touchées). Le mode d'accès et le modèle ne sont pas nécessaires pour voir le message ; **la reprise réelle exige un modèle** : la vérifier avec un accès factice local seulement, ou la laisser à la vérification de l'installation par le mainteneur.

## À vérifier (cocher)
| # | Scénario | Attendu |
|---|---|---|
| 1 | Ouvrir la conversation de `visual-1` | message « **Suspended** — not finished, not running… » avec motif (inactivité), nombre d'étapes, durée ; **aucun** libellé « Completed/Failed/Cancelled » ni « paused » |
| 2 | Texte de promesse | dit que la reprise continue la **même** mission, n'efface rien, **ne garantit pas** qu'une opération externe ne soit pas répétée, ne restaure pas une session distante |
| 3 | Action | un **bouton** « Resume this mission » sous le message (pas un bloc de questions) |
| 4 | Double clic rapide | un seul lancement ; le bouton se désactive au premier clic ; pas de deuxième mission |
| 5 | Pendant l'exécution | le bouton est absent ; le champ d'envoi indique que la mission travaille |
| 6 | Après reprise | le message de suspension disparaît ; l'état de fin est affiché (Completed, Failed ou Cancelled) ; la conversation n'est pas dupliquée |
| 7 | Plusieurs missions dans la conversation | seule la **dernière** mission suspendue propose le bouton ; une mission antérieure est décrite sans bouton |
| 8 | Texte ordinaire « Resume this mission (recommended) » tapé à la main dans le champ d'envoi | traité comme un message ordinaire : aucune reprise |
| 9 | Changement de conversation juste après le clic | aucune reprise d'une autre conversation ; au pire une notification « not resumed (…) » |
| 10 | Fermer puis rouvrir VS Code (mêmes dossiers jetables) | la mission est toujours présentée suspendue, avec le même motif |
| 11 | Thèmes clair et sombre | message et bouton lisibles, contraste suffisant |
| 12 | Message du journal contenant des guillemets inverses | rendu comme du texte, sans casser la mise en page |

## Limites
Cette procédure ne vérifie ni la livraison ni l'installation de la 0.6.2 (soumises à validation) ; elle ne démontre rien sur une session distante. Un échec bloque la fusion de la PR.
