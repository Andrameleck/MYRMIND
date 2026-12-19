# Observations de compétence admissibles (issue #2, schéma 7)

**Principe.** Un événement `competency.observed` porte des *faits* (qui, quel modèle, quel domaine, quelle méthode de vérification, quelle origine de l'échec). Une règle pure et versionnée (`core/observations.mjs`, `RULE = 1`) décide si l'observation **compte** pour l'estimation. La projection garde *toutes* les observations ; seules celles avec `counted = 1` alimentent `level()`, `competence()` (agents), `quality()` (routage) et `addressee()` (social).

## Ce qui est distingué

| Notion | Où elle est portée |
|---|---|
| Succès de la tâche | `ok` |
| Niveau de preuve | `proof` : `engine-check` (test exécuté par le moteur), `independent-review`, `user`, `self`, `unknown` |
| Origine d'un échec | `origin` : `product`, `environment`, `permission`, `timeout`, `unknown` ; `certainty` : `established`, `judged`, `uncertain` |
| Vérification qui a produit le verdict | `activation` (son coût reste lisible à part) |
| Compétence estimée | uniquement les observations `counted = 1` |
| Décision d'inclusion | `counted`, `excluded` (raison), `rule` (version de la règle) |

## Règle d'admissibilité (version 1)

- `self` : exclue (l'auto-évaluation n'a pas la valeur d'une preuve indépendante).
- preuve `unknown` : exclue (non vérifiée).
- échec : compte seulement si l'origine est `product`. `environment`, `permission`, `timeout` : exclus, avec leur raison. Origine absente ou `unknown` : exclue, **une origine inconnue reste inconnue**.
- même agent, même tâche, même révision déjà comptés : l'observation suivante est conservée mais exclue (`twin`) — une preuve n'est pas comptée deux fois.
- un échec de test sans diagnostic enregistré, ou avec des diagnostics contradictoires, est d'origine `unknown`/`uncertain`.
- un refus par un relecteur indépendant ou l'utilisateur est un jugement sur le produit (`product`/`judged`).

## Consultation

`observations(db, { counted, agent, … })` renvoie chaque ligne avec sa provenance (événement `seq`, mission, modèle, preuve, origine, raison d'exclusion, règle). `directory()` (TEAM) expose `excluded` par raison. Rien n'est supprimé.

## Compatibilité des données

Migration 6 → 7 (`core/migrate.mjs`) : sauvegarde cohérente préalable, ajout de 7 colonnes (idempotent), puis `backfill` qui applique la règle dans l'ordre des événements ; nombre de lignes inchangé, vérifié. Un journal ancien (sans les faits) est rejoué avec la même règle : sans diagnostic, un échec de test n'est jamais compté contre le modèle.

## Limites

- `failures()` (comptage des tentatives dans `core/tasks.mjs`) compte volontairement toutes les observations échouées : c'est un compteur de tentatives, pas une estimation.
- La nouveauté (`routing.describe().known`) lit toutes les observations.
- La boucle SOLO n'émet pas encore `competency.observed` sur son chemin de réparation (écart connu, hors périmètre).
- Les références expérimentales (issue #1) restent identiques : en simulation, les observations de TEAM sont des `independent_review` ; les `self` des autres modes sont désormais exclues sans changer leurs décisions.
