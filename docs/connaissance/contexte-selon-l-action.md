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
| `split` | DELEGATION | **aucun code** : l'activation n'a pas de tâche propre, le titre, les fichiers et le domaine sont dans la brief | aucun | rien à sélectionner (la part de 13 % de l'audit n'est donc pas du code ; voir limites) |
| `organize`, `steer`, `decide`, `consolidate`, `integrate` | selon l'organisation | **aucun code de tâche** (sans tâche, ou moteur sans modèle) | aucun | rien à sélectionner |

Le SOLO n'a ni `reply`, ni `discuss` : le mécanisme y est sans effet (testé : même mission en `off`, `observe` et `on`).

## Politique v1 (conservatrice, déterministe, sans appel de modèle)

Le code d'un `reply` est remplacé par la **liste des fichiers avec leur taille** et la façon de les demander (`read`) si **toutes** les conditions tiennent ; sinon le contexte complet, avec la raison journalisée :

1. l'action est `reply` et l'appel a une tâche ;
2. le code montré fait au moins `MIN_CODE_CHARS` = 20 000 caractères (en dessous, retirer économise moins que le tour de lecture qu'il peut coûter : un appel porte ≈ 10 000 jetons, ≈ 40 000 caractères, avant son prompt) ;
3. le bloc `messages` (la demande) existe et n'est pas vide ;
4. la demande ne nomme aucun fichier montré (chemin ou nom de base), ni mot en forme de fichier (`x.py`), ni bloc de code, ni numéro de ligne, ni `function`, `method`, `bug`, `error`, `stack`.

**Reste inchangé, ligne pour ligne :** consigne de l'action, objectif, tâche, demande, wiki, règles, droits, critères, liste des fichiers du projet (testé : toutes les lignes hors code sont conservées). Le texte des fichiers est le seul bloc remplacé.

**Lecture complémentaire.** Le modèle garde son `read`. **Le premier `read` d'un appel dont le code a été retiré redonne tout le code** (dans l'ordre historique), plus ce qui est demandé : l'appel redevient ce qu'il aurait été sans le mécanisme, plus ce seul tour. Jamais deux tours ajoutés par le mécanisme (testé : un second `read` n'ajoute que ce qu'il demande).

**Indépendance.** Le mécanisme est `selection` (`params.adaptive.selection`), distinct de `context` (ordre des blocs). Chacun a son `off`/`observe`/`on` ; toute combinaison est testée, et les deux représentations (historique, stable) partent de la même sélection de fichiers, donc la prédiction de `observe` pour l'ordre reste exacte quand la sélection est active.

## Mesures

`report().contextSelection`, séparé de `contextOrder` :

- décisions par action et raison ; en `observe`, les caractères qui auraient été retirés (**borne haute**, si le modèle ne lisait jamais) ;
- en `on` : caractères retirés, **taux de lecture** (appels qui ont demandé à lire / appels retirés), et **coût des tours de lecture** : leur prompt complet (qui porte le code à nouveau) et, si le fournisseur les déclare, leurs jetons pondérés (`null` sinon : jamais devinés) ;
- `economy.claimed: false` : aucune économie n'est affirmée ; elle se lira sur les jetons pondérés d'une comparaison `off`/`on` (issue #31), lectures comprises.

En `observe`, le modèle voit tout : le taux de lecture n'y est pas mesurable. Il ne l'est qu'en `on`.

## Simulation (aucun appel réel)

`scripts/audit/selection-simulation.py` sur les 19 journaux du banc : **4 appels `reply`, tous TEAM**, ≈ 60 600 caractères de prompt, ≈ 14 700 jetons de code estimés (97 % du prompt, part de l'audit) pour un coût pondéré moyen de 33 500. Point d'équilibre **p\* ≈ 0,44** : la politique ne gagne que si moins de 44 % des réponses retirées appellent ensuite une lecture. C'est une **estimation (S)**, sur quatre appels ; le taux réel et la qualité des réponses se mesureront en `on` dans l'issue #31.

## Limites et risques

- Le texte des messages n'est pas dans les journaux : la simulation donne le périmètre candidat, pas la part que les règles de prudence retireraient.
- Quatre `reply` observés seulement, tous TEAM : rien n'est établi pour DELEGATION et HIVE hors tests de décision.
- Une réponse faite sans voir le code peut être fausse : les garde-fous sont la demande qui nomme un fichier, le seuil de taille, et la restauration complète au premier `read`. La qualité reste à comparer (issue #31) ; une économie qui augmente les reprises n'en est pas une.
- Les actions `produce`, `repair`, `explore`, `verify` et `discuss` ne sont pas concernées par cette politique ; les envisager exigerait des mesures de qualité préalables.
- L'écart de l'audit pour `split` (13 % de l'entrée de DELEGATION) reste à expliquer : le code courant n'y montre aucun code.
