# Plan d'intégration progressive de MYRMIND ADAPTIVE

19 décembre 2026. **Proposition soumise à validation : rien n'est implémenté.** Il s'appuie sur l'[audit](audit-adaptive.md) et la [matrice](matrice-conformite-adaptive.md). Il suit la feuille de route d'ADAPTIVE (p. 19) en la réordonnant là où les dépendances techniques l'exigent.

## 1. Règles de toutes les phases

- **Transversal, un seul moteur.** Aucun cinquième mode, aucun second moteur : chaque mécanisme est un service du socle commun, appelé par les stratégies, derrière un paramètre explicite (`adaptive: { mode: 'off' | 'observe' | 'on' }`, par mécanisme). Valeur par défaut `off` jusqu'à validation.
- **Invariants conservés** : moteur commun aux quatre modes ; indépendance vis-à-vis des fournisseurs et des modèles ; Knowledge Engine comme socle ; stockage par projet et consentement inchangés ; décisions déterministes séparées des décisions cognitives ; spécificités de SOLO, DELEGATION, TEAM, HIVE ; sécurité, permissions, budgets ; interface actuelle inchangée (aucun champ, aucun écran ajouté).
- **Politique `fixed` inchangée à l'octet près** : à entrée égale, mêmes décisions qu'avant. Les tests existants qui l'encodent ne sont pas modifiés.
- **Observer avant d'agir.** Chaque mécanisme décisionnel passe par `observe` (conseil journalisé, jamais lu par les stratégies) avant `on`.
- **Une phase, un commit local, un point de restauration, aucun push.** Version de l'extension incrémentée à chaque build installable. Bilan et validation de la personne avant la phase suivante.
- **Aucun appel réel sans autorisation écrite** (`protocols/authorisation.json`, plafonds de jetons, d'appels, d'activations et de durée, quota vérifié avant). Les phases sans appel réel sont marquées « sans appel ».
- **Mesure.** Un mécanisme n'est retenu que si, contre son témoin et à qualité minimale égale, il n'abaisse ni les critères fondamentaux ni les garanties de sûreté. Une égalité de score sur un scénario n'est ni une équivalence ni une preuve statistique (ADAPTIVE p. 18). Les échecs et interruptions sont conservés.
- **Scénarios.** Pas d'optimisation propre à HydroSim. Les protocoles utilisent plusieurs scénarios du banc (`simple-fix`, `feature-development`, `complex-maintenance`, `knowledge-continuity`, `hydrosim`), avec un jeu de calibration distinct du jeu de test, ordre aléatoire à graine, moteur et critères gelés pendant une campagne, répétitions fixées d'après la variance d'un pilote.
- **Non-régression de base, à chaque phase** : `node --test scripts/ci/*.mjs` (210 réussis aujourd'hui), `npm run typecheck`, banc `npm test` (54). Plus les garde-fous nommés dans chaque phase.

## 2. Ordre proposé et écarts avec l'ordre indicatif

Votre ordre indicatif est conservé dans ses grandes lignes. Quatre écarts, justifiés par les dépendances :

1. **Une phase 1 d'intégrité et d'observation précède tout** : la mesure (votre point 1) y est complétée par la correction des données d'apprentissage (observations non qualifiées, origine absente des revendications d'échec, libellé « satisfait ») et par le mode d'observation. Sans cela, les points 5 à 8 apprendraient de données fausses.
2. **Le bénéfice marginal (votre point 8) est scindé** : la *journalisation commune* des décisions existantes (SOLO, DELEGATION, HIVE) se fait en phase 1, sans changer aucune règle ; l'*estimation* vient après l'apprentissage (phase 9), car elle consomme les épisodes.
3. **L'application aux organisations (votre point 9) n'est pas une phase finale seule** : chaque phase fournit son adaptateur par mode, SOLO d'abord, puis DELEGATION, TEAM, HIVE, conformément à l'ordre validé. La phase 10 regroupe seulement ce qui est propre à un mode (redécoupage, messages, pression locale).
4. **La recherche (point 4) est séparée en deux** : lexical persistant et symboles (5a), sémantique facultative sous consentement (5b).

**Points de décision** (portes) : à la fin de la phase 1, si la composition de l'entrée confirme que le contexte MYRMIND est une petite part du coût, la phase 4 est réduite à la mesure et à la dédup exacte, et l'effort va aux phases 3 et 8. Si aucune tâche répétée n'est retrouvée dans les journaux, la phase 3 se limite à la recherche ciblée et à la vérification.

## 3. Phases

### Phase 1. Mesure, intégrité des données, observation (sans appel)
- **Contenu.** (a) Séparer reprise et production, ajouter les catégories contexte et contrôle, enregistrer la composition de l'entrée par bloc quand elle est connue, définir « valeur vérifiée » à trois niveaux (contrôle interne / exigences externes / acceptation humaine). (b) Qualifier chaque observation (méthode, indépendance de la preuve, origine, certitude, révision) et n'alimenter les estimations qu'avec les observations admissibles ; ajouter l'origine et la certitude aux revendications d'échec. (c) Libellé de la décision SOLO : champ supplémentaire « niveau de preuve » sans renommer `satisfied`. (d) Événements versionnés (`routing.decided`, `context.built`, `competency.observed`, `claim.promoted`) et deux nouveaux (`operation.result`, `efficiency.decision`, ce dernier pour journaliser les décisions *existantes*). (e) Mode `observe` : conseils écrits, jamais lus. (f) Test de fuite de secrets dans le journal.
- **Dépendances.** Aucune.
- **Validation objective.** Rejeu de journaux réels déjà produits (paliers 0 à 1, essais HIVE et SOLO) : totaux par catégorie = total mesuré, mesures inconnues restent `null`, deux reprises ne doublent ni coût ni mise à jour ; décisions identiques avec et sans mode `observe` ; aucune chaîne ressemblant à un secret dans les journaux produits par les tests.
- **Non-régression.** `an unknown measure stays unknown…`, `test-solo-loop`, `test-diagnosis`, `only a strict competence forbids…`, `a claim that holds a secret is not exported`, `routing policies are interchangeable…`.
- **Mesure de l'apport.** Pas d'économie visée : un tableau de composition du coût par mission (jetons d'entrée par bloc, de sortie, par catégorie) sur les journaux existants. Livrable : la décision d'investir ou non en phase 4.
- **Risques.** Un événement sans réducteur casse le rejeu (`core/state.mjs`) ; ne pas modifier le calcul de `competency.level()` utilisé par TEAM avant d'avoir figé les affectations de référence.

### Phase 2. Descripteur d'action enrichi (sans appel)
- **Contenu.** Compléter `describe()` à partir de données déjà disponibles (graphe, ensemble d'écriture, empreintes, taille estimée), sans appel de modèle ; journaliser les signaux dans `routing.decided`.
- **Dépendances.** Phase 1.
- **Validation objective.** Politique `fixed` : décisions identiques (test dédié) ; politiques `multi`/`adaptive` : seules les décisions attendues changent, listées.
- **Non-régression.** `routing policies are interchangeable…`, `the router offers tools only to what asks for them…`.
- **Mesure.** Calibration du descripteur contre la difficulté observée sur les journaux existants ; pas de coût réel.
- **Risque.** `stakes()` pèse dans `multi/adaptive` ; changement non visible tant que ces politiques ne sont pas utilisées en réel.

### Phase 3. Catalogue de procédures déterministes
- **Contenu.** Registre versionné (paramètres, préconditions, effets, coût attendu, vérification, diagnostic de refus). Première livraison : recherche ciblée bornée au périmètre de lecture (comble `search: null` en modalité gérée) et application de patch avec base vérifiée ; AST et conversion seulement si les journaux montrent des tâches répétées. Résultat journalisé (`operation.result`). Aucune procédure n'élargit un droit, un périmètre ou un ensemble d'écriture.
- **Dépendances.** Phase 1.
- **Validation objective.** Tests déterministes : chaque procédure refuse l'intention ambiguë avec diagnostic, ne transforme rien silencieusement, respecte périmètre et ensemble d'écriture, ne consomme aucun jeton ; hostiles : chemin hors périmètre, base périmée, entrée énorme, encodage inattendu.
- **Non-régression.** `nothing is written outside the task…`, `observed changes…`, `nothing is published unobserved…`, modalités (`test-modalities`).
- **Mesure.** Essai E d'ADAPTIVE : même tâche, action par LLM contre procédure, sur au moins deux scénarios ; succès, délai, jetons évités, coût d'écriture de la procédure inclus, cas refusés comptés. Appels réels : oui, plafonnés (à chiffrer avant autorisation).
- **Risque.** Élevé s'il touche l'écriture ou les permissions.

### Phase 4. Context Engine et optimisation du contexte
- **Contenu.** D'abord mesurer (phase 1), puis : structure unique `context_packet` assemblant objectif, état, connaissances, artefacts et historique utile, sans changer le texte envoyé (étape à octet identique) ; dédup exacte des extraits et messages ; noyau invariant protégé ; coût de construction et tailles initiale/injectée journalisés. Compression extractive et synthèse cognitive **seulement** si le gain net mesuré est positif, et marquées dérivées avec renvoi aux sources.
- **Dépendances.** Phase 1 (composition mesurée), éventuellement phase 3.
- **Validation objective.** Étape à octet identique : invite identique sur un corpus de journaux ; ensuite : rappel des preuves indispensables = 100 % sur un jeu d'omissions construit, aucune permission, critère, unité ou contradiction compressés.
- **Non-régression.** `the context is bounded, keeps contradictions, marks what it could not include…`, `every mode goes through the same…`, sessions.
- **Mesure.** Essai B : contexte actuel contre paquet ciblé, mêmes missions, même encodage ; jetons nets (optimisation, indexation et reprises incluses), reprises dues à une omission, qualité. Référence : le contexte réellement remplacé.
- **Risque.** Élevé : la qualité des livraisons dépend du contexte.

### Phase 5. Recherche hybride des connaissances
- **5a.** Index lexical persistant (FTS5/BM25) et index de symboles du code du projet (sous consentement et périmètre), mis à jour par empreintes, avec le même filtrage avant et après classement (portée, droits, statut, révision). Résultats identiques à `core/search.mjs` sur un corpus de référence avant toute amélioration.
- **5b (facultative).** Index sémantique local ou autorisé et fusion RRF ; jamais d'export hors machine sans consentement ; l'absence du service laisse le lexical intact ; un vecteur n'est ni une preuve ni une validation.
- **Dépendances.** Phases 1 et 4 ; stockage et consentement existants.
- **Validation objective.** Équivalence lexicale ; rappel et précision sur des requêtes construites (y compris français → assertion anglaise pour 5b) ; contradictions jamais masquées ; refus des éléments non autorisés.
- **Non-régression.** `search is explainable, follows relations and hides what is not to be served`, `nothing is created in a project without a recorded consent`.
- **Mesure.** Essais B et C : coût de construction et d'interrogation de l'index inclus ; utile seulement sur missions successives où le wiki n'est pas vide (`knowledge-continuity`).
- **Risque.** 5b : fuite de données et faux sentiment de preuve.

### Phase 6. Mémoires sémantique, épisodique, procédurale
- **Contenu.** Vue épisodique par *projection* du journal (aucune nouvelle base) ; méthode = revendication enrichie (préconditions, preuves, contre-exemples, versions) ; invalidation et dégradation ; promotion conditionnée à la couverture des preuves et jamais automatique sur un succès isolé ; isolation de DELEGATION conservée.
- **Dépendances.** Phase 1.
- **Validation objective.** Projection rejouée = même résultat ; une méthode dont une précondition manque n'est pas proposée ; une méthode contredite est dégradée ; aucune donnée d'un lot privé n'apparaît hors lot.
- **Non-régression.** `test-knowledge`, `test-storage`, `test-memory-modes`, `a claim that holds a secret is not exported`.
- **Mesure.** Essai C (wiki vide contre wiki + expériences) sur missions dépendantes ; gain cumulé `Σ(Csans − Cavec) − Cconsolidation` (CORE) ; méthodes obsolètes injectées.
- **Risque.** Propagation d'une méthode fausse.

### Phase 7. Apprentissage à partir des trajectoires
- **Contenu.** Consolidation en motifs applicables à plusieurs épisodes (avec conditions, contre-exemples, versions) ; suggestion de méthode en mode `observe` ; exemple d'ADAPTIVE : signature d'erreur d'environnement → procédure de diagnostic du bac à sable, sans conclure que toute erreur de connexion est une erreur DNS.
- **Dépendances.** Phases 1 et 6.
- **Validation objective.** Reconnaissance d'une signature connue sur journaux contrôlés ; aucune suggestion hors préconditions ; l'échec d'environnement n'alimente pas l'apprentissage cognitif.
- **Mesure.** Sur des journaux rejoués d'abord (sans appel) ; réel seulement après, en essai C longitudinal.
- **Risque.** Apprendre d'un échec dont l'origine est incertaine : l'origine `unknown` reste exclue.

### Phase 8. Routage adaptatif et apprentissage statistique
- **Contenu.** Probabilité de réussite bêta-Bernoulli stratifiée (ressource, famille, version, effort, modalité, méthode de vérification, mode en covariable) avec a priori prudent quand les données sont rares ; coût attendu avec reprise comme terme d'utilité ; `observe` d'abord ; Thompson borné aux tâches sûres et réversibles ensuite, si et seulement si la calibration est bonne.
- **Dépendances.** Phases 1, 2, 6, 7.
- **Validation objective.** Score de Brier et regret estimé sur un jeu indépendant ; `fixed` inchangé ; aucune ressource inadmissible choisie (refus expliqués) ; l'exploration ne touche ni critère obligatoire ni action irréversible.
- **Non-régression.** `routing policies are interchangeable…`, `only a strict competence forbids…`, tests TEAM.
- **Mesure.** Essai A : routeur fixe contre adaptatif, à qualité minimale égale, plusieurs configurations réellement disponibles ; coût par succès (échecs inclus). **Précondition réaliste** : il faut assez de décisions admissibles ; en dessous, la phase reste en `observe`.
- **Risque.** `competency.level()` est aussi utilisé par l'affectation de TEAM.

### Phase 9. Estimation du bénéfice marginal des actions cognitives
- **Contenu.** Interface commune `ΔU(a | s)` (itération, revue, délégation, débat, recrutement, « ne rien faire »), motifs et alternatives journalisés, en `observe` ; une action requise par un critère d'acceptation, de sécurité ou de conformité n'est jamais écartée pour un rendement faible. Les décisions existantes (loop, benefit, homeostasis) ne changent qu'après preuve de gain.
- **Dépendances.** Phases 1, 6, 7 (épisodes).
- **Validation objective.** Les conseils concordent avec les décisions existantes sur un corpus rejoué, ou leurs désaccords sont expliqués ; l'obligatoire n'est jamais écarté (test dédié).
- **Non-régression.** `test-solo-loop`, `delegation: …`, `homeostasis: …`.
- **Mesure.** Essais D et F ; moins de boucles et de dépenses inutiles à qualité égale, sur des cas où elles se produisent réellement.

### Phase 10. Application aux quatre organisations
Un lot par mode, dans l'ordre validé, chacun avec son essai et sa validation :
- **SOLO** : libellé de preuve, escalade de ressource sous routage non fixe, estimation de réparation. Un essai réel où la première production échoue *naturellement* (`simple-fix`, `complex-maintenance`), pour enfin exercer la réparation sans la provoquer.
- **DELEGATION** : comparaison direct/réparti mesurée ; redécoupage non plafonné arbitrairement, mais exigeant une progression vérifiable ; coût de contexte des sous-agents ; isolation jusqu'à la jointure inchangée.
- **TEAM** : messages distinguant hypothèse, observation, demande d'aide, objection, assertion étayée ; aucune preuve exigée pour un doute ; fin de discussion sans information nouvelle ; accès du vérificateur aux procédures.
- **HIVE** : pression locale mesurée, seuils adaptatifs en `observe`, aucun rôle central permanent, ruche d'un agent légitime.

### Phase 11. Politique AUTO (facultative)
Recommandation non contraignante d'organisation, après comparaison répétée sur plusieurs scénarios ; aucun changement silencieux d'un mode explicite ; aucune modification de l'interface sans votre accord.

## 4. Récapitulatif

| Phase | Sans appel ? | Essai réel (ADAPTIVE) | Porte de sortie |
|---|---|---|---|
| 1 Mesure, intégrité, observation | oui | non | rejeu fiable, décisions identiques en `observe`, aucun secret |
| 2 Descripteur | oui | non | `fixed` identique |
| 3 Procédures | partiel | E | refus corrects, aucun droit élargi, gain net mesuré |
| 4 Contexte | partiel | B | rappel des preuves = 100 %, gain net positif |
| 5 Recherche | partiel | B, C | équivalence lexicale, contradictions jamais masquées |
| 6 Mémoires | partiel | C | projection rejouable, isolation intacte |
| 7 Trajectoires | oui (rejeu) puis C | C | aucune suggestion hors préconditions |
| 8 Routage appris | partiel | A | calibration sur jeu indépendant |
| 9 Bénéfice marginal | oui (rejeu) | D, F | obligatoire jamais écarté |
| 10 Organisations | non | D, F, SOLO naturel | contrats des quatre modes maintenus |
| 11 AUTO | non | comparaison répétée | aucun changement silencieux |

## 5. Questions à trancher avant l'implémentation

1. Fixer le vocabulaire des coûts (CORE ou ADAPTIVE) et la définition de « valeur vérifiée » à trois niveaux.
2. Valider les deux écarts à ordre : phase 1 d'intégrité en tête ; bénéfice marginal scindé.
3. Autoriser la correction de l'intégrité des observations *avant* tout autre travail, en connaissant son effet possible sur les affectations de TEAM (à figer en référence d'abord).
4. Décider si la sémantique (5b) est dans le périmètre (consentement et modèle d'embedding à choisir).
5. Chaque campagne réelle sera chiffrée séparément et soumise à autorisation ; aucune n'est prévue avant la fin de la phase 2.
