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
- échec : compte seulement si l'origine est `product` **et** la certitude `established` ou `judged`. `environment`, `permission`, `timeout` : exclus avec leur raison. Origine absente ou `unknown` : exclue (**une origine inconnue reste inconnue**). `product` mais `uncertain` : exclue (« la faute du produit n'est pas assez établie »).
- même agent, même tâche, même révision déjà comptés : l'observation suivante est conservée mais exclue (`twin`) — une preuve n'est pas comptée deux fois.

## Origine d'un refus : l'existence n'est pas la cause

Un refus est toujours enregistré. Sa cause est une affirmation distincte :
- **test déterministe** : l'origine des vérifications échouées de la même révision (`check.recorded`), seulement si elles concordent et sont toutes `established` ; sinon `unknown`.
- **revue indépendante ou utilisateur** : le verdict peut porter `origin` et `rationale`. `product` + argumentaire (≥ 10 caractères) → `judged` ; `product` sans argumentaire → `uncertain` ; autre origine déclarée → `judged` (et exclue) ; rien de déclaré → `unknown`. Une revue argumentée est donc une preuve de niveau `judged`, sans exiger de vérification déterministe.
- un diagnostic **établi** par le moteur (environnement, permission, interruption) sur la même révision l'emporte sur une revue qui accuse le produit : l'origine redevient `unknown`.
- `activation` est l'identifiant de vérification validé par `proven()` (`null` pour l'utilisateur), jamais une référence fournie par l'appelant.

## Journaux et migration

Pour un événement ancien (sans origine enregistrée), la règle relit uniquement les `check.recorded` **antérieurs** (`seq` inférieur) de la même mission, tâche et révision : la migration 6→7 (`backfill`) et le rejeu d'un même journal donnent les mêmes observations (test d'équivalence). Un refus de revue ou d'utilisateur ancien reste d'origine inconnue ; un échec de test sans diagnostic aussi.

## Consultation

`observations(db, { counted, agent, … })` renvoie chaque ligne avec sa provenance (événement `seq`, mission, modèle, preuve, origine, raison d'exclusion, règle). `directory()` (TEAM) expose `excluded` par raison. Rien n'est supprimé.

## Compatibilité des données

Migration 6 → 7 (`core/migrate.mjs`) : sauvegarde cohérente préalable, ajout de 7 colonnes (idempotent), puis `backfill` dans l'ordre des événements ; nombre de lignes inchangé, vérifié. Conséquence : d'anciens refus de revue ou d'utilisateur, comptés comme échecs du produit avant #2 dans la première version de cette branche, sont désormais exclus (origine inconnue).

## Limites

- `failures()` (comptage des tentatives dans `core/tasks.mjs`) compte volontairement toutes les observations échouées : c'est un compteur de tentatives, pas une estimation.
- La nouveauté (`routing.describe().known`) lit toutes les observations.
- Les adaptateurs réels n'énoncent pas encore `origin`/`rationale` dans un verdict de revue : tant que ce n'est pas fait, un refus de revue réelle est enregistré mais ne pénalise pas (prudence ; à traiter avec les indicateurs, issue #9). Le simulateur scripté, lui, argumente ses refus (`origin: product` + argumentaire), ce qui laisse les références de l'issue #1 inchangées ; sans cet argumentaire, elles bougent (vérifié).
- La boucle SOLO n'émet pas encore `competency.observed` sur son chemin de réparation (écart connu, hors périmètre).
- Les références expérimentales (issue #1) restent identiques : en simulation, les observations de TEAM sont des `independent_review` ; les `self` des autres modes sont désormais exclues sans changer leurs décisions.
