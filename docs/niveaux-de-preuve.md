# Niveaux de preuve derrière une acceptation (issue #4)

**Constat.** `loop.decided` émet `kind: satisfied`, `certainty: established` dès que le contrôle réussit. Le moteur ne sait pas ce que la commande couvre : « satisfait » veut dire « le contrôle a réussi », pas « les exigences de l'utilisateur sont remplies » (essai SOLO 0.4.0 : 9 tests réussis, 4 points perdus à l'évaluation externe).

**Résolution.** Un champ `proof` dit *qui répond du contrôle*. `satisfied` n'est ni renommé ni modifié, les décisions sont identiques.

| `proof` | Sens |
|---|---|
| `internal-check` | la commande a été proposée par l'auteur du travail, ou sa source n'est pas enregistrée (journal ancien) : l'œuvre a passé le contrôle de son propre auteur |
| `independent-check` | la commande a été fixée par la personne, pas par l'auteur |
| `user` | une personne a accepté elle-même (preuve d'un `task.verdict` utilisateur ; la boucle ne la décide jamais) |

- Source enregistrée dans `check.recorded.source` (`author` ou `person`, sinon `null`), posée par l'adaptateur (`adapters/agent.mjs`) et transmise par `core/runtime.mjs`. Une source inconnue n'est pas conservée.
- `loop.decided.proof` : seule une acceptation en porte un (`null` sinon) ; un niveau inexistant est écarté. Plusieurs contrôles sur la révision : le plus faible l'emporte.
- Exposé dans les données de la livraison (`delivery.proof`, `app/mission.mjs`) ; aucune modification visuelle : l'interface actuelle ignore ce champ.
- Rejeu sur le journal de l'essai SOLO 0.4.0 (`events-build.jsonl`, sans source) : `accept / satisfied / established`, `proof = internal-check`.

**Limites.** Le champ est facultatif : un `loop.decided` ancien a `proof` absent. Quand la personne fournit la commande de test, SOLO suit son propre chemin (pas la boucle) : `independent-check` n'est donc produit par la boucle que lorsqu'une commande non proposée par l'auteur est enregistrée. Savoir *ce que* la commande couvre reste hors de portée du moteur (issue #5).
