# Niveaux de preuve derrière une acceptation (issue #4)

**Constat.** `loop.decided` émet `kind: satisfied`, `certainty: established` dès que le contrôle réussit. Le moteur ne sait pas ce que la commande couvre : « satisfait » veut dire « le contrôle a réussi », pas « les exigences de l'utilisateur sont remplies » (essai SOLO 0.4.0 : 9 tests réussis, 4 points perdus à l'évaluation externe).

**Résolution.** Un champ `proof` dit *qui répond du contrôle*. `satisfied` n'est ni renommé ni modifié, les décisions sont identiques.

| `proof` | Sens |
|---|---|
| `internal-check` | la commande a été proposée par l'auteur du travail, ou sa source n'est pas enregistrée (journal ancien, source inconnue) : l'œuvre a passé le contrôle de son propre auteur |
| `independent-check` | la commande a été **choisie par la personne**, pas par l'auteur |
| `user` | une personne a accepté elle-même. **Jamais produit par la boucle** : il exige une vraie décision utilisateur, qui reste séparée (`accepted`, `awaitingPerson`) |

**Ce que `independent-check` ne dit pas.** Une commande choisie par la personne ne dit rien de *qui a écrit* ce qu'elle exécute (l'auteur peut avoir écrit les tests que la commande lance), ni de ce qu'elle couvre : ce n'est pas la preuve d'un contenu indépendant de l'auteur, ni que toutes les exigences sont remplies.

**Calcul fiable.** Le niveau n'est jamais pris dans ce que la décision déclare : `loop.decide` le calcule à partir des `check.recorded` de la mission, de la tâche et **de la révision décidée** (`proofFromJournal`) : contrôles réussis, non triviaux, de cette révision seulement ; le plus faible l'emporte (une source inconnue compte comme `internal-check`). Sans contrôle admissible, le niveau reste inconnu (`null`). Seule une acceptation en porte un.

- Source enregistrée dans `check.recorded.source` (`author` ou `person`, sinon `null`), posée par l'adaptateur (`adapters/agent.mjs`) et transmise par `core/runtime.mjs`. Une source inconnue n'est pas conservée.
- **Livraison** (`delivery.proof`, `app/mission.mjs`) : calculée de la même façon à partir du journal, donc avec les vérifications exécutées *après* la livraison (par exemple la commande de la personne), pour la révision courante ; `null` si la livraison a été dépassée par des changements ultérieurs (obsolescence). Aucune modification visuelle : l'interface actuelle ignore ce champ.
- Rejeu sur le journal de l'essai SOLO 0.4.0 (`events-build.jsonl`, sans source) : `accept / satisfied / established`, `proof = internal-check`.

**Limites.** Le champ est facultatif : un `loop.decided` ancien a `proof` absent. Quand la personne fournit la commande de test, SOLO suit son propre chemin (vérification déterministe, pas décision de la boucle) : le niveau est alors lu sur la livraison. Savoir *ce que* la commande couvre reste hors de portée du moteur (issue #5).
