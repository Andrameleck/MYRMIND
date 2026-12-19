# Composition de l'entrée d'un appel cognitif (issue #6)

**But : mesurer, pas optimiser.** Le texte envoyé n'est pas modifié (aucune compression, aucun tri). Les mesures sont les mêmes dans les quatre organisations : elles sont prises par l'adaptateur commun et le contexte commun, pas par une stratégie.

## Ce qui est mesuré

Chaque appel à un modèle journalise, dans `usage.composition` de `activation.finished` (même quand l'appel échoue) :

| Classe | Contenu |
|---|---|
| `engine` | instructions du moteur : consigne de l'action, règles générales, format de réponse, outils, vocabulaire des opérations proposées |
| `objective` | l'objectif de la mission |
| `task` | l'intitulé de la tâche et sa révision |
| `organisation` | ce qui est propre à l'organisation et au rôle : consigne (`brief`) d'un orchestrateur, d'un pair HIVE, d'un découpage ; vocabulaire d'ordres ; fiches de profils et règles de travail |
| `wiki` | connaissances du wiki retenues pour l'appel, et la liste de celles omises faute de place |
| `messages` | messages reçus par l'agent |
| `code` | liste des fichiers du projet, fichiers livrés ou donnés à lire, fichiers demandés à un tour suivant |
| `history` | reprise d'une tâche : ce que la vérification a dit, consigne de reprise, résultat de la vérification du moteur, « où vous en êtes » d'une session neuve |
| `skills` | catalogue de compétences proposé |
| `unattributed` | texte qu'on n'a pas pu rattacher à une classe : jamais deviné |

Le fournisseur n'a pas de classe : ce qu'il ajoute n'est pas observable en pièces.

## Exact, estimé, indisponible

- **Exact** : le nombre de caractères de chaque bloc (c'est le texte envoyé), les séparateurs, le total (= `usage.promptChars`), le nombre de requêtes de l'adaptateur et la part renvoyée plusieurs fois.
- **Estimé** : les jetons d'un bloc, `caractères / 4` (l'estimation du paquet de contexte, pas un tokenizer).
- **Mesuré** : l'entrée déclarée par le fournisseur (`usage.input`), quand il la donne ; `providerContext` quand il le dit.
- **Reste** (`remainder`) : entrée mesurée moins l'estimation de ce que MYRMIND a envoyé. Il contient les instructions du client, ses outils, l'historique d'une session reprise, le contexte du fournisseur et l'erreur de l'estimation. **Il n'est pas décomposé** : sa composition interne n'est pas observable et n'est pas déduite.
- **Indisponible** : un appel sans composition (journal antérieur, adaptateur de substitution) est compté à part (`unavailable`) ; une entrée non mesurée donne un reste `null`, jamais zéro. Les journaux antérieurs qui n'ont que `promptChars` sont exposés dans `totalOnly` (total exact, pas de pièces).
- **Aucun double compte** : les blocs et leurs séparateurs sont le prompt, sans recouvrement ; `byCostCategory` répartit les mêmes blocs (un appel, une catégorie) ; l'estimation propre du contexte (`contextAdded`) est vérifiée contre ses blocs (`contextAgrees`).

## Résultat sur les journaux réels (lecture seule)

`node scripts/costs-from-journals.mjs <MYRMIND-BENCH/results>` : aucun de ces journaux n'a de composition (ils précèdent la mesure). Leur longueur de prompt est connue :

| Journal | Appels | Prompt (caractères) | ≈ jetons envoyés | Entrée mesurée | Reste |
|---|---:|---:|---:|---:|---:|
| essai SOLO 0.4.0 | 1 | 7 772 | 1 943 | 12 129 | 10 186 |
| palier 1, SOLO | 1 | 7 772 | 1 943 | 7 649 | 5 706 |
| palier 1, HIVE | 10 | 373 519 | 93 380 | 230 273 | 136 893 |
| palier 1, TEAM | 19 | 926 346 | 231 587 | 415 222 | 183 635 |
| palier 1, DELEGATION | 31 | 1 078 417 | 269 605 | 552 536 | 282 931 |
| essai HIVE 0.3.71 | 4 | 71 301 | 17 826 | 47 869 | 30 043 |

Pour l'essai SOLO, le constat de l'issue est confirmé : de 12 129 jetons d'entrée, environ 1 900 sont du texte construit par MYRMIND et environ 10 200 sont du reste, hors de son contrôle. Pour le même texte, le reste varie de 5 706 (palier 1) à 10 186 (essai), ce qui montre que l'entrée mesurée dépend aussi du client ou de la session. Cela confirme l'hypothèse sur un journal de plus, sans la démontrer : un reste ne dit pas ce qu'il contient.

## Limites

- Le nombre d'activations journalisées n'est pas celui des requêtes internes du fournisseur : un client avec outils peut en faire plusieurs par activation. `requests` compte les requêtes de l'adaptateur (un tour de lecture de fichiers en ajoute une), pas celles du fournisseur.
- Une vérification exécutée au sein d'une activation de production (la commande de contrôle que l'auteur propose) n'a pas de mesure indépendante : sa part n'est pas séparée de l'activation. À traiter avec les événements de l'issue #7.
- Les jetons par bloc sont une estimation uniforme (4 caractères par jeton) : pas la même pour du code, du JSON ou du français.
- Une session reprise chez le fournisseur porte un historique qui n'est pas dans ce prompt : il est dans le reste.
- L'attribution de la classe `organisation` suit l'origine du texte (consigne d'organisation) ; la consigne d'une reprise est rangée en `history`.
- Aucune compression, aucun tri du contexte : ce sera décidé d'après ces mesures.

Tests : `scripts/ci/test-composition.mjs` (prompts de référence identiques avant/après dans les quatre organisations ; composition de chaque appel ; mesures partielles ; requêtes répétées).
