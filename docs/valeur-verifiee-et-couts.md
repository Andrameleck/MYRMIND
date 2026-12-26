# Valeur vérifiée et vocabulaire des coûts (issue #9) — contrat à valider

Document de conception, **deuxième version** après la relecture de la PR #15. Il fixe la façon dont les rapports parlent de ce qui tient derrière une tâche ; c'est un contrat pour les phases suivantes d'ADAPTIVE. Rien ne change dans les décisions du moteur : seuls `core/value.mjs` et le rapport (`core/measures.mjs`) lisent le journal autrement.

## 1. Le problème et l'abandon de la hiérarchie

`report().efficiency` divise un coût par le nombre de tâches *acceptées*. Une tâche peut être acceptée sur la parole de son auteur, sur un contrôle exécuté, sur une revue, ou par la personne. La première version proposait une échelle cumulative `none → internal → external → human`. **Elle est abandonnée** : ces preuves sont complémentaires mais indépendantes. Une acceptation humaine n'implique aucun contrôle ; une revue n'est pas un contrôle déterministe ; une commande choisie par la personne reste un contrôle technique.

## 2. Les dimensions (aucune n'en implique une autre)

| Dimension | Ce qu'elle dit | Ce qu'elle ne dit pas |
|---|---|---|
| `declared` | l'auteur a livré (`task.delivered`) | rien sur la qualité : une déclaration, pas une preuve |
| `technical` | un contrôle **non trivial** du moteur a réussi / échoué sur la révision (faits : commande, résultat, `commandChosenBy` : `author` / `person` / `unknown`) | que les exigences sont remplies. Une commande choisie par la personne reste ici : sa provenance est enregistrée, ce n'est pas une évaluation externe (`reachesRequirements: false`) |
| `review` | un autre agent a relu et accepté / refusé (`independent_review`) | un jugement, pas un contrôle déterministe |
| `requirements` | évaluation par rapport à des exigences détenues hors de l'auteur | **le journal actuel n'en contient aucune** : toujours `not-evaluated`. Représentation future prévue : un événement d'évaluation portant tâche, révision, résultat, évaluateur ; rien n'est inventé ni lu aujourd'hui |
| `human` | la personne a accepté / refusé elle-même | aucun contrôle. Son absence n'est pas un échec : c'est une tâche qui attend |

Chaque statut est `passed`, `failed` ou `not-evaluated` (jamais observé : **inconnu, pas zéro**). Trois situations distinctes, qui ne s'impliquent pas : `noEvidence` (rien n'a été évalué), `negativeEvidence` (au moins un échec applicable : un contrôle échoué **est** une observation vérifiée, même s'il ne démontre pas la qualité), `positiveEvidence` (au moins une réussite applicable). `noPassingEvidence` n'est que l'absence de réussite, pas l'absence de preuve. Aucune ne veut dire « sans valeur ».

Correspondance avec ADAPTIVE : résultats déclarés → `declared` ; observations factuelles du moteur → les `check.recorded` bruts (portés par `technical` : commande, code, signal) ; contrôles internes → `technical` ; revues indépendantes → `review` ; exigences externes → `requirements` ; acceptation humaine → `human`.

## 3. Périmètre : indépendant du statut de clôture, par révision

- La valeur est calculée pour **toute tâche ayant des preuves**, qu'elle soit acceptée, en attente de la personne ou refusée. Une tâche vérifiée techniquement qui attend la personne compte (`closedBy: null`).
- Les preuves appartiennent à une **révision**. Seule la révision courante, non dépassée, est `applicable`. Les révisions antérieures vont dans `history` (`applicable: false`) et ne sont jamais comptées comme courantes ; `historicalPassed` et `historicalFailed` les dénombrent séparément (les échecs passés sont conservés, pas seulement les réussites).
- Une **réouverture** ou une **nouvelle révision** remet `closedBy` à `null`. Une **nouvelle livraison** archive les preuves de la précédente (`superseded: true`, historique) : elles ne redeviennent jamais applicables sans nouvelle vérification.
- `task.overtaken` (fichiers modifiés après la livraison) rend les preuves de la révision `obsolete` : elles ne comptent plus comme réussies (`obsolete`). Une nouvelle livraison lève l'obsolescence.

## 4. Ce que le rapport calcule

- `report().value` : par dimension, `passed`, `failed`, `notEvaluated`, `obsolete`, `historicalPassed`, `historicalFailed`, plus `tasks`, `closed`, `noEvidence`, `negativeEvidence`, `positiveEvidence`, `noPassingEvidence` et `overlapping: true`. **Les ensembles se recoupent** : ce n'est pas une partition, ne pas les additionner.
- `report().efficiency.perVerified[technical|review|requirements|human]` : le **coût moyen global de la mission** divisé par le nombre de tâches dont la dimension a réussi. Ce n'est **pas** une attribution de dépenses à une tâche. Aucune tâche : `tasks: 0`, indicateurs `null`. Le coût par tâche réellement attribué viendra avec l'issue #5.
- `efficiency.tokens|money|…` (par tâche acceptée) est inchangé.

## 5. Vocabulaire des coûts : ADAPTIVE → CORE

`COST_VOCABULARY` porte la table ; un test vérifie que chaque terme pointe un champ du rapport.

| ADAPTIVE | CORE |
|---|---|
| jetons bruts entrée / sortie | `report().tokens[encodage].input / output` |
| jetons de raisonnement / cache | `tokens[encodage].reasoning / cacheRead / cacheWrite` |
| jetons pondérés | `report().weightedTokens` : toujours avec sa **politique** (`WEIGHT_POLICY` : identifiant `myrmind-weights-1` et coefficients entrée 1, sortie 5, cacheRead 0,1, cacheWrite 1), **par encodage** ; `internalTotal` additionne des tokenizers différents : c'est un chiffre de budget interne, **pas une mesure physique comparable** (`internalTotalNote`) |
| argent réel | `report().money[devise]` |
| quotas | `report().quota[accès][unité]` |
| temps, latence | `report().duration` |
| matériel local | `report().hardware` |
| contexte MYRMIND / fournisseur | `report().contextAdded` / `tokens[encodage].providerContext` |

Catégories de coût (`costCategories`) : `production` (`produce`, `explore`), `repairs`, `verification` (`verify`, `integrate`), `coordination` (`organize`, `discuss`, `reply`), **`capitalisation`** (`consolidate`, séparée de la coordination), et **`unknown`** : une action non listée reste inconnue, elle n'est jamais rangée en production. Les **opérations déterministes** consomment aussi des ressources : chaque catégorie compte `deterministicCalls` et `deterministicMs`. La **construction du contexte** reste identifiable séparément (`contextAdded`, par catégorie).

Règles inchangées : jamais d'addition de mesures incompatibles ; inconnu ≠ 0 ; la source de chaque mesure reste attachée aux appels.

## 6. Observations de compétence : deux indicateurs distincts

`observed()` renvoie désormais `rawVerdicts` et `rawSuccessRate` (ex-`verdicts`, `success`) : **taux brut** de tous les `competency.observed`, y compris ceux que la règle de l'issue #2 exclut. Ce n'est **pas** le taux des observations admissibles (`observations.counted = 1`), seul utilisé par les estimations. Le taux brut est descriptif et ne doit jamais alimenter l'apprentissage adaptatif (une issue de suivi bloquante précède le routage appris) ; le taux admissible était alors calculé seulement par la base. **Ajout (#16)** : `observed()` renvoie aussi `admissibleVerdicts` et `admissibleSuccessRate` (nul quand aucune observation ne compte, jamais zéro) et `rule` (version de la règle de `core/observations.mjs` qui a décidé), rejoués depuis le seul journal avec la même règle que la projection (`observations.counted`) : même verdict pour chaque observation (test d'équivalence sur un journal vivant et sur un ancien journal). Le taux brut reste descriptif ; l'apprentissage lit `observations.counted = 1` (garde : `scripts/ci/test-learning-readers.mjs`).

## 7. Limites

- Aucune évaluation d'exigences externes n'existe dans le journal : `requirements` reste `not-evaluated` partout.
- `commandChosenBy: person` dit qui a choisi la commande, pas qui a écrit les tests ni ce qu'ils couvrent (cf. `docs/niveaux-de-preuve.md`).
- Le coût n'est pas attribué par tâche : moyenne globale seulement, jusqu'à l'issue #5.
- Les réparations SOLO n'émettent pas encore d'événement de compétence ; les revues réelles n'énoncent pas encore l'origine d'un refus (limites des issues #2 et #3, inchangées).

## Ventilation des coûts cognitifs dans les quatre organisations (issue #5)

- **Catégories** (`report().costCategories`) : `production`, `repairs`, `verification`, `coordination`, `capitalisation`, et `unknown` pour une action que personne ne connaît (jamais rangée en production par défaut). `steer`, `decide` et `split` sont de la coordination.
- **Reprise.** La stratégie nomme déjà `repair` une reprise dans les quatre organisations (révision > 1). En plus, une production d'une tâche dont la révision dépasse 1 est comptée en `repairs` quel que soit le nom de l'appel : aucune organisation ne peut cacher ses reprises sous la production.
- **Partition.** Chaque appel est dans une seule catégorie. `report().costReconciliation` le vérifie : appels, tokens pondérés et tokens bruts des catégories somment au total ; une mesure manquante manque dans la catégorie et dans le total (jamais zéro).
- **Par tâche.** `report().costByTask` donne, par tâche, les appels, la révision atteinte et la répartition par catégorie ; ce qui n'appartient à aucune tâche (coordination de la mission, vérification du tout) est sous `(mission)`.
- **Limites.** Le coût d'un appel de coordination n'est pas imputé aux tâches qu'il sert. Les modèles qui ne déclarent pas leur usage restent inconnus. Non vérifié sur des journaux de campagnes réelles (aucun appel réel dans cette issue).
- Tests : `scripts/ci/test-costs.mjs` (les quatre organisations avec une première livraison fausse puis réparée ; journal fabriqué avec mesures manquantes).

### Compléments de la revue de la PR #19

- **Dimensions de jetons.** La ventilation par catégorie et par tâche porte maintenant `input`, `output`, `reasoning`, `cacheRead`, `cacheWrite` et `providerContext`, par encodage. Chaque dimension est réconciliée seule (`costReconciliation.tokenDimensions`) ; elles ne sont jamais additionnées entre elles, sauf par la pondération nommée, et un encodage n'est jamais fusionné avec un autre. Une dimension non dite reste inconnue (`value: null`, `known` conserve ce qui est su).
- **Pondération par tâche.** `costByTask[tâche].weighted` (et par catégorie de la tâche) porte `policy` (id et coefficients) et la note « indicateur de budget interne, pas une mesure physique ». La politique de consommation du budget n'est pas touchée.
- **Regroupements.** Les groupes sont des objets sans prototype et les tables d'actions sont lues par propriété propre : une tâche, une action ou un modèle appelé `constructor`, `__proto__` ou `toString` est une donnée. `costCategory()` renvoie `unknown` pour toute action non reconnue (absente, nulle, non textuelle, de casse différente, nom hérité).
- **Reprises.** Une reprise est une production d'une révision > 1, c'est-à-dire après un refus de livraison. Ce n'est pas la preuve d'un défaut du produit : l'origine (produit, environnement, inconnue) est portée par les observations (#3), pas par la catégorie. Une activation échouée suivie d'une nouvelle tentative **sur la même révision** reste de la production et n'est jamais comptée en reprise ; l'appel échoué est compté dans `quality.failedCalls`. Distinguer finement une reprise d'origine environnementale demanderait un événement qui la dise : reporté à l'issue #7.
- **Journaux réels.** `docs/ventilation-couts-journaux-reels.md` : 19 journaux de MYRMIND-BENCH relus en lecture seule, totaux égaux à l'historique.
