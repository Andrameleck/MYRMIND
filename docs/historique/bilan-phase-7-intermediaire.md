# Phase 7, bilan intermédiaire : invariants, routage, sessions

16 décembre 2026. Aucun appel à un modèle réel. Les quatre modes utilisables de l'extension n'ont pas changé.

## Fait

| Demande | Réalisation |
|---|---|
| Plus de revue acceptée sans revue | un accord exige une vérification terminée, de la même révision, faite par son auteur, avec le même verdict ; elle est citée dans la preuve |
| Méthodes autorisées | `test`, `self`, `independent_review`, `user`, restreintes par la tâche ; la validation humaine reste possible |
| Périmètre réel | créations, modifications, suppressions et déplacements comparés au `writeSet` et au mandat ; hors périmètre : tâche mise en quarantaine, utilisateur prévenu |
| Mandat à la publication | revérifié à la livraison et à l'acceptation |
| Blocages | la tâche attend ; la demande monte à l'orchestrateur (DELEGATION, TEAM), va à un pair (HIVE) ou à l'utilisateur (SOLO) |
| HIVE | demandes d'aide adressées par compétence ; l'envoi direct reste libre |
| Routage | politiques `fixed`, `first`, `multi`, `adaptive`, appliquées au même endroit pour les quatre modes ; chaque décision est journalisée avec ses candidats et ses rejets |
| Sessions | `stateless`, `stateful`, `hybrid` ; session distincte de l'agent ; changement de ressource ou appel interrompu : nouvelle session, reconstruite depuis l'état |
| Reprise | le suivi d'un appel est journalisé : il survit à un redémarrage |
| Protocoles | [quatre protocoles](../protocoles-experimentation.md) |

## Tests

69 sur 69, types vérifiés ; `test-solo`, `test-hive` et `test-limits` passent. Sur 200 exécutions de TEAM, seuls le budget refuse des commandes. La tâche CI n'a jamais tourné.

## Limites

- **Détection, pas confinement.** Un fichier hors périmètre est déjà écrit quand il est vu.
- L'observation n'est exigée que si la mission déclare `workspace`. L'outil de comparaison existe (`core/perimeter.mjs`) mais n'est branché à aucun adaptateur réel, et la copie isolée par tâche n'existe pas. Sans elle, les écritures de deux appels simultanés se confondent.
- Le moteur croit le verdict et les changements que le runtime lui transmet, et l'auteur d'une commande.
- **Routage `multi`** : qualités, prix et latences sont déclarés ; les poids ne sont pas calibrés ; le volume est une estimation fixe ; ni effort ni coût à l'échelle de la mission. `adaptive` n'explore pas. L'optimisation de mission n'est pas écrite.
- **Sessions** : aucune n'est réelle. Le simulateur ne leur donne aucun coût ni gain. Le point de reprise se limite aux tâches, états et artefacts ; les seuils d'`hybrid` sont arbitraires.
- Une quarantaine ne se lève pas encore : il n'y a pas de commande pour rouvrir la tâche.

## Reste à faire

1. **SOLO et DELEGATION** : contrats complets. Plan révisable (retrait et reclassement), détection d'absence de progrès, mandat par sous-agent, jointure avec tests intégrés, reprise (préciser, changer de modèle, redécouper). C'est la condition du protocole P1.
2. **Registre et mesure normalisée** : modèle distinct de l'accès ; source de chaque mesure ; argent et quotas.
3. Renforcement et escalade ; consolidation et invalidation du wiki dans la boucle.
4. Serveur d'outils avec identité par session ; vérification du confinement de chaque client.
5. Plafonds d'effectif dans le moteur, test d'équité de HIVE.

Aucun appel réel avant votre validation des accès, des budgets, des plafonds d'appels et du mode d'intégration.
