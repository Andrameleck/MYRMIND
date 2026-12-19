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

- **Exact** : le nombre de caractères de chaque bloc (c'est le texte envoyé), les séparateurs, le total du prompt final (= `usage.promptChars`), le nombre de tentatives de requête de l'adaptateur, le volume cumulé envoyé et la part renvoyée, par classe.
- **Estimé** : les jetons d'un bloc, `caractères / 4` (l'estimation du paquet de contexte, pas un tokenizer).
- **Déclaré** : l'entrée annoncée par le fournisseur (`usage.input`), quand il la donne ; `providerContext` quand il le dit. **Un chiffre par encodage** (tokenizer) : des jetons de tokenizers différents ne s'additionnent pas, ni pour l'entrée déclarée, ni pour le contexte du fournisseur, ni pour l'écart ; les caractères, eux, s'additionnent. Une entrée n'est déclarée en entier que si chaque tentative de l'appel a déclaré la sienne ; sinon elle est *partielle* : ce qui est connu est conservé (`known`), le total reste inconnu (`value: null`).
- **Écart** (`remainder`, par encodage) : différence entre une mesure *déclarée* (l'entrée annoncée par le fournisseur) et une *estimation* (ce que MYRMIND a envoyé, en caractères divisés par 4). Ce n'est pas une mesure du contexte imposé par le client ou le fournisseur : il contient aussi l'erreur de l'estimation, l'effet de la mise en cache et de la session, et des requêtes que l'adaptateur ne voit pas. **Il n'est pas décomposé**, et sa composition n'est pas déduite.
- **Indisponible** : un appel sans composition (journal antérieur, adaptateur de substitution) est compté à part (`unavailable`) et n'a pas d'écart ; une entrée non déclarée ou partielle donne un écart `null`, jamais zéro. Les journaux antérieurs qui n'ont que `promptChars` sont exposés dans `totalOnly`, par encodage : la longueur du prompt *final* est exacte, mais **le volume cumulé envoyé n'est pas connu** (un appel a pu faire plusieurs requêtes) ; l'écart y est donc nommé `remainderIfOneRequestEach` (valable seulement si chaque appel n'a fait qu'une requête). Deux prompts de même longueur ne sont pas présumés identiques.
- **Tentatives.** Chaque invocation effective du client est comptée au moment où elle est faite : première requête, requête qui porte les fichiers demandés, nouvelle requête après une session perdue, requête qui a échoué. `requests.answered` dit seulement qu'une réponse est revenue ; qu'un fournisseur ait *reçu* une requête qui a échoué n'est pas observable (`requests.unconfirmed`, `sent.unconfirmedChars`). Une tentative n'est pas une réception confirmée.
- **Retransmissions.** Trois choses sont distinguées : la composition du prompt final (`classes`, comptée une fois), le volume cumulé de toutes les tentatives (`sent`, par classe, séparateurs à part) et le volume renvoyé (`sent.byClass[k].resent` : ce que les tentatives ont porté en plus d'un exemplaire du prompt final). On lit ainsi si les répétitions viennent des instructions du moteur, du wiki, du code, de l'historique ou des messages. Les totaux se réconcilient : classes + séparateurs = volume cumulé ; renvoyé = cumulé − prompt final.
- **Aucun double compte** : les blocs et leurs séparateurs sont le prompt, sans recouvrement ; `byCostCategory` répartit les mêmes blocs (un appel, une catégorie) ; l'estimation propre du contexte (`contextAdded`) est vérifiée contre ses blocs (`contextAgrees`).

## Résultat sur les journaux réels (lecture seule)

`node scripts/costs-from-journals.mjs <MYRMIND-BENCH/results>` : aucun de ces journaux n'a de composition (ils précèdent la mesure). Leur longueur de prompt est connue :

| Journal | Appels | Prompt final (caractères) | ≈ jetons estimés | Entrée déclarée | Écart (si une requête par appel) |
|---|---:|---:|---:|---:|---:|
| essai SOLO 0.4.0 | 1 | 7 772 | 1 943 | 12 129 | 10 186 |
| palier 1, SOLO | 1 | 7 772 | 1 943 | 7 649 | 5 706 |
| palier 1, HIVE | 10 | 373 519 | 93 380 | 230 273 | 136 893 |
| palier 1, TEAM | 19 | 926 346 | 231 587 | 415 222 | 183 635 |
| palier 1, DELEGATION | 31 | 1 078 417 | 269 605 | 552 536 | 282 931 |
| essai HIVE 0.3.71 | 4 | 71 301 | 17 826 | 47 869 | 30 043 |

Ces journaux n'ont qu'un encodage (`gpt-6.1-sol`). Pour l'essai SOLO, l'entrée déclarée est de 12 129 jetons et le prompt final fait 7 772 caractères, soit environ 1 900 jetons estimés : l'écart est d'environ 10 200 jetons. Les deux prompts SOLO (essai et palier 1) ont la même longueur, 7 772 caractères, mais rien ne permet d'affirmer qu'ils sont identiques ; leurs entrées déclarées diffèrent (12 129 et 7 649). Cela est compatible avec l'hypothèse de l'issue (l'essentiel de l'entrée est hors du texte construit par MYRMIND), sans la démontrer : l'écart mêle l'erreur de l'estimation, le cache, la session et ce que le client ajoute, et rien ne permet de les séparer. Pour les journaux à plusieurs appels, le volume cumulé n'est pas connu : la colonne est valable si chaque appel n'a fait qu'une requête.

## Limites

- Le nombre d'activations journalisées n'est pas celui des requêtes internes du fournisseur : un client avec outils peut en faire plusieurs par activation. `requests.attempts` compte les invocations du client par l'adaptateur (un tour de lecture de fichiers, ou une session perdue, en ajoute une), pas les requêtes internes du fournisseur.
- Une vérification exécutée au sein d'une activation de production (la commande de contrôle que l'auteur propose) n'a pas de mesure indépendante : sa part n'est pas séparée de l'activation. À traiter avec les événements de l'issue #7.
- Les jetons par bloc sont une estimation uniforme (4 caractères par jeton) : pas la même pour du code, du JSON ou du français.
- Une session reprise chez le fournisseur porte un historique qui n'est pas dans ce prompt : il est dans l'écart.
- L'attribution de la classe `organisation` suit l'origine du texte (consigne d'organisation) ; la consigne d'une reprise est rangée en `history`.
- Aucune compression, aucun tri du contexte : ce sera décidé d'après ces mesures.

Tests : `scripts/ci/test-composition.mjs` (prompts de référence identiques avant/après dans les quatre organisations, dont un cas HIVE à entrée écrite, sans horloge ; composition de chaque appel ; plusieurs tours de lecture ; appel échoué ; session perdue ; mesure partielle ; plusieurs tokenizers ; journaux antérieurs).
