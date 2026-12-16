# Bilan : Solo et Délégation, registre des ressources, mesures

16 décembre 2026. Nouveau noyau seulement, avec des agents fictifs. Aucun appel à un modèle réel, aucun changement des modes de l'extension, rien de poussé.

## Ce qui a été fait

| Commit local | Contenu |
|---|---|
| `e8226b2` | contrats de Solo et Délégation, révision du plan, arrêt sur absence de progrès, reprise après quarantaine |
| `0a54cea` | registre à trois dimensions, configurations choisies par le routeur, mesures lues dans le journal |

## Vérifications

| Demande | Résultat | Preuve |
|---|---|---|
| Conformité fonctionnelle de Solo et Délégation | contrats vérifiés, avec les manques ci-dessous | `test-contracts.mjs`, `test-runtime.mjs` |
| Mécanismes communs égaux dans les quatre modes | un routage, un contexte et une session par appel à un modèle | `test-registry.mjs` |
| Indépendance du registre envers les fournisseurs | aucun nom de fournisseur dans `core/` et `strategies/` ; les renommer ne change aucune métrique | `test-registry.mjs` |
| Cohérence des mesures | inconnu conservé, pas de somme entre encodages ou devises | `test-registry.mjs` |
| Reprise contrôlée après quarantaine | utilisateur seul, nouvelle révision, historique conservé | `test-contracts.mjs` |
| Reproductibilité du simulateur | même mission, mêmes mesures ; la relecture du journal reconstruit le même état | `test-registry.mjs`, `test-contracts.mjs` |

Au total : 83 tests passent, le contrôle de types est sans erreur, les tests des modes existants (`test-solo`, `test-hive`, `test-limits`) passent.

## Lecture du simulateur

20 graines, tâches mélangées, coût de coordination déclaré égal à 1 :

| Mode | Tokens pondérés | Minutes simulées | Succès déclarés | Résultats justes |
|---|---|---|---|---|
| Solo | 185 298 | 23,6 | 0,65 | 0,55 |
| Délégation | 198 828 | 17,6 | 0,65 | 0,55 |
| Team | 225 184 | 15,1 | 0,65 | 0,55 |
| Hive | 214 872 | 15,0 | 0,65 | 0,55 |

La réussite est identique parce qu'aucun bénéfice de l'organisation n'est modélisé par défaut. Ce tableau montre un compromis coût et délai **sous ces hypothèses**, pas une efficacité des modes. Avec le coût de coordination à zéro (valeur par défaut), Solo et Délégation consomment les mêmes tokens.

## Manques et limites

- **Exécution directe par l'orchestrateur** : règle fixe (une seule tâche ordinaire, aucun lot ouvert), sans estimation du bénéfice attendu.
- **Jointure de Délégation** : le schéma du résultat et la révision de base ne sont pas contrôlés ; le verdict d'intégration est simulé.
- **Anti-boucle de Solo** : seule la livraison identique est arrêtée.
- **Contrôle intégré final** : présent en Délégation et en Hive, absent en Solo et Team.
- **Mesures** : la collecte et le calcul sont vérifiés, les valeurs ne le sont pas. Seul un adaptateur réel dira ce que chaque accès rapporte vraiment ; ce qu'il ne rapporte pas restera inconnu.
- **Registre** : les estimations initiales (qualité, latence) sont des saisies, à ne pas confondre avec l'observé. La performance observée ne nourrit que la politique `adaptive`, sur la réussite.
- **Quarantaine** : détection après coup, sans confinement ; la restauration des fichiers est faite par l'utilisateur, MYRMIND n'en vérifie que la déclaration.

## Avant le premier appel réel

À décider ensemble :

1. **L'accès** : un seul pour commencer, et ce qu'il rapporte (tokens, quota, durée).
2. **Le mode et la tâche** : Solo, sur un dépôt jetable, avec un test objectif.
3. **Les plafonds** : nombre d'appels, tokens, durée, et argent si l'accès est payant.
4. **L'intégration** : adaptateur expérimental hors de l'extension, ou branché derrière une option.
5. **Le confinement** : sans bac à sable, le périmètre est seulement détecté.
