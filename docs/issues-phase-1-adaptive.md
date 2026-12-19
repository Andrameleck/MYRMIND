# Issues proposées : phase 1 d'ADAPTIVE (brouillons, non créées sur GitHub)

19 décembre 2026. Chaque issue suit le modèle `.github/ISSUE_TEMPLATE/issue.md` : constat, pourquoi, hypothèse, proposition, critères, risques. Elles découlent de l'[audit](audit-adaptive.md) et du [plan](plan-integration-adaptive.md) (phase 1). Branche de travail : `dev`, une branche liée par issue. Jalon : 0.5.0.

Ordre conseillé : 1 → 2 → 3 → 4 → (5, 6, 7, 8, 9 dans n'importe quel ordre, 6 avant 9).

---

## 1. Figer les affectations de référence de TEAM avant de toucher aux observations
**Étiquettes :** phase-1, mode:team, prérequis

**Constat.** TEAM choisit qui prend une tâche avec `competency.level()` et `competency.score()` (`core/competency.mjs`), calculés à partir de la table `observations`. L'issue 2 va changer ce que cette table contient.

**Pourquoi c'est un problème.** Sans point de départ, on ne saura pas si un changement d'affectation vient de la correction voulue ou d'une erreur.

**Hypothèse.** Sur des scénarios scriptés, les affectations de TEAM sont déterministes (graine fixe). On peut donc les enregistrer et les comparer après coup. À vérifier : que tous les cas de `test-team-core` et du simulateur sont bien déterministes.

**Proposition.** Ajouter un test « affectations de référence » qui rejoue quelques scénarios du simulateur et compare qui prend quelle tâche à un fichier de référence versionné. Aucun changement de comportement.

**Critères.** Le test passe sur `dev` actuel ; il échoue si une affectation change ; les 213 tests existants restent verts.

**Risques / dépendances.** Aucune dépendance. À faire avant l'issue 2.

---

## 2. Les observations de compétence ne comptent que les résultats admissibles
**Étiquettes :** phase-1, bug, intégrité

**Constat.** Chaque verdict (`task.accepted` ou `task.refused`) écrit une observation `ok = réussi/échoué`, y compris quand le verdict vient d'une auto-revue (`method: 'self'`) ou quand l'échec est dû à l'environnement. `routing.quality()` et `competency.level()` ne lisent que `ok` et ignorent `method`.

**Pourquoi c'est un problème.** Un échec causé par le bac à sable abaisse la compétence estimée d'un modèle ; une auto-revue la relève. Le routage et TEAM apprendraient de données fausses.

**Hypothèse.** La colonne `method` suffit à écarter l'auto-revue. Pour l'environnement, l'origine du diagnostic existe déjà dans `check.recorded` (depuis 0.4.0) mais n'est pas reliée à l'observation. À vérifier : que le lien tâche + révision permet de retrouver l'origine sans nouvel événement.

**Proposition.** Ajouter à l'observation l'origine de l'échec et le caractère indépendant de la preuve ; ne compter dans les estimations que les observations dont la preuve est indépendante (test exécuté, revue d'un autre agent, utilisateur) et dont l'échec n'a pas une origine d'environnement ou inconnue. Les observations écartées restent consultables. Aucune règle de décision ne change.

**Critères.** Tests : une auto-revue ne modifie pas l'estimation ; un échec d'environnement non plus ; un échec de produit établi la baisse ; l'issue 1 montre les écarts d'affectation, expliqués. Tests existants (`only a strict competence forbids…`) restent verts.

**Risques / dépendances.** Dépend de l'issue 1. Peut déplacer des affectations de TEAM : à montrer, pas à cacher.

---

## 3. Les revendications d'échec portent l'origine du diagnostic
**Étiquettes :** phase-1, bug, connaissances

**Constat.** `checkClaim` et `failureClaim` (`core/knowledge.mjs`) écrivent « Failed: la commande … a échoué » sans dire si l'échec vient du produit, de l'environnement ou d'une cause inconnue. Cette information existe dans `check.recorded`.

**Pourquoi c'est un problème.** Une mission suivante lirait un échec d'environnement (par exemple `localhost` non résolu) comme un défaut du code et réécrirait du code pour rien.

**Hypothèse.** Il suffit de copier origine, certitude et signature dans les conditions de la revendication. À vérifier : l'effet sur la déduplication des revendications (mêmes texte et conditions).

**Proposition.** Ajouter origine, certitude et signature aux conditions et au texte de la revendication d'échec ; une origine inconnue est dite « non établie ».

**Critères.** Test : un échec d'environnement produit une revendication qui le dit ; un échec de produit aussi ; un échec d'origine inconnue ne l'affirme pas. Les tests de connaissances restent verts.

**Risques / dépendances.** Les anciennes revendications n'ont pas ce champ : elles sont lues comme « origine non établie ».

---

## 4. Séparer le niveau de preuve dans la décision de la boucle SOLO
**Étiquettes :** phase-1, mode:solo, amélioration

**Constat.** `loop.decided` indique `kind: satisfied`, `certainty: established` dès que la commande de contrôle proposée par l'agent réussit. Dans l'essai SOLO 0.4.0, 9 tests ont réussi alors que l'évaluation externe perdait 4 points.

**Pourquoi c'est un problème.** « Objectif satisfait » se lit comme « les exigences de l'utilisateur sont remplies », alors que le moteur ne sait que « le contrôle interne a réussi ».

**Hypothèse.** Le moteur ne peut pas savoir ce que la commande couvre ; il peut seulement dire quel type de preuve existe. À vérifier : que le champ ajouté ne casse aucun lecteur de l'événement.

**Proposition.** Ajouter un champ `proof` (`internal-check`, `independent-check`, `user`) dans `loop.decided` et dans l'affichage, sans renommer `satisfied` ni changer les décisions.

**Critères.** Test : une décision d'acceptation sur contrôle de l'agent porte `internal-check` ; les 13 tests de la boucle restent verts ; l'essai SOLO rejoué sur son journal donne `internal-check`.

**Risques / dépendances.** Aucune ; le champ est facultatif.

---

## 5. Mesurer la reprise et le contrôle à part de la production
**Étiquettes :** phase-1, mesure

**Constat.** `core/measures.mjs` range `produce`, `explore` et `repair` dans la même catégorie « cognitive » ; il n'y a pas de catégorie « contexte » ni « contrôle ».

**Pourquoi c'est un problème.** On ne peut pas dire combien coûtent les corrections ni la coordination (c'est le cœur de l'efficience selon ADAPTIVE).

**Hypothèse.** La révision de la tâche et l'action suffisent à séparer reprise et production, sans nouvel événement. À vérifier sur les journaux réels des paliers.

**Proposition.** Ajouter les catégories production, reprise, contrôle, coordination, contexte au rapport, sans toucher aux totaux existants ; chaque dépense compte une seule fois.

**Critères.** Sur les journaux réels existants, les catégories somment au total mesuré ; une mesure manquante reste `null`.

**Risques / dépendances.** Lecture seule du journal : risque faible. Dépend de l'issue 9 pour le mot « valeur ».

---

## 6. Mesurer la composition de l'entrée d'un appel
**Étiquettes :** phase-1, mesure

**Constat.** Dans l'essai SOLO, l'entrée mesurée est de 12 129 jetons, l'invite construite par l'adaptateur de 7 772 caractères (environ 1 900 jetons) et le contexte de MYRMIND de 131 jetons. On ne sait pas d'où vient le reste.

**Pourquoi c'est un problème.** Sans cette mesure, on risque d'optimiser le contexte alors que le coût est ailleurs (la sortie représentait 84 % du coût pondéré).

**Hypothèse.** L'essentiel de l'entrée est du surcoût du client et des instructions, hors du contrôle du Context Engine. Un seul run : à confirmer sur d'autres journaux.

**Proposition.** Journaliser par appel la taille de chaque bloc (instructions, tâche, contexte, fichiers lus, historique de réparation) et la part que le fournisseur ajoute, quand elle est connue. Texte envoyé inchangé.

**Critères.** Invite identique avant et après (test sur corpus) ; blocs sommés ≈ entrée estimée ; inconnu reste `null`.

**Risques / dépendances.** Aucun changement de comportement. Résultat attendu : un tableau qui décide si la phase 4 du plan vaut la peine.

---

## 7. Versionner les événements et ajouter les deux manquants
**Étiquettes :** phase-1, événements

**Constat.** ADAPTIVE demande six événements. Il en existe des équivalents partiels (`routing.decided`, `context.built`, `competency.observed`, `claim.promoted`) ; `operation.result` et `efficiency.decision` n'existent pas.

**Pourquoi c'est un problème.** Sans champs communs, les décisions de SOLO, DELEGATION et HIVE ne se comparent pas.

**Hypothèse.** Ajouter des champs facultatifs et une version suffit ; l'événement `efficiency.decision` peut d'abord seulement recopier les décisions existantes.

**Proposition.** Champs supplémentaires facultatifs avec version incrémentée ; réducteurs vides pour les deux nouveaux événements (obligatoire dans `core/state.mjs`) ; aucune règle de décision modifiée.

**Critères.** Les journaux anciens se rejouent ; deux reprises ne doublent aucun événement ; tests du noyau verts.

**Risques / dépendances.** Un événement sans réducteur casse le rejeu : test explicite.

---

## 8. Mode d'observation (`adaptive.mode`)
**Étiquettes :** phase-1, infrastructure

**Constat.** Rien ne permet de journaliser une recommandation sans l'appliquer.

**Pourquoi c'est un problème.** On ne peut valider un routage ou une estimation qu'après les avoir activés, donc sans filet.

**Hypothèse.** Un événement sans effet d'état (comme `check.recorded`) suffit. À vérifier : qu'aucune stratégie ne lise ces événements.

**Proposition.** Paramètre de mission `adaptive: { mode: 'off' | 'observe' | 'on' }` par mécanisme, `off` par défaut ; en `observe`, le conseil est écrit et jamais lu.

**Critères.** Test d'équivalence : mêmes décisions et mêmes événements, hors événements de conseil, avec `off` et `observe`.

**Risques / dépendances.** Dépend de l'issue 7.

---

## 9. Définir « valeur vérifiée » à trois niveaux
**Étiquettes :** phase-1, conception

**Constat.** `core/measures.mjs` divise par le nombre de tâches acceptées, or une tâche peut être acceptée sans preuve externe ou attendre la personne.

**Pourquoi c'est un problème.** Le dénominateur de l'efficience n'a pas de définition commune ; deux rapports peuvent ne pas parler de la même chose.

**Hypothèse.** Trois niveaux suffisent : contrôle interne réussi, exigences externes vérifiées, acceptation humaine. À valider avec vous, car cela fixe le vocabulaire des rapports.

**Proposition.** Un court document de conception plus un champ calculé depuis le journal ; vocabulaire des coûts d'ADAPTIVE avec table de correspondance vers celui de CORE.

**Critères.** Votre validation du vocabulaire ; le rapport distingue les trois niveaux sur les journaux existants.

**Risques / dépendances.** Décision de conception : à trancher avant l'issue 5.

---

## 10. Test de fuite de secrets dans le journal
**Étiquettes :** phase-1, sécurité

**Constat.** Les ressources refusent les champs ressemblant à des secrets et le wiki n'exporte pas une revendication qui en contient, mais aucun test ne parcourt le journal complet d'une mission.

**Pourquoi c'est un problème.** Les nouveaux événements d'ADAPTIVE (paramètres, diagnostics, sorties) pourraient laisser passer une clé.

**Hypothèse.** `secretsIn` (`app/store.mjs`) peut servir à scanner tous les événements. À vérifier : taux de faux positifs sur les journaux de test.

**Proposition.** Un test qui rejoue des missions scriptées avec une fausse clé en environnement et vérifie qu'elle n'apparaît dans aucun événement, ni dans les sorties conservées.

**Critères.** Le test passe ; il échoue si on écrit la clé dans un événement.

**Risques / dépendances.** Aucune.
