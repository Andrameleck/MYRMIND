# Mode d'observation ADAPTIVE (issue #8)

Chaque mécanisme adaptatif (`routing`, `context`, `selection`, `estimation`, `verification`, cf. `MECHANISMS` dans `core/adaptive.mjs`) a un état par mission : `params.adaptive = { <mécanisme>: 'off' | 'observe' | 'on' }`.

| État | Effet |
|---|---|
| `off` (défaut, aussi sans le paramètre) | le mécanisme n'est pas consulté ; rien n'est journalisé |
| `observe` | le mécanisme formule une recommandation, **journalisée et appliquée par rien** ; aucune décision ne la lit |
| `on` | le mécanisme pourra appliquer sa recommandation. Aucun mécanisme n'est implémenté : `on` est **refusé à la création de la mission** (`adaptive.<m>: not implemented, it can not be on`) ; rien n'est déclaré actif sans l'être |

## Événements (format 1, journal de format 2 seulement)

- `recommendation.recorded` : `mechanism`, `mode: 'observe'`, `applied: false`, `source` (l'événement et la clé de commande observés), `subject`, `recommended`, `basis`, `estimate` (au plus `{kind: 'theoretical'}`, jamais une économie), `unavailable`.
- `recommendation.outcome` : écrit quand la tâche visée est acceptée ou refusée ; `applied: false`, `observed.verdict`, `gain: {kind: 'unmeasured'}` : la recommandation n'ayant pas été appliquée, aucun gain ne peut être dit réalisé.
- La **décision réellement appliquée** reste `efficiency.decision` (#7), inchangé : recommandation, décision et résultat sont trois événements distincts.

Ces deux événements sont **descriptifs** (séquence logique, `core/sequence.mjs`) : ils n'avancent ni les identifiants, ni les tirages, ni la fraîcheur. Projections vides. Ils partent dans la même commande que l'événement observé : idempotents, rejouables, repris sans doublon. Un journal de format 1 n'en reçoit jamais.

## Garanties

- Même code pour SOLO, DELEGATION, TEAM et HIVE (appelé par le moteur), sans fournisseur ni modalité nommés, sans aucun appel à un modèle.
- Un recommandeur lit des copies de données et une base en `SELECT` seulement ; son échec devient une recommandation `unavailable`, jamais une erreur de la mission.
- Équivalence `off` / `observe` testée dans les quatre organisations (même scénario, graine, horloge) : décisions, affectations, budget, résultats, `efficiency.decision` identiques ; mêmes appels et jetons.
- Un test statique vérifie qu'aucun fichier de décision ne nomme ces événements.
- **Réussite brute ≠ preuve** : `findings.passed` compte les contrôles bien terminés, triviaux compris ; `findings.admissible` ne compte que les preuves recevables. `admissibleProofs()` est ce dont un recommandeur apprend ; le mode d'observation ne lit jamais `.passed`.

## Limites

Deux mécanismes sont implémentés : `context` (ordre des blocs, issue #28, voir [la page](connaissance/ordre-des-blocs-du-contexte.md)) et `selection` (code montré selon le besoin de l'action, issue #29, voir [la page](connaissance/contexte-selon-l-action.md)), indépendants l'un de l'autre. Pour les autres, aucun recommandeur n'existe en production : en `observe`, rien n'est journalisé tant qu'un mécanisme n'est pas implémenté (les tests en enregistrent un fictif). Pas d'estimation de gain, pas de routage appris (issue #16 et suivantes).

## Revue de la PR #22

**Isolation d'un recommandeur : des garanties techniques, trois couches.** (1) Il reçoit des **copies de données** (`JSON`) de l'événement et de l'état : aucune référence mutable vers l'état réel, et ce qu'il garde ou modifie ne touche ni la mission ni le journal ; ce qu'il renvoie est copié aussi (une promesse n'est pas une réponse : enregistrée `unavailable`). (2) Son accès à la base est une fonction `query` limitée à **une seule instruction `SELECT`**. (3) La connexion est mise en **`PRAGMA query_only`** pendant l'appel (SQLite refuse lui-même toute écriture, même si une instruction passait la garde), remise en l'état dans un `finally`, et `query` est **révoquée** à la fin de l'appel (une copie gardée ne lit plus rien). Une exception devient une recommandation `unavailable` : la commande observée n'est pas perturbée. Limite : un recommandeur est du code de confiance du même processus (il pourrait modifier des prototypes globaux) ; la garantie couvre l'état de la mission, la base et le journal, pas un code hostile.

**Identité des commandes.** La clé d'une commande compte le journal *physique* (`<mission>:<type>:<lastSeq>`) ; elle diffère donc entre `off` et `observe` (journal plus long), comme elle différait déjà entre les formats 1 et 2. Conséquences analysées : *idempotence et déduplication* : la clé ne sert qu'au moteur pour refuser de faire une commande deux fois, au sein d'un journal ; l'unicité est ce qui compte, et c'est pourquoi la séquence **physique** est gardée (une clé logique ferait entrer en collision deux commandes qui ne produisent que des événements descriptifs). *Reprise* : un enregistrement est atomique avec ses recommandations ; une commande interrompue ne laisse rien, renvoyée elle stocke l'événement et sa recommandation une fois, renvoyée encore c'est un doublon (testé). *Rejeu* : les clés sont dans le journal, le rejeu les conserve. *Références persistantes* : `source.key` d'une décision ou d'une recommandation pointe vers l'`idempotencyKey` d'un événement du même journal (testé). *Corrélation* : `correlation`/`causedBy` n'utilisent pas la clé. *Lecture* : seuls `core/engine.mjs`, `core/db.mjs`, `core/state.mjs` et `core/events.mjs` (source d'une décision d'un journal ancien) nomment une clé ; aucune décision n'en lit une (test statique). L'exclusion des clés dans l'équivalence `off`/`observe` n'est donc pas un masque : le test vérifie en plus que la suite des commandes (types et ordre) est la même, que seules les positions diffèrent, et que deux exécutions identiques donnent les mêmes clés.
