# Bilan des phases 2 et 3 : socle déterministe et simulateur

16 décembre 2026. Aucun appel à un modèle réel. Les quatre modes utilisables n'ont pas changé : les nouveaux dossiers ne sont pas dans le paquet de l'extension.

## Composants

| Fichier | Rôle |
|---|---|
| `core/engine.mjs` | commande → contrôles → événements → projections, en une transaction ; idempotence ; rejeu |
| `core/db.mjs`, `state.mjs` | SQLite (WAL), projections écrites seulement depuis les événements |
| `core/missions.mjs` | objectif, critères, budget, clôture sur preuves |
| `core/tasks.mjs` | dépendances, périmètres de fichiers, baux à jeton croissant, livraisons, verdicts, révisions |
| `core/activations.mjs`, `resources.mjs` | réservations, concurrence, activations `unknown` |
| `core/permissions.mjs` | niveau d'une restriction calculé depuis les capacités réelles |
| `core/agents.mjs` | identités, compétence bayésienne, observations détaillées |
| `core/runtime.mjs` | boucle, échéances, reprise après panne |
| `strategies/rules.mjs` | interdits de structure des quatre modes, tenus par le moteur |
| `adapters/scripted.mjs` | agents fictifs, horloge logique, tirages par graine |
| `sim/` | scénarios, politiques minimales des quatre modes, comparateur |
| `tools/typecheck/` | vérification des types (non livrée) |

## Tests exécutés

`node --test scripts/ci/test-core.mjs scripts/ci/test-sim.mjs` : 25 sur 25. `npm run --prefix tools/typecheck check` : aucune erreur. Les tests `test-solo`, `test-hive` et `test-limits` des modes actuels passent. La tâche CI `core` est écrite mais n'a jamais tourné (rien n'est poussé).

| Sujet | Vérifié |
|---|---|
| Invariants | un responsable par révision, jeton périmé refusé, périmètres croisés, chemins hors dépôt, budget avec appels en cours, seuil de 85 %, preuve exigée selon le mode, Solo sans vérificateur recruté, étoile de la Délégation |
| Concurrence | six processus sur la même base : aucune tâche prise deux fois, créneaux respectés |
| Panne | processus tué dans une transaction : rien n'en reste ; tué après l'enregistrement ou l'envoi d'un appel : `unknown`, créneau gardé, pas de second lancement |
| Idempotence | commande rejouée sans effet, clé non réutilisable |
| Rejeu | même état reconstruit depuis le journal ; même graine, même journal |
| Pannes simulées | erreurs, appels sans réponse, usage inconnu, petit budget : 25 graines par mode |

## Comparateur

`node sim/run.mjs --seeds=30`, hypothèses neutres (`d = 0`, mêmes compétences, même détection des erreurs) : les quatre modes ont le même taux de succès, le même coût et le même coût par succès. Seule la durée diffère (Solo 23 min logiques, Team et Hive 9). C'est ce qu'on attend d'un simulateur qui n'avantage personne : **il ne dit rien sur la valeur réelle des organisations.** Le taux de succès déclaré (0,60) dépasse le succès réel (0,50), parce que la vérification fictive laisse passer une erreur sur dix.

## Limites restantes

- Les « stratégies » sont des politiques minimales ; ni signaux, ni postes, ni lots de Délégation (phases 4 ter à 6).
- Ni wiki, ni messages, ni paquet de contexte (phase 4). Les effets du wiki et de la communication ne sont donc pas simulés.
- Le moteur croit l'auteur que lui donne l'appelant : le futur serveur d'outils devra le fixer par la connexion, jamais d'après le modèle.
- Ni worktree, ni bac à sable, ni contrôle des fichiers après panne ; aucun test n'est exécuté par le moteur.
- Les seuils (bail de 120 s, 3 tentatives, 85 %, pondérations) ne sont pas calibrés.
- Testé sur Linux et Node 22.22 seulement.

## Divergences supplémentaires avec la spécification

| N° | Spécification | Réalisé |
|---|---|---|
| 1 | §2 : liste de modules | en plus : `engine`, `missions`, `activations`, `validate`, `util`, `db`, `permissions` ; `knowledge`, `social`, `context`, `tools` à venir |
| 2 | §9 : interface `Strategy` | seulement les interdits (`check`) et des politiques (`propose`) |
| 3 | §3.2 : tables | pas encore `runs`, `deps`, `mandates`, `profiles`, `sessions`, `ledger`, `usage`, `signals`, `messages`, `claims` |
| 4 | §3.3 : états et réouverture | `proposed`, `escalated`, `cancelled` inutilisés ; une tâche `done` ne se rouvre pas encore |
| 5 | §3.4 : revue indispensable en Solo | la tâche reste en revue et garde son périmètre : les tâches qui le croisent attendent |
| 6 | non précisé | un bail expiré compte une tentative ; l'écriture en cache pèse 1 dans le budget |
| 7 | §3.5 : changement de mode | non implémenté |
| 8 | §16 (CORE) | voir ses écarts C1 à C5 |
