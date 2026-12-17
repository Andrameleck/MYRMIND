# Revue de cohérence des quatre stratégies

16 décembre 2026. Porte sur le **nouveau noyau** (`core/`, `strategies/`, `sim/`), non livré. Les quatre modes utilisables dans l'extension n'ont pas été évalués et n'ont pas changé.

État mis à jour après la [finalisation de Solo et Délégation, le registre et les mesures](bilan-solo-delegation-registre.md). « I » veut dire vérifié avec des agents fictifs : aucun modèle réel n'a été appelé.

Références : la spécification (v1.0) et les cinq PDF de [docs/models](models/) (« S » Solo, « D » Délégation, « T » Team, « H » Hive, « C » CORE).

## Légende

| Code | Sens |
|---|---|
| **I** | implémenté : une règle du moteur ou un service, couvert par un test |
| **S** | simulé : politique fictive ou hypothèse paramétrable, rien qui vaille pour un vrai modèle |
| **P** | partiel : une partie manque, ou la mécanique existe sans être branchée |
| **A** | absent |
| **R** | reporté explicitement à une phase ultérieure |

Colonnes : So = Solo, De = Delegation, Te = Team, Hi = Hive. « — » : sans objet dans ce mode.

## 1. Services communs

| Mécanisme | Réf. | So | De | Te | Hi | Remarque |
|---|---|---|---|---|---|---|
| Journal, projections, idempotence, relecture | S19, D22 | I | I | I | I | |
| Baux, jetons, activations inconnues | H20, D22 | I | I | I | I | |
| Réservation de budget, seuil des 85 % | D20 | I | I | I | I | seuil testé ; limite souple |
| Plafond d'appels simultanés | D8 | I | I | I | I | |
| Actions sans modèle (déterministes, outils) | C9 | I | I | I | I | TEAM les ignorait : corrigé à cette revue |
| Contexte automatique avant chaque appel | C12 | I | I | I | I | tokens estimés |
| Assertions, preuves, statuts, portées | S13, C11 | I | I | I | I | preuves `report`, `file`, `source` crues sur parole |
| Invalidation et expiration des connaissances | S15 | P | P | P | P | commandes prêtes ; rien dans la boucle ne les appelle |
| Consolidation | S15, H15 | P | P | P | P | déclencheurs seulement ; aucune synthèse |
| Projection en pages Markdown | S12 | A | A | A | A | |
| Recherche (texte et graphe) | S14 | I | I | I | I | ni synonymes, ni autre langue ; vectorielle R |
| Validation par preuve, revue, test | S9, D11 | I | I | I | I | accord prouvé par une vérification exécutée |
| Cognitive Router : éligibilité | C6 | I | I | I | I | contraintes ajoutées : données sortantes, mémoire locale |
| Registre : modèles, accès, performances observées | demande du 16/12 | I | I | I | I | choisit une configuration `accès.effort` ; descriptions fictives seulement |
| Révision du plan, reprise après quarantaine | demande du 16/12 | I | I | I | I | `task.cancel`, `amend`, `answer`, `reopen` ; reprise réservée à l'utilisateur |
| Absence de progrès : même travail rendu deux fois | S9 | I | I | I | I | dépend de l'empreinte fournie par l'adaptateur |
| Cognitive Router : politiques et score | C7 | P | P | P | P | quatre politiques ; optimisation de mission A |
| Repli et escalade selon la cause | C8 | A | A | A | A | |
| Dimensionnement quantitatif et qualitatif | C5 | P | P | P | P | champs d'action enregistrés ; ni effort, ni volume, ni estimation |
| Sessions et points de reprise | S16, D19 | S | S | S | S | trois politiques ; aucune session réelle |
| Adaptateurs et capacités déclarées | C6 | S | S | S | S | un seul adaptateur fictif |
| Mesure des ressources | C18 | I | I | I | I | mesures brutes et provenance, inconnu conservé ; valeurs simulées, aucun adaptateur réel |
| Permissions calculées depuis le confinement | D21 | I | I | I | I | aucun bac à sable réel |
| Identité de l'auteur d'une commande | D21 | P | P | P | P | le moteur croit l'appelant |

## 2. SOLO et DELEGATION

| Mécanisme | Réf. | So | De | Remarque |
|---|---|---|---|---|
| Un seul agent décisionnel, un appel à la fois | S4 | I | — | |
| Aucune revue implicite ; critère ouvert sinon | S9 | I | — | |
| Plan révisable par l'agent | S6 | I | I | retrait, dépendances, difficulté ; la décision de réviser reste simulée |
| Détection de boucle et d'absence de progrès | S9 | P | P | livraison identique arrêtée ; l'empreinte action + état + erreur de SOLO manque |
| Étoile parent ↔ sous-agents | D4 | — | I | |
| Seul le parent crée, attribue et vérifie | D4-5 | — | I | |
| Montée des résultats | D11 | — | I | par la livraison |
| Montée des blocages et demandes de précision | D12 | — | S | demande au parent, réponse, reprise |
| Isolation des lots, publication à la jointure | D10 | — | I | connaissances ; pas les fichiers |
| Effectif `n* = min(…)` | D8 | — | I / S | 4 au plus imposé par le moteur ; calcul par la stratégie |
| Mandat par sous-agent (tâche, chemins, capacités, essais, session) | D7 | — | I | exigé pour prendre un bail ; 2 essais |
| Exécution directe par l'orchestrateur | demande du 16/12 | — | S | une seule tâche ordinaire et aucun lot ouvert ; règle fixe, sans estimation de bénéfice |
| Jointure : schéma, base, périmètre, tests intégrés | D11 | — | P | verdict par tâche, périmètre contrôlé, intégration vérifiée dès deux livraisons qui écrivent (verdict simulé) ; schéma et révision de base non contrôlés |
| Reprise sur échec (préciser, changer de modèle, redécouper) | D12 | — | P | réponse à un blocage, autre ressource, autre sous-agent, tâche corrective ; redécoupage non décidé par la stratégie |

## 3. TEAM

| Mécanisme | Réf. | État | Remarque |
|---|---|---|---|
| Orchestrateur comme autorité, ne produit pas | T9 | I / S | autorité imposée ; décisions calculées |
| Départ avec l'orchestrateur seul | T12 | S | |
| Plafond de 1 à 4 exécutants | T14 | S | non imposé par le moteur (voir V2) |
| Postes construits au besoin | T5 | S | gabarit ; composition libre R |
| Mandats versionnés | T5 | P | périmètre imposé ; droits, interdictions, budget non |
| Requis, déclaré, observé distincts | T6 | I | ajouté à cette revue |
| Compétence insuffisante : score, pas interdit | demande du 16/12 | I | interdit seulement si `strictCompetencies` |
| Recouvrement et couverture | T7 | S | calculés, non utilisés pour recruter |
| Priorités divergentes | T8 | S | quatre tempéraments |
| Score d'affectation | T11 | P | sans le coût |
| Recruter contre réaffecter ou renforcer | T12 | P | pas de comparaison de valeur |
| Renforcement (contexte, modèle, effort, outils) | T12-13 | A | seule l'aide d'un pair existe |
| Aide, transfert, escalade | T13 | S | escalade sans réponse |
| Messagerie horizontale bornée | T15 | I | adresse par compétence A |
| Débat à critères et preuves | T16 | S | seulement sur tâche marquée ; aucune preuve testée |
| Arbitrage et décision tracée au wiki | T17 | I / S | registre imposé ; choix calculé |
| Sous-équipes, référents | T18 | A | |
| Annuaire des expertises | T20 | P | fonction présente et testée, non utilisée par la stratégie |
| Réorganisation, archivage | T14 | S | ni fusion ni scission de postes |

## 4. HIVE

| Mécanisme | Réf. | État | Remarque |
|---|---|---|---|
| Ni reine ni orchestrateur | H3 | I | refus testés : attribuer, mandater, décider, recruter |
| Autosélection individuelle | H9 | S | ordre tiré au sort ; voir V5 |
| Un agent au départ, croissance avec hystérésis | H10 | S | testé sur 10 graines |
| Plafond de 8 | H10 | S | non imposé par le moteur (V2) |
| Seuils, utilité, softmax, repos | H9 | S | coût identique entre candidats |
| Phéromones, évaporation, planchers | H6-7 | I | dépôts par le moteur |
| Diffusion, adaptation des seuils | H7, H11 | A | |
| Tâches autonomes | H5 | S | |
| Dormance | H8 | I | |
| Communication directe | H17 | I | adressage par compétence ou destinataire choisi |
| Forums, coalitions, génome social, confiance | H18 | A | |
| Terminaison sur preuve | H21 | I | vérification finale ; BLOCKED, EXHAUSTED |
| Consolidation comme action | H15 | P | choisie et payée, sans effet |

### Attribution centralisée : ce qui a été vérifié

Le moteur n'affecte rien : dans `hive`, aucune commande d'attribution n'est acceptée et dix exécutions n'en produisent aucune. Trois choix restent faits par le code commun de la stratégie, et non par un agent :

1. **la rédaction d'une demande d'aide** au nom du producteur (le destinataire est désormais trouvé par compétence) ;
2. **le profil réveillé** par l'homéostasie ;
3. **l'ordre de choix** des agents, tiré au sort, dans un seul processus : ce que l'un prend disparaît de la vue du suivant.

Aucun n'attribue une tâche.

## 5. Défauts trouvés par la revue

Corrigés (chacun a un test dans `scripts/ci/test-invariants.mjs` ou `test-team-core.mjs`) :

1. TEAM : un mandat réduit après l'attribution laissait prendre le bail.
2. TEAM : un membre archivé pouvait prendre un bail et appeler un modèle.
3. TEAM : une tâche sans modèle n'était jamais exécutée.
4. DELEGATION : avec des ressources déclarées, l'orchestrateur appelait un modèle hors registre et la mission restait bloquée.
5. TEAM : une compétence estimée insuffisante interdisait l'attribution.

## 6. Invariants non tenus ou non testés

| N° | Constat | Risque pour les expériences | À faire avant |
|---|---|---|---|
| V1 | ~~Revue acceptée sans appel de revue~~ **corrigé** | | |
| V2 | Les plafonds d'effectif (4 en TEAM, 8 en HIVE) ne sont tenus que par les stratégies | une stratégie fautive dépasse sans alerte | TEAM réel |
| V3 | L'auteur d'une commande est cru | un modèle doté d'un outil pourrait usurper un rôle | tout outil donné à un modèle |
| V4 | Contrôle des fichiers écrits : **fait après coup**, non branché à un adaptateur réel | hors périmètre détecté, pas empêché | SOLO réel |
| V5 | L'ordre de tirage de HIVE n'a pas de test d'équité | un agent pourrait être toujours servi le dernier | HIVE réel |
| V6 | ~~Suivi d'un appel perdu au redémarrage~~ **corrigé** | | |
| V7 | Une identité d'agent vaut pour tout le projet | les compétences observées se mélangent entre missions | TEAM réel |
| V8 | La coupure du réseau et la confidentialité ne sont pas vérifiables | fuite de données | ressources distantes |
| V9 | Dépassement réel du budget par un appel parti : enregistré, non borné | coût supérieur au plafond | ressources payantes |

## 7. Divergences qui compromettraient une comparaison

1. **Les stratégies n'ont pas la même maturité.** SOLO et DELEGATION couvrent leur contrat avec des décisions fixes ; TEAM et HIVE ont des mécanismes propres. Le contrôle intégré n'existe que dans DELEGATION (à la jointure) et HIVE (à la clôture), pas dans SOLO ni TEAM. Une comparaison réelle mesurerait l'écart de travail, pas l'organisation.
2. **La revue n'est pas la même** : producteur en SOLO, parent en DELEGATION, pair en TEAM et HIVE.
3. **Les tâches à arbitrage sont déclarées par le scénario.** Le bénéfice d'un débat ne peut pas apparaître autrement.
4. **Aucun modèle de l'erreur de conception** : un mauvais choix d'architecture ne coûte rien aux tâches suivantes, alors que c'est là que la délibération peut servir.
5. **La spécialisation est sans effet** sur le succès simulé : la compétence déclarée ne change pas la probabilité de réussir.
6. **Les coûts d'organisation sont incomplets** : `coordinationFactor` à 0 par défaut, coût du routage et de la consolidation non comptés.

## 8. Scénarios à ajouter

| Étude | Paramètre ou scénario | Bénéfice à pouvoir observer | Coût à compter |
|---|---|---|---|
| Collaboration | tâches à deux expertises ; `helpGain` | moins de tentatives | messages, réponses |
| Délibération | décision amont dont dépendent d'autres tâches ; option fausse détectable | moins de reprises en aval | appels de débat, délai |
| Mémoire | suite de missions apparentées, wiki froid puis chaud ; notes périmées | contexte et erreurs répétées en baisse | consolidation, erreurs propagées |
| Spécialisation | succès fonction de la compétence vraie, cachée et distincte de la déclarée | meilleure attribution | recrutement, contexte |
| Organisation inutile | tâches séquentielles simples | aucun : témoin où SOLO doit gagner | tout surcoût |

Chaque effet reste nul par défaut et coupable. Ces scénarios montrent ce que coûte un mécanisme et à partir de quel effet il rembourse ; ils ne prouvent pas l'effet.

## 9. Mise à jour du 17 décembre 2026 : décisions cognitives, modalités, panneau

| Exigence des PDF | So | De | Te | Hi | Statut |
|---|---|---|---|---|---|
| Décision d'organisation par une ressource cognitive, règles en repli (T, H, D) | — | **I** | **I** | **I** | substitut (modèles fictifs) ; aucun vrai modèle |
| Création dynamique de postes, recrutement, renforcement, réaffectation (T) | — | — | **I** | — | substitut |
| Arbitrage par l'orchestrateur avec dissidence conservée (T) | — | — | **I** | — | substitut |
| Décision individuelle, auto-sélection, tâche créée, demande d'aide, repos (H) | — | — | — | **I** | substitut |
| Population : le moteur la règle, l'agent peut se mettre en repos (H) | — | — | — | **I** | simulation |
| Estimation du bénéfice de délégation et du coût de mise en contexte (D) | — | **I** | — | — | non calibrée |
| Redécomposition d'une tâche refusée (D) | — | **I** | — | — | substitut |
| Jointure : forme, base, conflits, périmètre, intégration (D) | — | **I** | — | — | simulation + test réel en bac à sable |
| Trois modalités d'exécution, confinement (C) | **I** | **I** | **I** | **I** | faux fournisseur local ; native/hybrid jamais avec un vrai client |
| Reprise de session du fournisseur (C) | **I** | **I** | **I** | **I** | faux fournisseur local |
| Interface : choix du mode, des accès, du routage, de la modalité, budgets, agents, communications, wiki, consommation, pause/reprise/arrêt | **I** | **I** | **I** | **I** | panneau vérifié hors VS Code ; à constater dans VS Code |

## 10. Mise à jour du 17 décembre 2026 : mémoire du projet

| Exigence | So | De | Te | Hi | Statut |
|---|---|---|---|---|---|
| Mémoire propre au projet, partagée par les quatre modes, indépendante des modèles et modalités | **I** | **I** | **I** | **I** | test (modes agent et squad avec substitut) |
| Aucun dossier créé sans consentement ; refus et report mémorisés par projet | **I** | **I** | **I** | **I** | test |
| Stockage externe isolé par projet, hors extension | **I** | **I** | **I** | **I** | test |
| Schéma versionné, migration sauvegardée et transactionnelle, jamais d'écrasement par une version plus ancienne | **I** | **I** | **I** | **I** | test (étape 5→6 réelle, échecs simulés) |
| Sauvegarde, restauration, export et import Markdown avec provenance | **I** | **I** | **I** | **I** | test |
| Git : règle propre, avertissement, `.gitignore` du projet intact, pas de secret partagé | **I** | **I** | **I** | **I** | test |
| `.myrmind/` hors de portée des agents (managed, native, hybrid) | **I** | **I** | **I** | **I** | test avec client factice |
| Référence à un fichier ou une source : jugement de pertinence requis pour `supported` | **I** | **I** | **I** | **I** | test |
| Notification de consentement, panneau « Memory of this project » | **I** | **I** | **I** | **I** | non constaté dans VS Code |
| Anciens modes : même consentement, même emplacement que le nouveau socle ; refus sans suppression ni recréation ; copie vérifiée proposée | **I** | **I** | **I** | **I** | test (`test-memory-modes`) ; `.scratch/` et `.forum/` dans `<mémoire>/scratch/` et `<mémoire>/forum/` ; wiki par `wiki_read`/`wiki_write` |
| Inventaire des données internes : toutes sous le consentement unique, privées par défaut, migrations vérifiées sans suppression | **I** | **I** | **I** | **I** | test + `docs/inventaire-donnees-internes.md` |
| Identité : UUID persistant, copie de travail, indices (commit, remote), emplacement ; aucun partage silencieux entre clones | **I** | **I** | **I** | **I** | test |
| Rattachement (`relink`) confirmé et précédé d'une copie ; panneau | **I** | **I** | **I** | **I** | test ; panneau non constaté dans VS Code |
| Preuve déterministe (`file.observe`) : pertinence sans juge, jamais `validated` ; pertinence / validité / étendue distinctes | **I** | **I** | **I** | **I** | test |
