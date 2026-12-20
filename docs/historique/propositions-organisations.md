# Propositions d'amélioration des quatre organisations

**Statut : SOLO est implémenté en 0.4.0 ([solo-boucle.md](../solo-boucle.md)) ; Délégation, Team et Hive restent des propositions** (non implémentées). Rédigées après le palier 1 de MYRMIND-BENCH (une création complète d'HydroSim par organisation, `gpt-6.1-sol`, effort `low`, un run par cellule) et le lot 1 d'infrastructure. Elles restent sous les définitions de [conception-modes.md](../conception-modes.md) et l'architecture de [architecture.md](../architecture.md) : le cœur reste déterministe, les stratégies décident seulement, les adaptateurs exécutent, et ce qui est exigé par le code (budget, droits d'écriture, preuve, indépendance du contrôle) n'est jamais demandé par un prompt.

## Règles communes à toutes les propositions

1. **Aucune optimisation pour HydroSim.** Une règle porte sur des propriétés génériques d'une mission (taille d'une tâche, nombre de refus, coût déjà engagé, chevauchement d'écritures, nature d'un échec), jamais sur son contenu, ses fichiers ou son domaine. Aucune chaîne propre au scénario n'entre dans une stratégie.
2. **Validation hors HydroSim avant toute décision.** Chaque règle est d'abord testée par la simulation déterministe (`sim/`) et par des tests de cœur, puis, si une campagne est un jour autorisée, mesurée sur les autres scénarios du banc (`feature-development`, `complex-maintenance`, `knowledge-continuity`) et sur au moins une tâche courte où l'organisation ne doit **pas** se mettre à coordonner.
3. **Borné par les ressources.** Toute boucle a un plafond de jetons, d'appels et de temps lu dans le budget de la mission ; un plafond atteint produit une sortie explicite (statut, raison journalisée), pas un silence.
4. **Distinguer l'environnement du produit** : une règle de réparation ou de découpage ne se déclenche pas sur un échec que le diagnostic du moteur (`core/diagnosis.mjs`, lot 1) rattache à l'environnement.
5. **Observable.** Chaque règle écrit un événement journalisé avec sa raison, pour que le banc mesure son déclenchement sans interpréter les mots d'un agent.
6. **Pas de changement d'apparence ni d'ergonomie** de l'extension ; aucune règle ne demande une nouvelle zone de saisie.

## Solo : boucle autonome de production, validation et réparation

**Constat (palier 1).** Un tour, 9 797 jetons de sortie, 204 s ; le contrôle exécuté par le moteur (`npm test`) a échoué ; la politique `agent` n'autorise qu'une activation de production (`calls++ < 1`, `strategies/index.mjs`) et ne recrute personne ; la tâche est restée en `review` et la mission en `WAITING_USER`. Propriété de l'organisation, pas du modèle.

**Proposition.** Garder un seul agent et ajouter à Solo une boucle bornée, pilotée par le moteur sans modèle :
1. produire ; 2. le moteur exécute le contrôle proposé par l'agent (commande non triviale, `core/checks.mjs`) ; 3. si échec d'origine « produit », une activation de **réparation** reçoit la sortie réelle (lot 1) ; 4. recommencer jusqu'à réussite, ou jusqu'à l'un des plafonds : nombre de réparations (valeur de départ 3), part du budget (au plus la moitié du budget restant à chaque tour), durée.
**Arrêts explicites :** réussite ; plafond atteint (statut `WAITING_USER` avec le dernier échec et la liste de ce qui a été tenté) ; échec d'origine « environnement » (arrêt immédiat avec le diagnostic, pas de réparation inutile) ; deux réparations successives qui laissent le même échec (empreinte de la sortie identique) → arrêt, pas de troisième.
**Pas de sous-agent** : l'agent unique garde son identité, sa session et son contexte ; aucune création d'agent, aucun message.
**Conformité.** Solo reste « le chat est l'agent, aucune consigne imposée » : la boucle n'ajoute aucun texte au prompt de travail, seulement la sortie réelle d'un contrôle que l'agent a lui-même demandé. À décider : en modalité native (outils propres du client) l'agent exécute déjà ses tests ; la boucle ne s'applique alors qu'au contrôle du moteur.
**Tests à ajouter.** Cœur : un échec produit déclenche exactement une réparation ; un échec d'environnement n'en déclenche aucune ; la même empreinte deux fois arrête ; le plafond de réparations ; jamais d'agent créé. Simulation : un Solo qui échoue puis réussit, un Solo qui échoue toujours.
**Risques.** Coût multiplié par le nombre de réparations (borné) ; une réparation qui masque une erreur de conception (le contrôle reste la seule preuve). **Mesures** : nombre de réparations, part du coût de réparation, taux de réussite après réparation, contrôles passés au premier tour.

## Délégation : bénéfice marginal et fin du redécoupage inutile

**Constat (palier 1).** 31 appels, 773 k jetons. 9 décisions de délégation, dont 8 « le parent le fait lui-même : économise 0 ou 1, coûte 1,3 ou 1,6 » ; une seule délégation réelle (2 appels pour 29 sur l'orchestrateur) ; 12 tâches issues de découpes successives après des refus ; 12 commandes rejetées (écritures qui se chevauchent, activation déjà en vol, annulation d'une tâche dont d'autres dépendent) ; arrêt à 85 % du budget avec cinq tâches ouvertes.

**Proposition.**
1. **Estimation du bénéfice marginal déjà calculée, rendue contraignante.** Le coût de délégation (« coûte » : contexte répété, démarrage, intégration) est comparé au gain de temps et d'indépendance (« économise ») ; un `split` n'est proposé que si le gain estimé dépasse le coût d'une marge fixée par configuration. Sinon la tâche est traitée par l'orchestrateur **sans créer d'enfants** et sans nouveau découpage.
2. **Profondeur et nombre de tâches bornés.** Un découpage par refus n'est autorisé qu'une fois par tâche d'origine, jamais sur une tâche déjà issue d'un découpage ; le nombre de tâches ouvertes est plafonné au budget (tâches ≈ budget restant / coût moyen d'une tâche livrée).
3. **Cause du refus avant le redécoupage.** Un refus dû à un échec d'environnement, ou un second refus identique (même empreinte de sortie), ne déclenche pas de découpe : réparation directe ou arrêt avec la raison.
4. **Annulation cohérente.** Une tâche remplacée par ses enfants peut être annulée en un seul commandement qui réattribue ses dépendants (aujourd'hui `task.cancel` est refusé : « other tasks depend on it »).
5. **Pas de coordination sans parallélisme réel.** Quand les ensembles d'écriture des tâches se chevauchent, elles sont ordonnées (une activation par agent) et traitées par un seul exécutant ; on ne paie pas de sous-agent pour un travail qui ne peut pas se faire en parallèle.
**Conformité.** « Il fait lui-même les petites tâches » et « sous-agents qui ne se parlent pas » : tout reste. On resserre la décision de déléguer sur le critère que la définition annonce (tâches indépendantes).
**Tests.** Cœur : un plan dont toutes les tâches se chevauchent n'ouvre aucun sous-agent ; un refus d'environnement ne découpe pas ; profondeur maximale ; annulation avec dépendants ; coût de coordination ≤ part fixée du budget dans la simulation. **Mesures** : délégations réelles / décisions, appels de coordination, tâches ouvertes à la clôture, commandes rejetées.

## Team : de véritables échanges cognitifs

**Constat (palier 1).** 11 messages, **tous du même gabarit** (« Task build was refused; advice wanted. », sans preuve) ; leur seul effet mesurable est de passer le tour. L'information utile (le défaut réel et son cas) passe par les refus de revue argumentés. Cinq directives de l'orchestrateur refusées (recrutement sans domaine, affectation à un poste inexistant, membre occupé). Le vérificateur, sans outil d'exécution, n'a produit que des revues statiques refusées trois fois.

**Proposition.**
1. **Messages à contenu.** Un message d'aide ou d'objection porte obligatoirement : la tâche, les affirmations visées (identifiants de claims), les preuves (extrait de sortie de contrôle, fichiers et empreintes), et la question précise. Un message sans ce contenu est refusé par le cœur, pas par le prompt : on ne remplace plus l'échange par un gabarit.
2. **Preuve jointe automatiquement.** Quand une tâche est refusée, le moteur joint au fil de discussion la sortie réelle du contrôle et le diagnostic (lot 1), de sorte que l'entraide commence là où l'échec s'est produit.
3. **Désaccord structuré.** Une objection est un acte distinct (`objection` : claim visée, argument, preuve) qui appelle une réponse (acceptation, réfutation avec preuve, ou question). Un désaccord non résolu après deux échanges est arbitré par le chef, avec la décision journalisée ; le plafond de messages existant reste en vigueur.
4. **Validation indépendante effective.** Le vérificateur reçoit de la part du moteur le résultat du contrôle exécuté (il ne peut pas exécuter lui-même) et rend un verdict lié à la révision ; un second membre ne valide que ce qu'il n'a pas produit (règle déjà présente pour `independent_review`, étendue aux preuves de contrôle).
5. **Directives valides par construction.** Le chef voit la liste des membres, des domaines et des postes libres au moment de décider ; les directives invalides refusées cinq fois sont un défaut d'interface avec le modèle, pas une propriété d'organisation.
**Conformité.** « Échanges libres, plafonnés (féliciter, questionner, débattre) » : on garde la liberté de ton, on exige seulement que l'échange référence des éléments vérifiables, et on garde les plafonds.
**Tests.** Cœur : message sans preuve refusé ; objection → réponse obligatoire ; arbitrage après deux échanges ; verdict lié à la révision ; plafond de messages. **Mesures** : part des messages avec preuve, objections résolues, refus corrigés après échange, coût de communication rapporté au gain de validation.

## Hive : subdivision autonome, signaux de difficulté, recrutement émergent

**Constat (palier 1).** Une seule tâche `goal` (la première proposition invalide par identifiant) ; population cible 1 aux 19 évaluations ; signaux déposés (opportunité 0,3 ; exploration 0,1) trop faibles ; trois refus consécutifs de la revue de soi puis `failed` ; aucun recrutement, aucun message, aucune subdivision. Le mécanisme n'a **pas été exercé** ; on ne sait pas s'il fonctionne.

**Proposition.** Rester dans les quatre barres de contrôle de la définition (peu de besoins par action, profondeur limitée, évaporation, budget) et leur ajouter ce qui manque pour qu'un besoin trop gros devienne visible :
1. **Signal de difficulté.** Chaque refus, réparation ou dépassement de temps sur un besoin dépose un signal de difficulté proportionné au besoin (taille du périmètre en fichiers et lignes visées, nombre d'échecs, budget déjà dépensé), calculé par le moteur sans modèle.
2. **Subdivision autonome.** Au-dessus d'un seuil de difficulté (premier refus d'un besoin dont le périmètre dépasse un plafond de taille), un agent de caste « architecte » est sollicité pour découper le besoin en besoins minuscules à critère vérifiable, bornés par la profondeur et le nombre de besoins créés par action ; le besoin d'origine est remplacé, pas dupliqué.
3. **Recrutement émergent.** La population cible est une fonction de la pression (besoins prêts non pris, signaux d'opportunité cumulés), pas une constante ; elle est bornée par le budget. Un besoin prêt non pris pendant un délai fixé, ou deux besoins prêts à écritures disjointes, relèvent la cible d'une unité.
4. **Réaction aux échecs répétés.** Après deux échecs sur un même besoin : changer de caste (réparatrice puis architecte), puis, au troisième, escalade vers un modèle moyen (déjà prévue par la définition), puis arrêt arbitré par la reine avec la raison. Même empreinte d'échec deux fois : arrêt de la boucle de réparation.
5. **Vérification de cohérence exécutée.** La clôture d'un besoin de code demande que le contrôle exécuté par le moteur ait réussi (déjà vrai pour `final-check`) ; une revue de soi seule ne ferme pas un besoin.
**Conformité.** Un besoin reste « l'unité unique » ; la reine ne distribue rien ; l'essaim choisit ; le comportement émerge de signaux déposés. Les seuils sont des paramètres, jamais des consignes de contenu.
**Tests.** Cœur et simulation : un besoin large qui échoue se subdivise ; un besoin minuscule qui échoue ne se subdivise pas ; la cible de population monte avec la pression puis redescend ; profondeur et nombre de besoins plafonnés ; deux échecs identiques arrêtent la boucle. **Mesures** : population au cours du temps, besoins subdivisés / créés, échecs répétés avant escalade, coût de coordination.

## Ordre proposé et validation

| Ordre | Lot | Raison |
|---|---|---|
| 1 | Solo : boucle de réparation bornée | la plus petite, la plus générale, ne touche aucune autre organisation |
| 2 | Délégation : estimation contraignante, plafonds de découpage | règles de décision pures, testables par simulation |
| 3 | Team : messages à contenu, objections | touche le cœur (messages) et la grammaire du chef |
| 4 | Hive : signaux de difficulté, subdivision, recrutement | le plus risqué : change une dynamique émergente ; à faire en dernier, avec les mesures des lots précédents |

Pour chaque lot : tests de cœur, simulation, relecture indépendante, mesure sur les scénarios autres qu'HydroSim, puis décision. **Aucune campagne réelle n'est lancée sans autorisation.**
