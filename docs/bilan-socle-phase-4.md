# Bilan de la phase 4 : Knowledge Engine

16 décembre 2026. Aucun appel à un modèle réel. Les quatre modes utilisables n'ont pas changé : rien de tout ceci n'est dans le paquet de l'extension.

## Vos huit étapes

| Étape | Fait | Fichier |
|---|---|---|
| 1. Assertions, preuves, relations, versions, provenance | oui | `core/knowledge.mjs` |
| 2. Portées et promotion | oui ; la portée globale reste dans la base du projet | `core/knowledge.mjs` |
| 3. Recherche | oui : texte et relations, score explicable | `core/search.mjs` |
| 4. Contexte automatique | oui, pour les agents fictifs | `core/context.mjs`, `runtime.mjs` |
| 5. Consolidation, contradictions, invalidation | oui, sans modèle | `core/knowledge.mjs` |
| 6. Communication élémentaire | oui | `core/social.mjs` |
| 7. Isolation par lot | oui | `core/batches.mjs` |
| 8. Continuité entre les quatre modes | testée d'une mission à l'autre | `scripts/ci/test-knowledge.mjs` |

Faits aussi : actions sans modèle, contrat du routeur et ressources fictives (`core/router.mjs`), libération des fichiers en Solo.

## Tests

`node --test scripts/ci/test-core.mjs scripts/ci/test-sim.mjs scripts/ci/test-knowledge.mjs` : 38 sur 38. Vérification des types sans erreur. La tâche CI n'a jamais tourné.

Couverts : connaissances contradictoires, obsolètes, remplacées, insuffisamment étayées ; modifications concurrentes (révision attendue) ; rejeu identique du journal.

## Comparateur

Les succès et les coûts restent identiques entre les modes. La Délégation est un peu plus lente qu'avant (14,7 min logiques contre 12,9) : un lot attend sa tâche la plus longue. L'effet du wiki sur le succès reste nul par hypothèse (`d = 0`) : **le simulateur ne montre donc aucun bénéfice de la mémoire, et n'en prouverait aucun.**

## Décisions d'architecture prises en route

- Le statut d'une assertion est recalculé, jamais fixé par une commande.
- Seul le moteur peut rattacher un test exécuté à une assertion ou à un verdict.
- Rien ne remplace une connaissance par une autre visible de moins de monde.
- En Délégation, un sous-agent ne peut pas prendre de tâche hors d'un lot.

## Limites

- La recherche compare des mots : ni synonymes, ni traduction (une question en français ne trouve pas une note en anglais). Elle relit toutes les assertions à chaque appel ; au-delà de quelques milliers, il faudra un index.
- Les tokens du contexte sont estimés à quatre caractères pour un token.
- Une preuve de type `report`, `file` ou `source` n'est pas vérifiée : son contenu est cru sur parole, avec une force faible.
- Les empreintes de fichiers doivent être fournies au moteur ; il ne lit pas les fichiers.
- Le moteur croit toujours l'auteur donné par l'appelant.
- Une identité d'agent vaut pour tout le projet : deux missions qui nomment un agent pareil désignent le même.
- L'isolation d'un lot tient pour les commandes du moteur, pas contre un agent qui lirait la base avec un shell.
- Pas de changement de mode au sein d'une mission ; pas d'outils wiki pour un vrai modèle (phase 4 bis ou 7).
- Base au schéma 2 : une base de la version précédente est refusée (aucune n'est en usage).

## Divergences avec les cinq PDF

| N° | Source | PDF | Réalisé |
|---|---|---|---|
| 1 | CORE p.11, Solo p.13 | portée globale séparée | même base que le projet, promotion par l'utilisateur seul |
| 2 | CORE p.8 | score qualité, coût, délai, risque | première ressource admissible |
| 3 | Délégation p.11 | instantané des connaissances et des fichiers | connaissances seulement |
| 4 | Hive p.7 | signaux alimentés par les messages et les échecs | pas de signaux avant la phase 5 |
| 5 | Team p.9 | décisions avec options, critères et dissentiment | une assertion `decision` en texte libre |
| 6 | Team, Hive | adresse par compétence | messages à un agent ou à l'utilisateur seulement |
| 7 | Solo p.9 | détection de boucle | non faite |
| 8 | CORE p.13 | synthèses sémantiques | déclencheurs signalés, aucune synthèse |
