# Audit de conformité : MYRMIND ADAPTIVE contre le moteur 0.4.0

> **Document daté (écrit le 19 décembre 2026, sur le moteur 0.4.0).** Il décrit l'état d'alors, pas celui de 0.6.x : plusieurs écarts relevés ont été traités depuis. Pour l'état courant, voir le code, [ADAPTIVE](connaissance/README.md) et les bilans de jalon. Conservé tel quel, sans modification du fond.

19 décembre 2026. Audit de lecture : aucun comportement du moteur, aucune interface, aucune campagne n'a été modifié ou lancé pour l'écrire. Il complète [la matrice](matrice-conformite-adaptive.md) (une ligne par concept) et précède [le plan d'intégration](plan-integration-adaptive.md). Rien n'est implémenté.

## 1. Périmètre, méthode, limites

**Lu en entier** : `docs/models/MYRMIND_ADAPTIVE_efficience_cognitive.pdf` (21 pages) ; les passages pertinents des cinq documents fondateurs (CORE : escalade, valeur marginale, capitalisation ; SOLO : anti-boucles et progression ; DELEGATION : replanification ; TEAM : boucle de contrôle ; HIVE : messages et besoins). **Code lu** : `core/` (router, routing, context, search, knowledge, measures, resources, sessions, competency, operations, loop, diagnosis, checks, social, plan, state, db), `strategies/` (rules, assign, directives, delegation/benefit, hive/homeostasis, hive/signals, hive/agent, team/posts), `adapters/agent.mjs`, `app/wiki.mjs`, `app/skills.mjs`, `app/storage.mjs`, `core/runtime.mjs`. **Tests exécutés** : `node --test scripts/ci/*.mjs` → 210 réussis, 0 échec (19 décembre 2026).

**Limites.** Je n'ai pas relu intégralement les cinq documents fondateurs : les divergences signalées ci-dessous portent sur les clauses que j'ai vérifiées, pas sur une relecture exhaustive. Les chiffres de la figure 1 d'ADAPTIVE (tokens pondérés des quatre modes au palier 1) sont repris du document, non recalculés ici. HIVE : je n'ai pas relu `strategies/hive/index.mjs` ligne à ligne pour vérifier l'absence de rôle central permanent ; c'est à faire au lot HIVE.

**Vocabulaire.**
- *Implémentation* : **absent** · **partiel** (une partie du concept, ou limité à un mode) · **présent** (conforme, à généraliser ou à mesurer) · **conforme**.
- *Validation* : **non testé** · **simulation** (`sim/`, journal scripté) · **déterministe** (tests `scripts/ci/`, modèle scripté) · **réel** (campagnes MYRMIND-BENCH sur accès réel).
- *Nature de l'écart* : **à créer** (absent) · **à généraliser** (existe pour un mode ou un usage) · **à enrichir** (existe, champs ou critères manquants) · **à corriger** (existe mais contredit un principe d'ADAPTIVE).

**Aucune expérimentation réelle ne valide aujourd'hui un mécanisme propre à ADAPTIVE.** Les campagnes réelles (paliers 0, 0 bis, 1, essais HIVE 0.3.71 et SOLO 0.4.0) ont toutes utilisé un routage `fixed` ; elles valident le socle (mesure, contexte, sessions, journal), pas le routage appris, la recherche hybride ou la mémoire procédurale.

## 2. Constats transversaux

1. **Le socle est déjà largement aligné.** Journal d'événements idempotent (`events.idempotency_key` unique), mesures inconnues conservées à `null` (`core/measures.mjs`), routage décidé et journalisé avec candidats et refus (`routing.decided`), contexte construit automatiquement et journalisé (`context.built`), connaissances à statuts dérivés de preuves. ADAPTIVE précise surtout ce qu'il faut généraliser, enrichir et mesurer, pas une architecture à construire.
2. **L'intégrité statistique n'est pas garantie aujourd'hui (à corriger avant tout apprentissage).** (a) `competency.observed` (`core/tasks.mjs`) enregistre `ok = verdict pass/fail` pour tout verdict, y compris une auto-revue (`method: 'self'`) et un échec dû à l'environnement ; `routing.quality()` et `competency.level()` ne lisent que `ok` et ignorent `method`. (b) `checkClaim`/`failureClaim` (`core/knowledge.mjs`) écrivent une revendication `failure` sans l'origine ni la certitude du diagnostic, alors que `check.recorded` les porte depuis 0.4.0. Un échec `localhost` d'avant 0.3.72 se lirait comme un échec de produit. ADAPTIVE (p. 4, p. 8) interdit exactement cela.
3. **Où part le coût : mesuré sur un seul run, hypothèse à confirmer.** Dans l'essai SOLO 0.4.0 (HydroSim, un appel) : 12 129 jetons d'entrée, 13 110 de sortie, soit 77 679 pondérés dont 84 % pour la sortie (5 × 13 110). Le paquet de contexte de MYRMIND a injecté 131 jetons (estimation) ; l'invite construite par l'adaptateur fait 7 772 caractères (≈ 1 900 jetons à 4 car./jeton), contre 12 129 jetons d'entrée mesurés : l'essentiel de l'entrée n'est pas sous le contrôle du Context Engine. Conséquence : avant d'investir dans la compression, **mesurer la composition de l'entrée** (invite, contexte, surcoût du client) et arbitrer entre contexte, effort/sortie et procédures déterministes.
4. **Le bénéfice marginal existe en trois morceaux incompatibles.** SOLO : `core/loop.mjs` (règles à seuils, sur ce que les contrôles mesurent). DELEGATION : `strategies/delegation/benefit.mjs` (gain de durée contre coût de planification et de mise en place, en « appels », non calibré). HIVE : `strategies/hive/homeostasis.mjs` (population cible N\*, hystérésis 2/3). TEAM : rien d'équivalent (seulement des bornes de fil). Aucune de ces décisions n'évalue « ne rien faire » ni n'est journalisée sous une forme commune.
5. **Pas de mode d'observation (shadow).** Rien ne permet de journaliser une recommandation sans l'appliquer. Le moteur sait déjà ajouter des événements sans effet d'état (réducteurs vides pour `check.recorded` et `loop.decided`, `core/state.mjs`) : le mécanisme est à portée.
6. **Un libellé trompeur (essai SOLO).** `loop.decided` émet `kind: 'satisfied'`, `certainty: 'established'` quand le contrôle non trivial proposé par l'agent a réussi. Cela signifie « le contrôle interne a réussi » ; cela ne dit pas que la commande couvre les exigences de l'utilisateur. Dans l'essai, 9 tests ont réussi pendant que l'évaluation statique perdait 4 points (graphiques dynamiques, que le moteur ne pouvait pas voir). À séparer en deux niveaux (voir A12/A13 et le plan, phase 1).

## 3. Divergences avec les documents fondateurs

- **SOLO (p. 10)** définit `progress = Qverified(t) − Qverified(t−w)` avec `w = 4`, `r = 2`. Le moteur 0.4.0 mesure la progression sur les comptes de tests (`measure`) et les empreintes d'erreur (`stagnationLimit 2`, `repeatLimit 3`) : adaptation sans fenêtre `w` ni mesure de qualité vérifiée générale. Écart assumé, à documenter.
- **ADAPTIVE (p. 15)** dit que, pour une erreur d'environnement, SOLO « privilégie la résolution du blocage ». Le moteur 0.4.0 s'arrête (`kind: environment`) et le dit. C'est conforme à la consigne de 0.4.0 (blocage environnemental = arrêt), mais ADAPTIVE préfère une procédure de diagnostic. À arbitrer avec la mémoire procédurale (A11).
- **DELEGATION** : le fondateur autorise de « redécouper à partir de résultats partiels » ; le moteur ne planifie qu'une fois par lot (`view.activations.filter(a => a.action === 'organize').length < view.batches.length`). ADAPTIVE (p. 15) demande « interdire les boucles, non toute redécomposition ». Écart à corriger au lot DELEGATION.
- **CORE** (p. 9) ventile `Cmission = Cactions + Ccoordination + Cmémoire + Cvalidation + Creprise` ; ADAPTIVE (p. 4) écrit `Cproduction + Ccoordination + Ccontexte + Ccontrôle + Creprise`. Deux vocabulaires pour une même idée ; il faut en fixer un (proposition : celui d'ADAPTIVE, plus fin, avec table de correspondance).
- **Promotion** : ADAPTIVE (p. 13) : pas de promotion automatique après un succès isolé. `promotions()` (`core/knowledge.mjs`) promeut en portée projet, à la clôture, toute revendication de mission `supported`, `validated` ou `disputed`. Le statut dérive des preuves (donc un succès exécuté suffit) : divergence à instruire, sans urgence tant que les méthodes ne portent pas de préconditions.
- **TEAM** : ADAPTIVE (p. 16) liste hypothèse, observation, preuve, objection, demande d'aide, recommandation. Le moteur a huit intentions (`INFORM, ASK, REQUEST, WARN, PROPOSE, CHALLENGE, REFUTE, CONCLUDE`, `core/social.mjs`), la preuve est une liste facultative, et les fils sont bornés (6 contributions, 3 participants, 5 messages non lus, durée de vie 10 min). Pas de contradiction, mais pas de correspondance un à un non plus.
- **HIVE** : conforme sur l'esprit (aucun agent créé hors moteur ou personne, `strategies/rules.mjs` ; seuils de réponse ; signaux à demi-vie ; hystérésis). `profiles.mjs` : l'adaptation des seuils est désactivée. L'effectif cible peut tomber à un agent (`target()` = min de N\*, créneaux de budget, créneaux de travail), conforme à la « ruche d'un seul agent ».

## 4. Audit par concept

Chaque concept : objectif · existant (fichiers) · implémentation · validation · divergences · modifications · dépendances · risques de régression · bénéfice attendu · protocole de mesure.

### A1. Services communs et indépendance organisationnelle (p. 3)
- **Objectif.** Cinq services appelés par n'importe quelle stratégie : analyse déterministe, Cognitive Router, Context Engine, Experience Engine, Efficiency Evaluator. Invariant : une politique `fixed` ne choisit que sa configuration.
- **Existant.** Analyse : `core/diagnosis.mjs`, `core/checks.mjs`, `core/perimeter.mjs`. Router : `core/router.mjs` + `core/routing.mjs`. Contexte : `core/context.mjs`. Expérience : table `observations`, `core/competency.mjs`, `core/knowledge.mjs`. Évaluateur d'efficience : fragments (A12). Les stratégies (`strategies/`) appellent ces services par le moteur commun ; `strategies/rules.mjs` conserve les interdits propres à chaque mode.
- **Implémentation.** Présent pour Router et Context ; partiel pour Expérience et Évaluateur. **Écart : à généraliser.**
- **Validation.** Déterministe : `routing policies are interchangeable, journalled, and the same for the four modes` ; `every mode goes through the same routing, context, sessions and measures`. L'invariant `fixed` est testé (aucun repli silencieux, `routing.mjs`). Réel : `fixed` seulement.
- **Divergences.** Aucune de principe.
- **Modifications.** Nommer l'interface (entrée : descripteur d'action ; sortie : conseil journalisé) sans nouveau moteur ; l'ajouter aux services existants.
- **Dépendances.** A17 (événements).
- **Risque de régression.** Faible si l'interface n'est qu'un enveloppe ; élevé si elle déplace des décisions des stratégies.
- **Bénéfice.** Cohérence, une seule manière de mesurer et d'expliquer une décision.
- **Mesure.** Aucun gain direct ; critère de non-régression (mêmes décisions à politique `fixed`).

### A2. Mesure de l'efficience (p. 4)
- **Objectif.** Valeur vérifiée / ressources ; coût ventilé ; `null` pour l'inconnu ; échec d'environnement ≠ échec cognitif.
- **Existant.** `core/measures.mjs` : appels bruts, tokens par encodage, argent par devise (jamais additionnés), durées (file, exécution, outils), quota, matériel, catégories (`produce/explore/repair → cognitive`, `verify/integrate → validation`, `organize/discuss/reply → organisational`, `consolidate → documentary`), indicateurs par tâche acceptée. `core/resources.mjs` : pondération `input + 5·output + 0,1·cacheRead` (+ `cacheWrite`). `core/diagnosis.mjs` + `check.recorded` : origine d'un échec.
- **Implémentation.** Partiel. **Écarts : à enrichir.** (i) `repair` et `produce` sont dans la même catégorie : la reprise n'est pas isolée. (ii) Pas de catégorie « contexte » (seul `contextAdded` estimé). (iii) « Valeur vérifiée » n'est pas définie : l'indicateur divise par les tâches acceptées, or une tâche peut être acceptée sans preuve externe, ou attendre la personne (`WAITING_USER`). (iv) La composition de l'entrée n'est pas mesurée. (v) L'origine d'un échec n'alimente ni les observations ni les revendications.
- **Validation.** Déterministe : `an unknown measure stays unknown, and unlike things are not added`. Réel : les rapports du banc reposent sur ces mesures (paliers 0 à 1, deux essais). Le rejeu depuis le journal est la base de `view()` et est exercé par la reprise après SIGKILL (`test-solo-loop`).
- **Divergences.** Vocabulaire de coût CORE ≠ ADAPTIVE (§3).
- **Modifications.** Séparer reprise et production par la révision de la tâche (donnée déjà dans le journal) ; ajouter les catégories `contexte` et `contrôle` ; enregistrer la composition de l'entrée quand le fournisseur la donne ; définir `valeur vérifiée` à trois niveaux (contrôle interne, exigences externes, acceptation humaine).
- **Dépendances.** Aucune ; c'est le prérequis de tout le reste.
- **Risque.** Faible : lecture du journal, pas de comportement. Veiller à ne pas compter deux fois.
- **Bénéfice.** Connaître où part le coût avant d'optimiser (constat 3).
- **Mesure.** Rejeu d'un journal existant (paliers 0 à 1, essais) : les totaux par catégorie doivent sommer au total mesuré ; test sur journaux avec mesures manquantes.

### A3. Catalogue d'opérations déterministes (p. 5)
- **Objectif.** Transformer une intention structurée en opération reproductible : recherche ciblée, transformation syntaxique, extraction/conversion, application de patch, vérification. Catalogue versionné (paramètres, préconditions, effets, coût, vérification) ; refus diagnostiqué en cas d'incompatibilité.
- **Existant.** `core/operations.mjs` : matrice d'*opérations par modalité* (`read, write, search, check, shell, network, knowledge.read, knowledge.write, external`) avec `via` (engine ou native). Ce n'est pas un catalogue de procédures : c'est ce que chaque modalité offre. `core/router.mjs` : `KINDS` (`deterministic, procedural, instrumental…`), `route()` renvoie « no model needed » pour ces types. `adapters/agent.mjs` : seule action déterministe exécutable : `verify` et `integrate` (une commande en bac à sable) ; toute autre lève une erreur. `core/checks.mjs` : détection des commandes triviales. `core/batches.mjs` : `joinCheck`. `adapters/sandbox.mjs` : exécution confinée sans réseau.
- **Implémentation.** Partiel. **Écart : à créer** pour le catalogue ; **à enrichir** pour `check`. En modalité gérée, `search` est `null` : un agent ne peut pas demander de recherche au moteur, il doit nommer les fichiers à lire.
- **Validation.** Déterministe : matrice et confinement (`test-modalities`, `test-capabilities`) ; vérification en bac à sable (`test-final-check`, `test-solo-loop`, `test-diagnosis`). Réel : la vérification (`npm test` dans l'essai SOLO). Aucune opération du catalogue (patch, AST, conversion) n'existe.
- **Divergences.** Aucune de principe ; la notion existante d'« opération » désigne un autre niveau (capacité par modalité) : prévoir un nom distinct (« procédure ») pour éviter la confusion.
- **Modifications.** Registre de procédures versionnées (paramètres, préconditions, effets, coût attendu, vérification) ; première procédure : recherche ciblée bornée dans le périmètre de lecture (comble le trou de la modalité gérée) ; application de patch avec base vérifiée. Les procédures restent soumises aux permissions et au périmètre ; aucune élargie.
- **Dépendances.** A2 (coût d'une procédure), A17 (`operation.result`), `core/permissions.mjs`, `core/perimeter.mjs`.
- **Risque.** Élevé s'il touche aux permissions ou à l'écriture : toute procédure doit hériter des gardes existantes (ensemble d'écriture, périmètre). Régressions à surveiller : `nothing is written outside the task…`, `observed changes…`, `nothing is published unobserved…`.
- **Bénéfice.** Une action qui ne coûte aucun jeton (ADAPTIVE : comptabilité p. 5). À mesurer, non présumé : la sortie représentait 84 % du coût de l'essai, pas la recherche.
- **Mesure.** Essai E d'ADAPTIVE : même tâche, action par LLM contre procédure équivalente ; succès, délai, coûts évités, **y compris** le coût d'écriture de la procédure et les cas refusés.

### A4. Descripteur d'action, configuration de ressource, admissibilité (p. 6)
- **Objectif.** Estimer le besoin cognitif réel ; filtrer les configurations incompatibles *avant* tout classement, avec la raison de chaque exclusion.
- **Existant.** `core/routing.mjs` `describe()` : volume, difficulté, criticité, vérifiabilité, réversibilité, dépendants, nouveauté, incertitude, domaine. `core/router.mjs` `eligibility()` : accès local/payant, données qui sortent, mémoire, fournisseur, capacités, opérations manquantes, contexte, droits et confinement ; chaque refus a un motif, journalisé dans `routing.decided.rejected`. Ressource : `id, model, version, provider, access, adapter, capabilities, contextWindow, maxParallel, confinement, quality, quotaUsed, latencyMs, price, currency, group, modality` (`resource()` refuse tout champ ressemblant à un secret). 
- **Implémentation.** Présent pour l'admissibilité ; partiel pour le descripteur. **Écart : à enrichir.** Manquent : nombre de fichiers/symboles/dépendances, taille en jetons, information manquante, expertise (langage, domaine scientifique, multimodalité) ; côté ressource : `tokenizer_id` explicite (l'encodage est lu via `resource.encoding` dans `measures.mjs`), `cost_estimate` structuré, politique de session par ressource.
- **Validation.** Déterministe : `the router offers tools only to what asks for them…`, `routing policies are interchangeable…`. Réel : `fixed` uniquement.
- **Divergences.** Aucune.
- **Modifications.** Enrichir le descripteur depuis des données déjà disponibles (graphe de tâches, empreintes, ensemble d'écriture) sans appel de modèle ; ne rien ajouter qui coûte un appel sauf cas ambigu et alors comptabilisé à part (ADAPTIVE p. 6).
- **Dépendances.** A2.
- **Risque.** Modéré : `describe()` alimente `stakes()` et donc le risque du routage adaptatif ; tout changement déplace les décisions des politiques `multi`/`adaptive`.
- **Bénéfice.** Meilleure estimation du besoin, utile surtout à A5–A6.
- **Mesure.** Calibration du descripteur contre la difficulté observée (essai A, indicateur de calibration).

### A5. Routage adaptatif coût-qualité (p. 7)
- **Objectif.** Classes de puissance relatives (0 procédure, 1 léger, 2 intermédiaire, 3 approfondi), utilité `U = E[V] − λT·E[T] − λD·E[D] − λR·E[R]`, cascades évaluées au coût attendu avec reprise.
- **Existant.** `core/routing.mjs` : quatre politiques (`fixed, first, multi, adaptive`). `multi` et `adaptive` classent par `utilité = qualité − Σ poids·termes` (coût, latence, risque = (1−q)·enjeux, changement de ressource, quota ; inconnu compté comme pire). `PLANNED = ['mission']` : optimisation sur une mission entière non écrite. CORE contient déjà l'exemple de cascade (p. 9). `mandate.avoid` écarte une ressource qui vient d'échouer, hors politique `fixed`.
- **Implémentation.** Partiel. **Écart : à enrichir.** Pas de classes de puissance ; pas de coût attendu avec reprise ni de cascade ; la qualité attendue d'une ressource vient d'un a priori déclaré, pas d'une mesure par classe de tâche.
- **Validation.** Déterministe (utilité, candidats, refus journalisés) et simulation. Réel : aucune.
- **Divergences.** Aucune ; ADAPTIVE reprend CORE.
- **Modifications.** Ajouter le coût attendu d'une cascade comme *terme* d'utilité, journalisé ; garder `fixed` intact. Pas de classes imposées : des classes dérivées des performances mesurées (A6).
- **Dépendances.** A4, A6, A17.
- **Risque.** Élevé pour les expériences : `fixed` doit rester rigoureusement inchangé (tests existants à conserver tels quels). `multi/adaptive` ne servent encore à aucune campagne réelle.
- **Bénéfice.** Choisir sans surdimensionner ; mesurable seulement avec plusieurs configurations réellement disponibles et assez d'observations.
- **Mesure.** Essai A : routeur fixe contre adaptatif, à qualité minimale égale ; coût par succès (échecs inclus), calibration.

### A6. Apprentissage du choix des ressources (p. 8)
- **Objectif.** Probabilité de réussite bêta-Bernoulli par classe de tâche et configuration ; échantillonnage de Thompson borné (tâches sûres et réversibles) ; observations contextuelles ; seuls les résultats vérifiés comptent.
- **Existant.** Table `observations(agent, model, domain, difficulty, ok, quality, method, task, revision)`, alimentée par `competency.observed` à chaque verdict (`core/tasks.mjs`). `routing.quality()` = `(4·a priori + succès) / (4 + n)` : moyenne a posteriori d'une loi bêta de force 4, par (ressource, domaine). `competency.level()` fait pareil par agent. Ces estimations lisent seulement `ok`.
- **Implémentation.** Partiel. **Écart : à corriger, puis à enrichir.** (i) `ok` inclut les auto-revues (`method: 'self'`) et les échecs d'environnement : viole « ne pas apprendre à partir du statut SUCCESS seul » (p. 8). (ii) Pas d'origine d'échec ni de type de preuve dans le calcul. (iii) Strates : (ressource, domaine) seulement ; ni mode, ni modalité, ni méthode de vérification en covariable. (iv) Pas de tirage de Thompson, pas d'exploration. (v) Pas de calibration (score de Brier) ni de regret. (vi) Les observations vivent dans la base du projet : pas de télémétrie agrégée.
- **Validation.** Déterministe : `only a strict competence forbids; required, declared and observed stay apart`. Simulation. Réel : aucune.
- **Divergences.** Aucune de principe ; le moteur est en retard sur la règle d'intégrité (§2.2).
- **Modifications.** Qualifier chaque observation (preuve indépendante ou non, origine, certitude, révision) avant tout calcul ; n'utiliser en estimation que les résultats admissibles ; ajouter les strates et la calibration ; mode observation d'abord (A18).
- **Dépendances.** A2, A11 (épisodes), A17, A18.
- **Risque.** Élevé : `competency.level()` pèse aussi dans TEAM (`score()`, `meets()`, éligibilité stricte). Changer le calcul des observations déplace les affectations de TEAM. Régressions à surveiller : `only a strict competence forbids…`, tests TEAM (`test-team-core`).
- **Bénéfice.** Choix mieux fondés ; à ne pas attendre avant d'avoir plusieurs milliers de décisions admissibles, ce qui n'est pas le cas.
- **Mesure.** Essai A ; score de Brier et regret estimé sur un jeu indépendant ; coût de l'exploration inclus. Jeu de calibration distinct du jeu de test.

### A7. Context Engine et paquet ciblé (p. 9)
- **Objectif.** Un paquet ciblé par action : noyau invariant, état courant, connaissances, artefacts, historique utile ; budget ; extension demandée par l'agent ; vue régénérable.
- **Existant.** `core/context.mjs` : `buildContext()`, appelé avant chaque appel de modèle dans tous les modes (`core/runtime.mjs`, journalisé par `context.record` → `context.built`). Profondeur `none/light/full` selon la tâche ; budgets par bloc (objectif 1 400, tâche 1 100, revendications 3 000, preuves 1 500, 1 000 de réserve) ; les contradictions et les échecs passent d'abord ; ce qui ne rentre pas est listé (`omitted`) avec renvoi aux outils du wiki ; messages non lus ; connaissances présentées comme rapports à peser, jamais comme instructions. Sessions : `core/sessions.mjs` (checkpoint reconstruit depuis le journal). SOLO : `brief` de réparation compact (`core/loop.mjs`).
- **Implémentation.** Partiel. **Écart : à enrichir.** Le paquet ne couvre que les revendications, l'objectif, la tâche et les messages. Les extraits de fichiers, les résultats de tests et les erreurs sont placés par l'adaptateur (`adapters/agent.mjs`) hors du moteur de contexte ; il n'y a pas de structure `context_packet` ; la taille initiale/injectée et le coût de construction ne sont pas journalisés ; le noyau invariant (critères obligatoires, unités, permissions) n'est pas assemblé par ce module.
- **Validation.** Déterministe : `the context is bounded, keeps contradictions, marks what it could not include…`. Réel : utilisé à chaque appel des campagnes, mais **son apport n'a jamais été mesuré** (dans l'essai SOLO : 131 jetons, aucune revendication).
- **Divergences.** Le paquet d'ADAPTIVE inclut des artefacts ; ici ils sont gérés par l'adaptateur : deux endroits qui décident du contexte.
- **Modifications.** Journaliser la composition réelle (par bloc : invite, contexte, artefacts, historique) avant toute optimisation ; ensuite rapatrier l'assemblage des artefacts dans une structure unique sans changer ce qui est envoyé ; seulement alors, optimiser.
- **Dépendances.** A2 (mesure par bloc), A9 (dédup), A8.
- **Risque.** Élevé si on change ce qui est envoyé : la qualité des livraisons en dépend. Garder les tests `context is bounded…` et `every mode goes through the same…`, et rejouer des journaux avant/après avec un contexte identique à l'octet près pour la première étape.
- **Bénéfice.** Hypothèse : réduction de l'entrée. L'essai SOLO suggère que, sur ce scénario, la marge est faible (le contexte MYRMIND est une petite part de l'entrée et la sortie domine le coût).
- **Mesure.** Essai B : contexte actuel contre paquet ciblé ; jetons nets, rappel des preuves indispensables, reprises dues à une omission. Référence : le contexte *réellement remplacé* (ADAPTIVE cite l'écueil de la référence mal choisie).

### A8. Recherche hybride et index de code (p. 10)
- **Objectif.** Lexical (FTS5/BM25) + symboles/relations de code + sémantique, fusionnés par RRF ; filtrage par portée, droits, statut et révision avant et après le classement ; repli lexical si le service sémantique manque ; index incrémental.
- **Existant.** `core/search.mjs` : BM25 sur le texte et les fichiers cités par chaque revendication, un pas le long des relations, validité par statut (`validated 1 … stale 0`), fraîcheur, score détaillé explicable ; visibilité (`visible()`) selon portée et lot ; statuts morts masqués sauf `history`. Aucun index persistant : tout est recalculé à chaque appel sur l'ensemble des revendications visibles ; pas de modèle ni de vecteur (« ni embeddings ni index plein texte », `docs/spec-socle.md`). Export Markdown du wiki (`app/wiki.mjs`) : import non fiable par défaut (tout devient candidat).
- **Implémentation.** Partiel. **Écart : à enrichir** (lexical persistant, symboles), **à créer** (sémantique, fusion, indexation incrémentale par empreintes). La recherche ne porte que sur les connaissances, pas sur le code du projet.
- **Validation.** Déterministe : `search is explainable, follows relations and hides what is not to be served`. Réel : aucune mesure d'utilité.
- **Divergences.** Aucune de principe.
- **Modifications.** FTS5 persistant (SQLite déjà utilisé) avec le même filtrage ; index de symboles pour le code du projet (sous consentement et périmètre) ; index sémantique en dernier, facultatif et conditionné au consentement (`app/storage.mjs`) et à un modèle local ou autorisé.
- **Dépendances.** A7, A17, stockage et consentement.
- **Risque.** Élevé pour la sémantique : transfert de données hors machine (interdit sans consentement) et faux sentiment de preuve (les embeddings aident à retrouver, ne prouvent rien, p. 10). Le lexical est à faible risque à résultat identique.
- **Bénéfice.** Retrouver une assertion par paraphrase ou en autre langue ; utile surtout quand le wiki est grand. Aujourd'hui le wiki d'un projet neuf est vide : bénéfice mesurable seulement sur missions successives (scénario `knowledge-continuity` du banc).
- **Mesure.** Essai B et C : rappel des preuves indispensables, coût de construction et d'interrogation de l'index, comparés à BM25 actuel sur les mêmes requêtes.

### A9. Compression, déduplication, cache, checkpoints (p. 11)
- **Objectif.** Dédup exacte et sémantique, compression extractive, synthèse cognitive amortie, cache de préfixes, checkpoints ; gain net `Tréf − (Topt + Tindexation + Treprises)`.
- **Existant.** Dédup exacte des *revendications* à l'assertion (même genre, même texte normalisé, mêmes conditions → refusée, `assert` dans `core/knowledge.mjs`) ; empreintes de fichiers pour la péremption ; cache du fournisseur mesuré (`cacheRead` pondéré 0,1) ; checkpoints : `sessions.choose()` politique `hybrid` (reconstruire au-delà de 60 % de la fenêtre ou de 8 tours) et `checkpoint()` depuis le journal.
- **Implémentation.** Partiel. **Écart : à créer** pour la dédup de messages/extraits, la compression et la synthèse ; **à enrichir** pour le cache (pas de préfixes stables ni de clés versionnées) ; le gain net n'est calculé nulle part.
- **Validation.** Déterministe : sessions (`sessions: a conversation is not an identity…`, reprise de session client) ; dédup de revendications (`test-knowledge`). Réel : sessions `stateless` seulement dans les essais récents.
- **Divergences.** Aucune.
- **Modifications.** Comptabiliser le gain net par mission *avant* d'implémenter une compression ; dédup exacte d'extraits avec renvoi à une copie canonique ; synthèse cognitive uniquement si le gain l'amortit et marquée dérivée.
- **Dépendances.** A2, A7.
- **Risque.** Élevé pour la compression : perte de contraintes, d'unités ou de contradictions (garde-fou p. 11 : ne jamais compresser permissions, critères, valeurs critiques).
- **Bénéfice.** À démontrer ; le gain net peut être négatif (exemple p. 11).
- **Mesure.** Essai B ; tokens nets sur mêmes missions et même encodage.

### A10. Trois formes de mémoire (p. 12)
- **Objectif.** Sémantique, épisodique, procédurale : vues complémentaires du même socle, sans dupliquer la base de connaissances ; portées et consentement conservés.
- **Existant.** Sémantique : revendications à statuts, preuves, relations, versions, portées `agent/mission/project/global`, péremption sur empreinte, export/import Markdown, consolidation sur déclencheur (`consolidationDue`). Épisodique : le journal `events` (complet, rejouable), la table `observations`, `check.recorded` (origine, signature, comptes de tests), `routing.decided`, `activation.finished` (usage). Procédurale : revendications de genre `method` (dont les `fix-…` créées par la boucle SOLO 0.4.0), revendications `failure`, catalogue de skills statiques (`app/skills.mjs`, Markdown de l'utilisateur). Stockage par projet avec consentement : `app/storage.mjs` (rien n'est créé dans un projet sans consentement ; chemins privés ; aucun chemin de projet écrit dans les données).
- **Implémentation.** Sémantique : conforme. Épisodique : partiel (matière présente, vue absente). Procédurale : partiel (un genre de revendication, pas de préconditions structurées). **Écart : à généraliser** (épisodique, par projection du journal) et **à enrichir** (procédurale).
- **Validation.** Déterministe : `test-knowledge` (15), `test-storage` (23), `test-memory-modes`. Réel : le stockage et le consentement fonctionnent à chaque campagne ; l'apport cognitif des mémoires n'est pas mesuré.
- **Divergences.** Aucune.
- **Modifications.** Pas de nouvelle base : des vues (requêtes) sur journal et connaissances ; la procédure est une revendication enrichie, pas une table à part.
- **Dépendances.** A11, A17.
- **Risque.** Modéré : ne rien écrire hors du service de stockage existant ; vérifier que l'isolation de DELEGATION (`batch_snapshot`) n'est pas contournée.
- **Bénéfice.** Voir A11.
- **Mesure.** Essai C (wiki vide contre wiki + expériences) sur missions successives dépendantes.

### A11. Trajectoires et méthodes réutilisables (p. 13)
- **Objectif.** Boucle observer → qualifier → consolider → réutiliser → réviser ; épisode = décision, candidats, contexte, résultat, preuve indépendante, coûts, origine d'échec ; promotion jamais automatique après un succès isolé ; contre-exemples consultables ; exemple : erreur de résolution de nom → procédure de diagnostic du bac à sable.
- **Existant.** Matière première : `routing.decided` (descripteur, candidats, refus, raison), `context.built`, `activation.finished` (usage mesuré), `check.recorded` (origine, certitude, signature, comptes), `loop.decided`, `task.refused/accepted` (méthode, preuve), `competency.observed`. Revendications `fix-<mission>-<tâche>-<révision>` créées par la boucle SOLO quand une réparation aboutit, avec preuve d'exécution de force 3 (`core/tasks.mjs`). Péremption sur modification de fichier. Relation `contradicts`.
- **Implémentation.** Partiel. **Écart : à généraliser** : tout épisode peut être *projeté* depuis le journal sans nouvel événement, mais aucune projection n'existe ; **à créer** : consolidation en motifs, préconditions, révision/dégradation d'une méthode, suggestion de méthode.
- **Validation.** Déterministe : la revendication `fix-` (`test-solo-loop`). Réel : le chemin de réparation n'a **pas** été exercé en conditions réelles (la première production de l'essai a réussi).
- **Divergences.** Promotion automatique à la clôture (§3). Les revendications d'échec ne portent pas l'origine (§2.2) : une méthode apprise d'un échec d'environnement serait fausse.
- **Modifications.** Ajouter l'origine et la certitude aux revendications d'échec ; projection d'épisodes ; méthode = revendication avec préconditions, preuves, contre-exemples, versions ; promotion conditionnée à la couverture des preuves.
- **Dépendances.** A2, A6, A17, A18.
- **Risque.** Élevé : mémoire erronée propagée (CORE p. 12 : « une méthode périmée ou mal transférée peut augmenter le risque »). Tests à conserver : `a claim that holds a secret is not exported`, `the engine qualifies by itself…`.
- **Bénéfice.** Éviter de réécrire du code utilisateur pour une panne d'environnement, éviter les redécouvertes ; hypothèse, à mesurer en longitudinal.
- **Mesure.** Essai C ; gain cumulé `Σ(Csans − Cavec) − Cconsolidation` (CORE p. 13) ; taux de méthodes obsolètes injectées.

### A12. Bénéfice marginal et régulation de la progression (p. 14)
- **Objectif.** Service commun estimant `ΔU` d'une action facultative (itération, revue, délégation, débat, recrutement), y compris « ne rien faire », avec motifs journalisés ; plafonds configurables, non universels ; une action exigée par un critère d'acceptation, de sécurité ou de conformité n'est jamais abandonnée pour rendement faible.
- **Existant.** SOLO : `core/loop.mjs` (décisions `repair/accept/stop`, plafonds `maxRepairs 4, repeatLimit 3, stagnationLimit 2, regressionLimit 2, unknownRepairs 2, budgetMargin 1,5`, journal `loop.decided`). DELEGATION : `benefit.mjs` (`gain` contre `coût`, constantes `timeValue 1, setup 0,3, planning 1` non calibrées, « critique ou revue par les pairs → toujours déléguer »). HIVE : `homeostasis.mjs`. Budget : `core/resources.mjs` (réserve de clôture à 85 %). Une tâche obligatoire en échec interdit le succès de la mission (`core/missions.mjs`).
- **Implémentation.** Partiel, par mode. **Écart : à généraliser.** Pas d'interface commune ; pas d'évaluation de « ne rien faire » ; pas d'estimation de `E[ΔV]` à partir de données (les seuils sont des constantes) ; l'invariant « obligatoire non abandonné » est respecté (`mandatory`, `missions.mjs`) mais pas exprimé dans l'évaluateur.
- **Validation.** SOLO : déterministe (13 tests de boucle), réel : une exécution, boucle de réparation non exercée. DELEGATION : déterministe (`delegation: the parent does alone…`), réel : campagnes du palier 1. HIVE : déterministe (`homeostasis: hysteresis…`), réel : palier 1 et essai 0.3.71. TEAM : sans équivalent.
- **Divergences.** SOLO : progression par comptes de tests et empreintes, pas par `Qverified` sur fenêtre (§3).
- **Modifications.** Journaliser d'abord, sous une forme commune (`efficiency.decision`), les décisions *existantes* sans les changer ; ensuite estimer `ΔU` en observation (A18) ; changer les règles de décision seulement si l'estimation prouve un gain.
- **Dépendances.** A2, A11 (épisodes), A17, A18.
- **Risque.** Élevé : ces règles gouvernent les arrêts et les délégations de tous les essais ; les modifier brouille la comparaison avec les campagnes passées. Tests à conserver tels quels : `test-solo-loop`, `delegation: …`, `homeostasis: …`.
- **Bénéfice.** Moins de boucles et de dépenses inutiles (p. 19) ; seulement mesurable sur des cas où ces boucles se produisent réellement.
- **Mesure.** Essai D (TEAM, DELEGATION) et essai F (HIVE) ; pour SOLO, un jeu de missions qui échouent réellement (non provoquées).

### A13. Application à SOLO (p. 15)
- **Objectif.** Itérer seulement si utile ; diagnostic précis ; un même agent logique peut changer de configuration de ressource sans créer d'agent.
- **Existant.** Boucle 0.4.0 complète (`core/loop.mjs`, `core/diagnosis.mjs`, `strategies/index.mjs`, `docs/solo-boucle.md`) : arrêts typés (`satisfied, budget, no-progress, repeated-error, environment, permission, human, unknown`), origine inconnue explicite, `brief` compact, capitalisation `fix-`.
- **Implémentation.** Présent (hors changement de ressource et estimation). **Écart : à enrichir.**
- **Validation.** Déterministe : 13 + 9 tests. Réel : un run sans échec (voir `docs/essai-solo-040.md` du banc) ; **la réparation, les diagnostics, les arrêts et la capitalisation `fix-` ne sont pas validés en conditions réelles**.
- **Divergences.** Aucune nouvelle ; voir §3 (environnement ; fenêtre `w`).
- **Modifications.** Séparer le libellé `satisfied` en « contrôle interne réussi » et « exigences vérifiées » (§2.6) ; relier la décision de réparation au bénéfice marginal commun ; autoriser l'escalade de ressource sous routage non fixe.
- **Dépendances.** A12, A5.
- **Risque.** Modéré : le test `test-solo-loop` encode le libellé actuel. Un changement de libellé modifie les événements ; le faire avec un champ supplémentaire plutôt qu'un renommage.
- **Bénéfice.** Un statut honnête ; réparation mieux ciblée.
- **Mesure.** Un jeu de scénarios où la première production échoue naturellement (`simple-fix`, `complex-maintenance` du banc), non provoqué.

### A14. Application à DELEGATION (p. 15)
- **Objectif.** Comparer action directe et répartition (gain de délai approché `D parent − (D plan + max D lots + D intégration)`) ; ne pas répéter la décision de déléguer ; redécoupage = progression vérifiable ; sous-agents isolés jusqu'à la jointure.
- **Existant.** `strategies/delegation/benefit.mjs` (makespan sur lots compatibles ; coûts de planification et de mise en place ; décision et chiffres journalisés), `strategies/delegation/index.mjs` (une planification `organize` par lot ouvert, vérification de jonction `joinCheck`, tâche de correction `fix-<lot>`), `core/batches.mjs` (instantané `batch_snapshot`, isolation), `strategies/rules.mjs` (quatre sous-agents au plus, étoile).
- **Implémentation.** Partiel. **Écart : à enrichir.** Le gain est exprimé en « appels » (durée = difficulté), sans mesure de contexte des sous-agents ni de chevauchement ; une seule planification par lot, règle arbitraire ; pas de détection de décomposition inutile ni de boucle sans progrès.
- **Validation.** Déterministe : plusieurs tests dédiés (`delegation: …`). Réel : palier 1 (d'après la figure 1 d'ADAPTIVE, DELEGATION a coûté plus de dix fois SOLO pour un score voisin ; chiffre repris du document, à confirmer sur les journaux bruts).
- **Divergences.** Le fondateur autorise le redécoupage sur résultats partiels ; le moteur n'en permet qu'un par lot (§3).
- **Modifications.** (Lot futur) mesure de progression d'un redécoupage ; coût de contexte d'un sous-agent mesuré ; conserver l'isolation.
- **Dépendances.** A12, A9.
- **Risque.** Élevé : l'isolation est une propriété de sûreté de DELEGATION (`batch_snapshot`) ; aucun service adaptatif ne doit lire des contributions privées.
- **Bénéfice.** Éviter la délégation à perte (le palier 1 donne un signal, non une preuve).
- **Mesure.** Essai D : action directe contre lot, à qualité égale, coût complet incluant intégration et reprises.

### A15. Application à TEAM (p. 16)
- **Objectif.** Échanges utiles, non systématiques ; messages typés ; preuve exigée pour une assertion validée, pas pour un doute ; clôture des discussions ; le vérificateur peut demander des opérations déterministes admissibles.
- **Existant.** `core/social.mjs` : huit intentions, fils bornés, durée de vie des messages, balayage des questions sans réponse (`message.sweep` → l'utilisateur est prévenu), répartition par domaine (`addressee`), `thread.close` (`resolved/unresolved/escalated`). `strategies/team/`, `strategies/directives.mjs` (opérations de l'orchestrateur : recruter, affecter, arbitrer, assister…), `core/competency.mjs`.
- **Implémentation.** Partiel. **Écart : à enrichir.** Pas de mesure d'utilité d'un message (information nouvelle ou non) ; pas d'accès du vérificateur aux procédures (A3) ; taxonomie différente (§3).
- **Validation.** Déterministe : `test-team-core` (7). Réel : palier 1.
- **Divergences.** §3.
- **Modifications.** (Lot futur) distinguer hypothèses, observations, demandes d'aide, objections, assertions étayées ; détecter les messages sans effet ; aucune preuve exigée pour un doute.
- **Dépendances.** A3, A12.
- **Risque.** Modéré : l'orchestrateur reste seul à décider (`rules.mjs`).
- **Bénéfice.** Moins de coordination inutile.
- **Mesure.** Essai D : messages utiles par appel, coût de coordination, qualité.

### A16. Application à HIVE (p. 16)
- **Objectif.** Pression locale pondérée, hystérésis, suspension réversible, seuils adaptatifs sans effectif minimal ni rôle central ; ruche d'un agent légitime.
- **Existant.** `strategies/hive/agent.mjs` (réceptivité à seuil, fonction de réponse), `signals.mjs` (dépôt, évaporation par demi-vie `activity 10 min`, `exploration 30 min`, plancher recalculé de l'état réel, diffusion désactivée), `homeostasis.mjs` (N\*, croissance après 2, réduction après 3), `profiles.mjs` (castes = jeux de seuils, adaptation désactivée), `directives.mjs` (`choose, rest, propose, ask, tell, sleep`), règle « le moteur dimensionne la population ».
- **Implémentation.** Présent pour la régulation de population ; absent pour l'apprentissage des seuils (« Adaptation of the thresholds is off »). **Écart : à enrichir.**
- **Validation.** Déterministe : `test-hive-core` (7). Réel : palier 1, essai 0.3.71.
- **Divergences.** À vérifier au lot HIVE : absence de rôle architectural central permanent (non relu en détail).
- **Modifications.** (Lot futur) pression locale mesurée ; seuils appris en observation puis activés ; pas d'effectif minimal.
- **Dépendances.** A12, A6.
- **Risque.** Élevé : oscillations de recrutement ; l'hystérésis existante doit rester.
- **Bénéfice.** Population mieux dimensionnée ; d'après la figure 1 d'ADAPTIVE (non recalculée), HIVE a coûté moins que TEAM et DELEGATION au palier 1, ce qui ne dit rien de l'effet d'un apprentissage de seuils.
- **Mesure.** Essai F : seuils statiques contre adaptatifs ; population, blocages, variance sur répétitions.

### A17. Événements, contrats et garanties (p. 17)
- **Objectif.** Six événements (`routing.decision`, `context.built`, `operation.result`, `efficiency.decision`, `learning.observation`, `knowledge.promoted`) ; idempotence ; `null` avec raison ; aucun secret ; index et modèles versionnés ; politique inspectable et désactivable.
- **Existant.** `routing.decided`, `context.built`, `check.recorded`, `loop.decided`, `competency.observed`, `claim.promoted`, `plan.noted`, `decision.recorded`, `population.evaluated`, `signal.deposited`. Chaque événement porte `idempotency_key` unique, `command_hash`, `schema_version`, auteur, mission, mode ; `core/migrate.mjs` et `SCHEMA_VERSION`. `resource()` refuse les champs ressemblant à des secrets ; le wiki n'exporte pas une revendication qui en contient. La politique de routage est un paramètre de mission.
- **Implémentation.** Partiel. Correspondances : `routing.decided` ≈ `routing.decision` (manquent version de politique et estimations) ; `context.built` (manquent tailles initiale/injectée, cache, coût de construction) ; `operation.result` : **absent** (le plus proche : `check.recorded`, qui ne couvre que la vérification) ; `efficiency.decision` : **absent** (fragments : `loop.decided`, `plan.noted`) ; `learning.observation` ≈ `competency.observed` (manquent référence de preuve, conditions, incertitude, origine) ; `knowledge.promoted` ≈ `claim.promoted` (manquent motif et preuves). **Écart : à enrichir** (versions d'événements existants) et **à créer** (deux événements).
- **Validation.** Déterministe : reprise sans double enregistrement (`test-solo-loop`, `test-runtime`), journal et schéma (tests du noyau, non relus ligne à ligne). Aucune analyse systématique de fuite de secrets dans le journal : non testé.
- **Divergences.** Aucune.
- **Modifications.** Versionner les événements existants (champs supplémentaires facultatifs, `version` incrémentée) ; ajouter les deux événements manquants ; test de fuite de secrets sur journal ; règle d'idempotence pour toute mise à jour statistique.
- **Dépendances.** Aucune ; prérequis des autres.
- **Risque.** Modéré : `core/state.mjs` exige un réducteur pour chaque type d'événement ; un événement ajouté sans réducteur casse le rejeu.
- **Bénéfice.** Condition de toute mesure fiable (ADAPTIVE p. 17).
- **Mesure.** Rejeu à l'identique de journaux existants ; deux reprises successives ne doublent aucun coût ni aucune mise à jour.

### A18. Déploiement prudent : mode d'observation (p. 17, 19)
- **Objectif.** Recommandations journalisées sans effet sur le routage ni la population ; vérification sur traces contrôlées avant activation.
- **Existant.** Aucun mode shadow. Précédent technique : événements sans réducteur d'effet (`check.recorded`, `loop.decided`).
- **Implémentation.** Absent. **Écart : à créer** (petit).
- **Validation.** Non testé.
- **Divergences.** Aucune.
- **Modifications.** Un paramètre de mission `adaptive: { mode: 'off'|'observe'|'on', policies }` ; en `observe`, les conseils sont écrits mais ne sont jamais lus par les stratégies ; test : journaux identiques hors événements de conseil.
- **Dépendances.** A17.
- **Risque.** Faible ; le test d'équivalence de décisions protège la propriété.
- **Bénéfice.** Permet de valider A5, A6, A12 sans coûter un seul appel de plus.
- **Mesure.** Comparaison des conseils aux décisions prises et aux résultats ; coût de la journalisation.

### A19. Protocole de validation empirique A–F (p. 18)
- **Objectif.** Six essais contre témoin, qualité minimale égale, scénarios variés, jeux de calibration et de test séparés, répétitions selon la variance pilote, échecs conservés.
- **Existant (banc).** `MYRMIND-BENCH` : plans à graine et blocs aléatoires, isolation (copie, mémoire, configuration, bac à sable sans réseau), jugement anonymisé, règle d'arrêt, portes de quota, évaluateurs statique et navigateur, six scénarios (`simple-fix, feature-development, complex-maintenance, knowledge-continuity, base-app, hydrosim`) dont deux utilisés en réel (`feature-development`, `hydrosim`). Options de routage et de connaissances déjà paramétrables dans les protocoles. Expériences B, C, D du protocole du banc (routage, knowledge engine, continuité).
- **Implémentation.** Partiel. **Écart : à enrichir.** Essai A : paramétrable (politique de routage) ; B : pas de variante de contexte ; C : présent (groupes de connaissances) ; D : pas de filtre marginal ; E : pas de procédure ; F : seuils adaptatifs désactivés. Pas de score de Brier, de regret, ni de jeu de calibration indépendant.
- **Validation.** Le banc a 54 tests ; les protocoles d'ADAPTIVE ne sont pas encore écrits.
- **Divergences.** Un seul scénario complet (HydroSim) a été exécuté sur les quatre modes ; ADAPTIVE (p. 18) exige des scénarios variés.
- **Modifications.** Voir le plan (phases) : un protocole par phase, écrit avant l'implémentation et gelé.
- **Dépendances.** Toutes.
- **Risque.** Coût en quota (un run HydroSim coûte de 57 k à plus de 700 k jetons pondérés selon l'organisation) ; budget du plan à valider par la personne avant chaque campagne.
- **Bénéfice.** Seul moyen d'établir un gain ; l'égalité de score sur un scénario n'est pas une preuve d'équivalence.
- **Mesure.** Définie par essai dans le plan.

### A20. Politique AUTO (p. 19, facultatif)
- **Objectif.** Recommander une organisation selon les performances observées, sans jamais modifier un mode explicite.
- **Existant.** Aucun. Le choix du mode est explicite dans l'extension.
- **Implémentation.** Absent. **Écart : à créer, P2 seulement.**
- **Validation.** Non testé.
- **Divergences.** Aucune.
- **Modifications.** Plus tard : recommandation non contraignante affichée ; aucune interface n'est modifiée dans ce chantier.
- **Dépendances.** A6, A12, et des données comparables sur les quatre modes (aujourd'hui un run par cellule, ce qui est insuffisant).
- **Risque.** Faible tant qu'elle ne fait que recommander ; réconciliation des baux et écritures en vol si elle devenait active.
- **Bénéfice.** Hypothèse non testable aujourd'hui.
- **Mesure.** Comparaison répétée, hors périmètre du plan initial.

## 5. Synthèse : ce qui manque, ce qui se généralise, ce qui se corrige

- **À corriger avant tout apprentissage** : qualification des observations (méthode, origine) ; origine et certitude sur les revendications d'échec ; libellé « satisfait » (A6, A11, A13).
- **À généraliser (existe pour un mode ou un usage)** : bénéfice marginal (A12), projection d'épisodes depuis le journal (A10), routage observé par strates (A6), mesure de coût par révision (A2).
- **À enrichir (existe, champs ou critères manquants)** : mesures (A2), descripteur (A4), événements (A17), contexte (A7), recherche (A8), boucle SOLO (A13), planification DELEGATION (A14), messages TEAM (A15), adaptation HIVE (A16), banc (A19).
- **À créer** : catalogue de procédures (A3), index persistant, symboles, sémantique et fusion (A8), compression et synthèse (A9), consolidation de méthodes (A11), mode d'observation (A18), AUTO (A20).

## 6. Principes à respecter pendant l'intégration (rappel de la consigne)

Un seul moteur pour les quatre modes ; aucune dépendance à un fournisseur ou à un modèle ; Knowledge Engine comme socle partagé ; stockage par projet et consentement inchangés ; séparation des décisions déterministes et cognitives ; spécificités organisationnelles intactes ; sécurité, permissions et budgets inchangés ; interface inchangée. Les mécanismes ADAPTIVE sont transversaux : ni cinquième mode, ni second moteur.
