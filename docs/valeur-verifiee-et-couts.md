# Valeur vérifiée et vocabulaire des coûts (issue #9) — proposition à valider

Document de conception. Le vocabulaire ci-dessous **fixe la façon dont les rapports parlent** : il est proposé, pas encore validé. Rien ne change dans les décisions du moteur ; seuls le rapport (`core/measures.mjs`) et le nouveau calcul (`core/value.mjs`) lisent le journal autrement.

## 1. Le problème

`report().efficiency` divise un coût par le nombre de tâches *acceptées*. Or une tâche peut être acceptée sur la seule parole de son auteur, sur un contrôle que l'auteur a lui-même proposé, sur une commande choisie par la personne, ou par la personne. Deux rapports qui divisent par « acceptées » ne parlent pas de la même chose.

## 2. Les niveaux de valeur vérifiée

Calculés depuis `task.accepted` et `check.recorded` (jamais écrits). Le niveau d'une tâche est le plus haut atteint ; les niveaux inférieurs sont impliqués.

| Niveau | Ce qui a été montré | Ce que cela ne dit pas |
|---|---|---|
| `none` | rien au-delà de la parole de l'auteur ; preuve non admissible (auto-vérification, contrôle trivial, contrôle d'une autre révision) | — |
| `internal` | un contrôle non trivial du moteur a réussi sur la révision acceptée (commande proposée par l'auteur, ou source inconnue), **ou** une revue indépendante d'un autre agent a réussi | que les exigences de l'utilisateur sont remplies ; un contrôle interne réussi ≠ satisfaction complète |
| `external` | un contrôle non trivial du moteur a réussi, dont la commande a été **choisie par la personne** | qui a écrit ce que la commande exécute ; ce qu'elle couvre |
| `human` | la personne a accepté elle-même | — ; son absence n'est **pas** un échec : c'est une tâche qui attend la personne |

Correspondance avec les cinq niveaux de ADAPTIVE : *déclaré par l'agent* → `none` ; *faits observés par le moteur* → les contrôles de `check.recorded` (non un niveau : ils alimentent les deux suivants) ; *contrôles internes exécutés* → `internal` ; *exigences externes satisfaites* → `external` ; *acceptation humaine* → `human`. Les étiquettes affichées doivent refléter le niveau réel (cf. issue #4 : `proof` dans `loop.decided`).

Écart assumé : l'hypothèse de l'issue retenait trois niveaux. Un quatrième, `none`, est nécessaire pour qu'une acceptation sans preuve ne soit pas comptée comme vérifiée.

## 3. Ce que le rapport calcule

- `report().value` : `accepted`, `byLevel` (combien ont atteint chaque niveau), `atLeast` (combien ont atteint *au moins* chaque niveau).
- `report().efficiency.perVerified[internal|external|human]` : le coût **de toute la mission** divisé par le nombre de tâches ayant atteint au moins ce niveau (tokens par encodage, jetons pondérés, argent par devise, latence, durée). Le coût n'est pas attribué à une tâche : c'est un dénominateur plus honnête, pas une comptabilité par tâche. `efficiency.tokens|money|…` (par tâche acceptée) est inchangé, pour ne pas casser les lecteurs.
- Aucun niveau atteint : `tasks: 0`, indicateurs `null` (inconnu), jamais une division par zéro ni 0.

## 4. Vocabulaire des coûts : ADAPTIVE → CORE

`COST_VOCABULARY` (`core/measures.mjs`) porte cette table ; un test vérifie que chaque terme pointe un champ qui existe.

| ADAPTIVE | CORE |
|---|---|
| jetons bruts entrée / sortie | `report().tokens[encodage].input / output` |
| jetons de raisonnement / de cache | `tokens[encodage].reasoning / cacheRead / cacheWrite` |
| jetons pondérés par une politique explicite | `weightedTokens(call, WEIGHTS)` : entrée 1, sortie 5, cacheRead 0,1, cacheWrite 1 ; la politique est nommée, une autre politique donne un autre chiffre |
| argent réel | `report().money[devise]` (mesuré si le fournisseur le dit, sinon estimé depuis un prix, sinon inconnu) |
| quotas d'abonnement | `report().quota[accès][unité]` |
| temps, latence | `report().duration` |
| matériel local / énergie | `report().hardware` (appels locaux seulement) |
| contexte construit par MYRMIND / ajouté par le fournisseur | `report().contextAdded` / `tokens[encodage].providerContext` |

Catégories de coût (`costCategory`, `report().costCategories`) : production (`produce`, `explore`), réparations (`repair`), vérification (`verify`, `integrate`), coordination (`organize`, `discuss`, `reply`, `consolidate`) ; la construction du contexte est comptée à part (`contextAdded`) sur les appels qui la portent. Les catégories historiques de CORE (`categories` : cognitive, validation, organisationnelle, documentaire) sont conservées.

Règles inchangées : jamais d'addition de mesures incompatibles (jetons de deux encodages, deux devises, deux unités de quota) ; **inconnu ≠ 0** ; la source de chaque mesure (`measured`, `declared`, `estimated`, `simulated`) reste attachée aux appels.

## 5. Limites et questions pour la validation

- Les revues indépendantes sont rangées en `internal`. Faut-il un niveau propre (« revue »), distinct d'un contrôle exécuté ? Proposition : non, tant qu'une revue n'est pas elle-même vérifiée.
- `observed()` (`core/measures.mjs`) calcule encore un taux de succès par configuration sur tous les `competency.observed`, y compris les observations exclues de l'estimation par l'issue #2 : à aligner (dépend d'une décision de lecture, hors de cette issue).
- Le coût n'est pas attribué par tâche (nécessaire pour un vrai « coût par tâche vérifiée ») : à traiter avec les indicateurs de l'issue #5.
- Le niveau `external` repose sur la source de la commande, pas sur son contenu (cf. `docs/niveaux-de-preuve.md`).
