# Mode d'observation ADAPTIVE (issue #8)

Chaque mécanisme adaptatif (`routing`, `context`, `estimation`, `verification`, cf. `MECHANISMS` dans `core/adaptive.mjs`) a un état par mission : `params.adaptive = { <mécanisme>: 'off' | 'observe' | 'on' }`.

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

Aucun recommandeur n'existe en production : en `observe`, rien n'est journalisé tant qu'un mécanisme n'est pas implémenté (les tests en enregistrent un fictif). Pas d'estimation de gain, pas de routage appris (issue #16 et suivantes).
