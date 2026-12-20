# Sélection du code selon le besoin informationnel de l'action

**Statut :** à jour (première politique, `observe` et `on` implémentés, `off` par défaut) · **Vérifié :** 2026-12-20 · **Sources :** issue #29, `core/context-selection.mjs`, `adapters/agent.mjs`, `scripts/ci/test-context-selection.mjs`, [audit du contexte](../audit-contexte-phase-2.md) (candidate 2), CORE (contrats d'activation, permissions) et ADAPTIVE (noyau invariant).

## Matrice des besoins informationnels

Établie à partir du code (`core/runtime.mjs`, les stratégies, `adapters/agent.mjs`), **indépendante de l'organisation et du fournisseur** : elle ne lit que l'action. Table exécutable : `NEEDS` dans `core/context-selection.mjs` ; un test vérifie qu'elle couvre exactement les actions du moteur.

| Action | Où elle apparaît | Code de la tâche aujourd'hui | Besoin | Première politique |
|---|---|---|---|---|
| `produce`, `repair`, `explore` | les quatre organisations | montré en entier | **plein** : écrit ou corrige les fichiers, lit le refus | jamais retiré |
| `verify` | les quatre organisations | montré en entier (+ livraison) | **plein** : juge indépendamment ce qu'on lui soumet | jamais retiré (indépendance) |
| `discuss` | TEAM | montré en entier | **plein** (prudence) : une position « avec ce sur quoi elle repose » peut reposer sur le code | jamais retiré |
| `reply` | TEAM, DELEGATION (l'orchestrateur répond à un sous-agent bloqué), HIVE (`help`) | montré en entier (47 019 caractères dont 46 548 de code pour 449 d'instructions dans le témoin) | **à la demande** : répond à un message, souvent depuis la tâche et le wiki, parfois depuis le code | **candidat** : retiré sous conditions (ci-dessous) |
| `split` | DELEGATION | **aucun code** : l'activation n'a pas de tâche propre, le titre, les fichiers et le domaine sont dans la brief | aucun | rien à sélectionner (les 30 000 à 51 000 caractères vus dans les journaux sont un tour de lecture demandé par le modèle ; voir « L'écart de `split` ») |
| `organize`, `steer`, `decide`, `consolidate`, `integrate` | selon l'organisation | **aucun code de tâche** (sans tâche, ou moteur sans modèle) | aucun | rien à sélectionner |

Le SOLO n'a ni `reply`, ni `discuss` : le mécanisme y est sans effet (testé : même mission en `off`, `observe` et `on`).

## Politique v1 (conservatrice, déterministe, sans appel de modèle)

Le code d'un `reply` est remplacé par la **liste des fichiers avec leur taille** et la façon de les demander (`read`) si **toutes** les conditions tiennent ; sinon le contexte complet, avec la raison journalisée :

1. l'action est `reply` et l'appel a une tâche ;
2. le code montré fait au moins `MIN_CODE_CHARS` = 20 000 caractères (voir « Le seuil de 20 000 caractères ») ;
3. le bloc `messages` (la demande) existe et n'est pas vide ;
4. la demande ne nomme aucun fichier montré (chemin ou nom de base), ni mot en forme de fichier (`x.py`), ni bloc de code, ni numéro de ligne, ni `function`, `method`, `bug`, `error`, `stack`.

**Reste inchangé, ligne pour ligne :** consigne de l'action, objectif, tâche, demande, wiki, règles, droits, critères, liste des fichiers du projet (testé : toutes les lignes hors code sont conservées). Le texte des fichiers est le seul bloc remplacé.

**Lecture complémentaire.** Le modèle garde son `read`. **Le premier `read` d'un appel dont le code a été retiré redonne tout le code** (dans l'ordre historique), plus ce qui est demandé : l'appel redevient ce qu'il aurait été sans le mécanisme, plus ce seul tour. Le code n'y figure qu'**une fois** : un fichier déjà redonné et demandé de nouveau n'est pas renvoyé, la réponse dit « (already shown above) » (testé) ; un fichier jamais donné est traité comme avant. Jamais deux tours ajoutés par le mécanisme.

## Le seuil de 20 000 caractères

Valeur **choisie, pas optimale**, tracée : journalisée avec chaque décision (`usage.selection.minChars`) et rapportée par `report().contextSelection.threshold`, pour qu'une valeur ultérieure se compare à celle-ci. Origine : 20 000 caractères ≈ 5 000 jetons (4 caractères par jeton). Retirer C jetons ne rapporte que si la part p des appels qui lisent ensuite reste sous C / (F + P), où F est le coût fixe d'un appel (le client ajoute en médiane 10 348 jetons, p10 4 426, p90 17 688 : audit §2.4) et P le prompt qui reporte le code (P ≥ C). À 5 000 jetons : p < 0,33 au mieux avec F médian (0,53 avec F au p10) ; à 40 000 caractères : p < 0,49 au mieux. En dessous de 20 000 caractères, même un modèle qui ne lit jamais économise moins de la moitié du coût fixe médian de l'appel qu'il peut coûter. À réviser avec les mesures de l'issue #31.

**Indépendance.** Le mécanisme est `selection` (`params.adaptive.selection`), distinct de `context` (ordre des blocs). Chacun a son `off`/`observe`/`on` ; toute combinaison est testée, et les deux représentations (historique, stable) partent de la même sélection de fichiers, donc la prédiction de `observe` pour l'ordre reste exacte quand la sélection est active.

## Mesures

`report().contextSelection`, séparé de `contextOrder` :

- décisions par action et raison ; en `observe`, les caractères qui auraient été retirés (**borne haute**, si le modèle ne lisait jamais) ;
- en `on` : caractères retirés, **taux de lecture** (appels qui ont demandé à lire / appels retirés), et le **coût complet de la lecture**, tour par tour : le tour qui *demande* (il n'existe que parce que le code a été retiré : un prompt sans le code et la réponse qui demande), le tour qui *reporte* le code (tout le prompt, le code et la réponse) et la somme de tous les tours des appels retirés (`allRoundsOfAppliedCalls`), à opposer aux mêmes appels en `off`. Jetons pondérés si le fournisseur les déclare, `null` sinon : jamais devinés ;
- `economy.claimed: false` : aucune économie n'est affirmée ; elle se lira sur les jetons pondérés d'une comparaison `off`/`on` (issue #31), lectures comprises.

En `observe`, le modèle voit tout : le taux de lecture n'y est pas mesurable. Il ne l'est qu'en `on`.

## Simulation (aucun appel réel)

`scripts/audit/selection-simulation.py` sur les 19 journaux du banc : **4 appels `reply`, tous TEAM**, ≈ 60 600 caractères de prompt, ≈ 14 700 jetons de code estimés (97 % du prompt, part de l'audit) pour un coût pondéré moyen de 33 500. Point d'équilibre **p\* ≈ 0,44** : la politique ne gagne que si moins de 44 % des réponses retirées appellent ensuite une lecture. **C'est une estimation expérimentale (S), non validée**, calculée sur quatre appels avec une part de code supposée (97 %) : ce n'est pas un paramètre du mécanisme et aucune décision ne la lit. Le taux réel de lecture et la qualité des réponses se mesureront en `on` dans l'issue #31.

## Limites et risques

- Le texte des messages n'est pas dans les journaux : la simulation donne le périmètre candidat, pas la part que les règles de prudence retireraient.
- Quatre `reply` observés seulement, tous TEAM : rien n'est établi pour DELEGATION et HIVE hors tests de décision.
- Une réponse faite sans voir le code peut être fausse : les garde-fous sont la demande qui nomme un fichier, le seuil de taille, et la restauration complète au premier `read`. La qualité reste à comparer (issue #31) ; une économie qui augmente les reprises n'en est pas une.
- Les actions `produce`, `repair`, `explore`, `verify` et `discuss` ne sont pas concernées par cette politique ; les envisager exigerait des mesures de qualité préalables.


## L'écart de `split` (13 % de l'entrée de DELEGATION dans l'audit)

**Établi** (code et journaux, sans appel réel) : un `split` n'a pas de tâche propre (`strategies/delegation/index.mjs` : `thread: split-<id>`, pas de `task`), donc `call.writeSet` est vide et l'adaptateur n'y montre aucun code. Les journaux du banc (`palier1-A-hydrosim-base-subagents-r1`) contiennent quatre `split` sans tâche (`task = null`) avec `promptChars` de 31 028 à 50 969 : c'est **la longueur de la dernière requête**, après un tour de lecture (`read`) demandé par le modèle, qui reporte le code (même mécanisme que le `decide` de HIVE ; reproduit avec un faux client dans `test-context-selection.mjs` : première requête < 5 000 caractères, seconde > 40 000, `promptChars` = la seconde). **Non établi** : le contenu des réponses n'est pas dans les journaux, donc que les modèles aient lu précisément ces fichiers reste une inférence (cohérente, non prouvée). Conséquence : ces 13 % relèvent du comportement de lecture des modèles, hors de la politique actuelle ; la lecture à la demande est déjà là, et c'est elle que l'issue #31 mesurera.
