# Matrice de conformité : ADAPTIVE contre le moteur 0.4.0

19 décembre 2026. Une ligne par concept ; le détail (objectif, existant, divergences, modifications, bénéfice, protocole) est dans l'[audit](audit-adaptive.md), l'ordre d'intégration dans le [plan](plan-integration-adaptive.md). Aucun comportement n'a été modifié pour établir cette matrice.

**Légende.** *Impl.* : absent · partiel · présent. *Écart* : **créer** (absent) · **généraliser** (existe pour un mode ou un usage) · **enrichir** (existe, champs ou critères manquants) · **corriger** (contredit un principe d'ADAPTIVE). *Validation* : NT non testé · SIM simulation · DET test déterministe (`scripts/ci/`, modèle scripté) · RÉEL campagne sur accès réel. *Risque* : risque de régression si on change le mécanisme (F faible, M modéré, É élevé).

| ID | Concept (page ADAPTIVE) | Fichiers principaux | Impl. | Écart | Validation actuelle | Dépend de | Risque | Phase |
|---|---|---|---|---|---|---|---|---|
| A1 | Services communs, invariant `fixed` (3) | `core/router.mjs`, `core/routing.mjs`, `core/context.mjs`, `strategies/rules.mjs` | partiel | généraliser | DET ; RÉEL (`fixed` seul) | A17 | F | 1 |
| A2 | Mesure de l'efficience, coûts ventilés (4) | `core/measures.mjs`, `core/value.mjs`, `core/resources.mjs`, `core/diagnosis.mjs` | partiel ; issue #9 : dimensions de preuve indépendantes par révision (technique, revue, exigences non évaluées, humain), coût moyen par tâche vérifiée (ensembles qui se recoupent), table ADAPTIVE→CORE avec politique de pondération nommée, catégories de coût dont `unknown` et `capitalisation`, taux brut d'`observed()` nommé `raw*` (`docs/valeur-verifiee-et-couts.md`, **contrat à valider**) ; issue #5 : reprise déduite aussi de la révision, `steer`/`decide`/`split` en coordination, partition vérifiée (`costReconciliation`), coûts par tâche (`costByTask`), testé dans les quatre organisations (`test-costs.mjs`) | enrichir | DET ; RÉEL (rapports du banc) | — | F | 1 |
| A3 | Catalogue d'opérations déterministes (5) | `core/operations.mjs` (autre sens), `adapters/agent.mjs`, `adapters/sandbox.mjs`, `core/checks.mjs` | partiel | créer (catalogue), enrichir (`check`) | DET (matrice, confinement, vérification) ; RÉEL (vérification seule) | A2, A17 | É | 3 |
| A4 | Descripteur d'action, ressource, admissibilité (6) | `core/routing.mjs` `describe`, `core/router.mjs` `eligibility`/`resource` | partiel (admissibilité : présent) | enrichir | DET ; RÉEL (`fixed`) | A2 | M | 2 |
| A5 | Routage coût-qualité, classes de puissance, cascades (7) | `core/routing.mjs` (`multi`, `adaptive`) | partiel | enrichir | DET ; SIM ; pas de RÉEL | A4, A6, A17 | É | 8 |
| A6 | Apprentissage du choix (bêta, Thompson, contextuel) (8) | `core/routing.mjs` `quality`, `core/competency.mjs`, table `observations` | partiel ; issue #2 : seules les observations admissibles alimentent l'estimation (preuve, origine, doublons ; `docs/observations-competence.md`) | **corriger** (fait, #2), puis enrichir | DET (`test-observations`) ; SIM ; pas de RÉEL | A2, A11, A17, A18 | É | 1 (correction faite), 8 |
| A7 | Context Engine, paquet ciblé (9) | `core/context.mjs`, `core/sessions.mjs`, `adapters/agent.mjs` | partiel | enrichir | DET ; RÉEL (utilisé, apport non mesuré) | A2, A9 | É | 4 |
| A8 | Recherche hybride, index de code (10) | `core/search.mjs`, `app/wiki.mjs` | partiel | enrichir (lexical, symboles), créer (sémantique, RRF, incrémental) | DET ; pas de mesure d'utilité | A7, A17, stockage | M (lexical) à É (sémantique) | 5 |
| A9 | Compression, déduplication, cache, checkpoints (11) | `core/knowledge.mjs` (dédup revendications), `core/sessions.mjs`, `core/resources.mjs` | partiel | créer (compression, dédup extraits), enrichir (cache) | DET (sessions, dédup de revendications) | A2, A7 | É | 4 |
| A10 | Trois mémoires (12) | `core/knowledge.mjs`, `events`, `observations`, `app/storage.mjs`, `app/skills.mjs` | sémantique : présent ; épisodique, procédurale : partiel | généraliser (épisodique), enrichir (procédurale) | DET (`test-knowledge`, `test-storage`) ; RÉEL (stockage, consentement) | A11, A17 | M | 6 |
| A11 | Trajectoires, méthodes, promotion (13) | `core/loop.mjs` (`fix-`), `core/knowledge.mjs` (`promotions`, `failureClaim`, `checkClaim`) | partiel ; issue #3 : les revendications d'échec disent leur origine (`docs/origine-des-echecs.md`) | généraliser (épisodes), créer (consolidation, préconditions, révision), **corriger** (origine des échecs : faite, #3 ; promotion : à faire) | DET (`fix-`) ; **pas de RÉEL** (réparation non exercée) | A2, A6, A17, A18 | É | 1 (correction), 6, 7 |
| A12 | Bénéfice marginal, régulation (14) | `core/loop.mjs`, `strategies/delegation/benefit.mjs`, `strategies/hive/homeostasis.mjs`, `core/resources.mjs` | partiel (par mode) | généraliser | SOLO : DET + RÉEL (1 run) ; DELEGATION et HIVE : DET + RÉEL (palier 1) ; TEAM : aucun | A2, A11, A17, A18 | É | 1 (journalisation), 9 |
| A13 | SOLO : itérer si utile (15) | `core/loop.mjs`, `core/diagnosis.mjs`, `strategies/index.mjs` | présent ; issue #4 : `loop.decided.proof` dit qui répond du contrôle (`docs/niveaux-de-preuve.md`) | enrichir (libellé : fait, #4 ; escalade de ressource) | DET (13 + 9) ; RÉEL (1 run, réparation non exercée) | A12, A5 | M | 1, 10 |
| A14 | DELEGATION : direct ou réparti (15) | `strategies/delegation/`, `core/batches.mjs` | partiel | enrichir | DET ; RÉEL (palier 1) | A12, A9 | É (isolation) | 10 (lot futur) |
| A15 | TEAM : échanges utiles (16) | `core/social.mjs`, `strategies/team/`, `strategies/directives.mjs` | partiel | enrichir | DET ; RÉEL (palier 1) | A3, A12 | M | 10 (lot futur) |
| A16 | HIVE : pression locale, hystérésis (16) | `strategies/hive/` | partiel (régulation présente ; seuils appris absents) | enrichir | DET ; RÉEL (palier 1, essai 0.3.71) | A12, A6 | É | 10 (lot futur) |
| A17 | Événements et garanties (17) | `core/state.mjs`, `core/db.mjs`, `core/migrate.mjs`, `core/runtime.mjs` | partiel | enrichir (versions), créer (`operation.result`, `efficiency.decision`) | DET (reprise sans doublon) ; fuite de secrets dans le journal : `core/secrets.mjs` (détection par valeur, traitement par classe de champ : masquer le descriptif, refuser le structurel et l'exécutable, avant toute exécution ; hachage historique conservé, journal d'avant testé) + `scripts/ci/test-secrets.mjs` (issue #10, `docs/secrets-journal.md` ; sauvegardes : #18) | — | M | 1 |
| A18 | Mode d'observation (17, 19) | — (précédent : réducteurs vides de `check.recorded`, `loop.decided`) | absent | créer | NT | A17 | F | 1 |
| A19 | Protocole de validation A–F (18) | `MYRMIND-BENCH` (plans, isolation, jugement, évaluateurs) | partiel | enrichir | banc : 54 tests ; un scénario complet sur les quatre modes | toutes | — | chaque phase |
| A20 | Politique AUTO (19) | — | absent | créer | NT | A6, A12 | F | 11 (facultative) |

## Lecture rapide

- **Conformes ou presque** : services de routage et de contexte (A1), admissibilité (A4), mémoire sémantique (A10), boucle SOLO (A13).
- **À corriger d'abord** (intégrité des données d'apprentissage) : observations non qualifiées (A6), origine absente des revendications d'échec (A11), libellé « satisfait » (A13). Sans cela, tout apprentissage ultérieur apprendrait de données fausses.
- **Aucun mécanisme propre à ADAPTIVE n'a de validation RÉELLE.** Les validations réelles existantes concernent le socle.
- **Absents** : catalogue de procédures (A3), mode d'observation (A18), AUTO (A20), index persistant, symboles, sémantique et fusion (A8), compression et synthèse (A9).
- **Divergences fondatrices** (détail dans l'audit §3) : fenêtre de progression de SOLO, replanification unique par lot de DELEGATION, vocabulaire des coûts CORE/ADAPTIVE, promotion automatique des connaissances, taxonomie des messages TEAM.

## Garde-fous de non-régression (phase 1)

| Garde-fou | Rôle | Fichiers | État |
|---|---|---|---|
| Références expérimentales des décisions (issue #1) | Comparer avant/après les décisions des quatre organisations (affectations, ressources, observations, arbitrages) sur 33 cas du simulateur, sans appel réel ni horloge | `scripts/ci/core/references.mjs`, `scripts/ci/references/sim-decisions.json`, `scripts/ci/test-references.mjs`, `scripts/update-references.mjs`, `docs/references-experimentales.md` | fait ; DET (7 tests) |
