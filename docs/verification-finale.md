# Vérification finale et intégrité de la validation (0.3.70)

## Le défaut du palier 0 bis
Une fois tous les critères remplis, la RUCHE proposait une tâche `final-check` « déterministe », vérifiable par test. Le moteur partagé confie à toute tâche prête qui n'est pas de nature « modèle » l'action `produce`. L'adaptateur réel ne connaît, pour les actions sans modèle, que `verify` et `integrate` : il levait `no deterministic action: produce`. Conséquences : trois activations en échec, la tâche `failed`, et `state.halted` positionné pour toute la mission (le banc a pris cela pour un arrêt) ; la mission se fermait pourtant `SUCCESS` parce que la tâche n'avait aucun critère. Le simulateur (`adapters/scripted.mjs`) acceptait `produce` pour tout, d'où des tests verts.

## Principes retenus (noyau commun, toutes les organisations)
1. **Déterministe d'abord.** `produce` d'une tâche déterministe ne demande rien à personne (rien à écrire) et la tâche passe à la vérification. La vérification (`verify`) est lancée par le moteur, sans modèle : commande donnée par la personne ; sinon les vérifications que le moteur a déjà exécutées sur proposition de l'auteur (celle de la tâche ; pour une vérification de portée `mission`, toutes, relancées sur l'état final du projet). Aucun LLM n'intervient.
2. **Impossible à vérifier = dit une fois.** Sans commande ni bac à sable, l'adaptateur répond `unavailable: <motif>` ; le moteur journalise `task.unverifiable` (motif, révision, portée) une seule fois. Une vérification de tout le projet est alors abandonnée (`cancelled`, extra), celle d'une tâche la laisse en attente d'une personne (`waiting`) : jamais acceptée sur rien, jamais redemandée, plus de `halted`.
3. **Obligatoire / facultative.** `requirements.mandatory` (défaut faux) et `requirements.scope` (`task` | `mission`). Une tâche obligatoire dont la vérification a été exécutée et a échoué (`failed`) interdit `SUCCESS` (`mission.close` refusé : « a mandatory check failed »), même si tous les critères sont remplis ; la mission se ferme alors `PARTIAL`, `BLOCKED` ou `FAILED` selon le reste. La vérification finale de la RUCHE est obligatoire, de portée `mission`, avec `maxAttempts: 1` : relancer la même commande sur les mêmes fichiers ne changerait rien.
4. **Motifs journalisés.** Un échec garde le texte de la commande et de la sortie (`task.refused`, événements `tests`) ; une impossibilité garde son motif (`task.unverifiable`).
5. **Pas de nouvelle organisation.** Seule la RUCHE crée cette tâche ; DÉLÉGATION et ÉQUIPE n'en reçoivent pas. Les invariants (aucune action impossible répétée, motif journalisé, obligatoire qui échoue = pas de succès, aucune halte sur une vérification indisponible) valent pour les quatre modes parce qu'ils sont dans le noyau (`core/runtime.mjs`, `core/missions.mjs`, `adapters/agent.mjs`).

## Intégrité du statut de validation (correctif `f93f2df` complété)
| Garantie | Mécanisme | Test |
|---|---|---|
| Un modèle ne fabrique pas un statut | `delivery.internalChecks` vient de `result.checks`, écrit par l'adaptateur après exécution ; le texte d'un agent imitant l'avis du moteur est retiré ; `task.verdict` de méthode `test` exige une exécution sans modèle de la bonne révision (`core/validation.mjs`) | `test-mission` (imitation), `test-core` |
| Un échec ne produit pas de preuve positive | `check.record` : un échec est une affirmation de type `failure`, jamais `result` ; `internalValidation` = `failed` | `test-final-check` |
| Preuve de la bonne révision | `check.record` refusé hors révision livrée ; conditions `{task, revision, command}` ; le verdict exige l'exécution de la même révision | `test-final-check` |
| Une modification invalide la preuve | affirmation liée aux empreintes des fichiers couverts : `files.changed` la rend `stale` ; `internalValidation` vaut `stale` si la livraison est dépassée (`overtaken`) | `test-final-check` |
| Capitalisation | `check.record` (moteur seul) : affirmation `result`, preuve de type `verdict` de force 3, revue `executable_test` | `test-final-check` |

Limite : une commande triviale proposée par l'agent (`true`) reste une commande réussie ; seul un évaluateur indépendant (le banc) mesure ce qu'elle couvre. L'acceptation par revue (`self`, `independent_review`) reste un jugement de modèle, distinct du statut `internalValidation`.
