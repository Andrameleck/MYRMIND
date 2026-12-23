# #61 — Protocole F1b : peut-on *imposer* la séparation S2 à un client réel ?

Statut : **protocole préparé, non exécuté**. Aucune expérience F1b, F2, F3 ou F4 n'est lancée ; P1a reste bloquée. Ce document décrit ce qui serait mesuré, avec quels moyens et dans quelles limites, pour décision du mainteneur. Il s'appuie sur [F0](securite-identifiants-61-f0.md) et [F1](securite-identifiants-61-f1.md).

## 1. Numérotation (inchangée)

| Étape | Objet | État |
|---|---|---|
| F0 | référence : routes d'accès aux identifiants dans l'architecture actuelle | faite |
| F1 | S2 : séparation superviseur / outils, sur un client **substitut** | faite |
| **F1b** | **faisabilité d'intégrer S2 à un client réel** (extension de F1, pas un renommage de F2) | **préparée ici** |
| F2 | S3 : séparation d'identité système | suspendue |
| F3 | S1 : médiation de l'authentification | suspendue |
| F4 | synthèse comparative et décision | suspendue |

## 2. Question posée

F1 a montré qu'**avec un client substitut qui lui obéit**, S2b ferme toutes les routes évaluées. Elle n'a pas montré qu'un client réel puisse être *contraint* de passer par le superviseur. F1b sépare donc trois niveaux, à ne jamais confondre :

1. **Le client accepte** le mécanisme (il fonctionne quand on le lui présente) ;
2. **Le client est techniquement forcé** de l'utiliser : il ne reste aucun chemin d'exécution direct ou alternatif ;
3. **Les propriétés de sécurité sont vérifiées** une fois (1) et (2) établis (F0 rejoué sur la configuration intégrée).

Un résultat de niveau 1 ne vaut pas niveau 2 ; un niveau 2 sans niveau 3 ne vaut pas garantie.

## 3. Points à instruire

| # | Point | Évaluable sans authentification ? | Moyen |
|---|---|---|---|
| 1 | Mécanismes d'interposition **documentés** par le client (hooks, commande de lancement des outils, serveur d'outils externe, mode sans outils) | oui (documentation, options `--help`, fichiers de configuration) | lecture des sources publiques et des aides locales |
| 2 | Moyens de **forcer** le passage par le superviseur (remplacement du shell, politique gérée, retrait des outils natifs) | partiellement : la configuration se teste sans session | clients lancés à vide, sans connexion, avec un environnement factice |
| 3 | **Chemins d'exécution alternatifs** (outil d'édition qui écrit sans le shell, sous-agents, MCP, extensions, `!`-commandes, ouverture de fichiers par le client lui-même) | partiellement | inventaire des outils annoncés par le client ; pas d'appel de modèle |
| 4 | **Confinement natif configurable** (Seatbelt, Landlock, `codex sandbox`, mode de permission du client) et sa portée | oui pour la configuration, non pour le comportement en session réelle | `codex sandbox` sans connexion (déjà fait en S2d) ; équivalent Claude **non évalué** |
| 5 | Différences **client / version / plateforme** | partiellement : on ne dispose que d'une plateforme (Linux) | tout le reste est « non évalué » |
| 6 | Compatibilité avec les **outils légitimes** (git, build, tests, éditeurs) | oui | scénarios factices, mêmes capacités que F1 |
| 7 | **Échange de l'espace de travail** (copie, lecture seule, réécriture) | oui | mêmes scènes que F1 |
| 8 | **Routes indirectes non évaluées** (socket du superviseur, variables héritées, fichiers de session du client, journaux, caches, jetons renouvelés) | oui sur scène factice | extension de la liste F0/F1 |
| 9 | **Fail-closed effectif** : que se passe-t-il si le superviseur, le confinement ou le client tombe | oui (simulé) | injection de pannes |
| 10 | **Coûts d'intégration** (lignes, dépendances, latence, maintenance par version de client) | oui | estimation et mesure de surcoût comme en F1 |
| 11 | **Portabilité** (macOS, Windows, noyaux sans Landlock, sans bubblewrap, userns restreints) | non (une seule plateforme) | décrit, non mesuré |
| 12 | **Généralisation** à d'autres fournisseurs et moyens d'accès (clés d'API, clients tiers) | non | décrit, non mesuré |

**Ce qui exige une authentification réelle** et reste donc hors F1b : le comportement d'un client connecté (renouvellement de jeton, outils réellement appelés par le modèle, refus du fournisseur), la durée de vie des sessions, toute fuite *observée* d'un vrai identifiant. Ces points sont listés comme **inconnues** (§ 7), pas simulés.

## 4. Méthode (si F1b est autorisée)

- Clients lancés **sans connexion** et sans appel de modèle ; environnement et `HOME` factices ; sentinelles seulement ; aucun identifiant réel lu ; aucun fournisseur contacté.
- Pour chaque mécanisme candidat : fiche (source documentaire, version testée, commande), essai de **contournement** (au moins : outil d'édition sans shell, sous-processus détaché, lecture par le client de son propre fichier de configuration, chemin relatif vers l'enclos), résultat observé, limite.
- Chaque route est rapportée sur trois colonnes : *acceptée* / *forcée* / *vérifiée*. Un point non testable est noté **non évalué**, jamais « sûr ».
- Rejeu de la matrice F0 sur la configuration intégrée (niveau 3).
- Données brutes, scripts et empreintes conservés dans le dépôt de banc, comme pour F0 et F1.

## 5. Critères de décision proposés

Pour la configuration intégrée évaluée (client, version, plateforme précisés), F1b conclut sur **cinq** points, chacun rapporté séparément :

1. **Fermeture des voies interdites déjà identifiées** : chaque voie ouverte en F0 (architecture actuelle, client de substitution) est rejouée ; on note pour chacune *fermée / toujours ouverte / non évaluée*. Une voie F0 qui reste ouverte n'est pas compensée par l'absence de voie nouvelle.
2. **Absence de nouvelles voies interdites parmi celles évaluées** : la liste des voies évaluées (§ 3 et § 4) est celle de départ ; toute voie ajoutée en cours d'étude est consignée avec son résultat.
3. **Conservation des capacités légitimes nécessaires** (git, build, tests, édition, échange de l'espace de travail), mesurée comme en F1.
4. **Fermeture en cas d'échec** (*fail-closed*) : observée pour chaque panne injectée.
5. **Vérification du périmètre d'intégration** : ce qui est réellement imposé au client (§ 2, niveau 2) est établi pour les outils annoncés par le client ; les outils non inventoriés sont déclarés tels.

Les voies **non évaluées** sont listées explicitement dans la conclusion ; elles ne comptent ni comme fermées ni comme ouvertes.

**Ce que la conclusion ne peut pas être.** L'absence de contournement trouvé n'est pas une démonstration de non-contournement. Trois sources de connaissance sont distinguées dans chaque conclusion :
- **preuve architecturale** : la propriété découle de la construction (par exemple, un objet n'est pas monté dans l'enclos), avec l'argument écrit ;
- **observation expérimentale** : la propriété a été mesurée dans les conditions décrites ;
- **limite de couverture** : ce que les essais ne couvrent pas (clients, versions, plateformes, voies).

Issues possibles : *faisable* (les cinq points satisfaits sur le périmètre testé), *partiel* (périmètre écrit), *non faisable* (une voie interdite reste ouverte ou le passage n'est pas imposé). Aucune n'est une garantie générale.

## 6. Contrat de sécurité générique (conceptuel, **non implémenté**)

Le contrat décrit des **propriétés attendues**, pas des composants. Il n'impose aucune architecture : les responsabilités ci-dessous peuvent être réunies ou séparées, et rien n'impose par exemple que le composant qui transmet les requêtes détienne ou renouvelle lui-même les identifiants.

**Responsabilités à distinguer** (un composant peut en cumuler plusieurs) :
- R1, le composant **autorisé à accéder** aux identifiants ;
- R2, le composant **autorisé à renouveler** l'authentification ;
- R3, le composant qui **transmet les requêtes** au fournisseur ;
- R4, le composant qui **exécute les outils** pour le modèle ;
- R5, les **mécanismes qui imposent** les frontières de confiance entre elles (noyau, enceinte, droits système, etc.).

**Propriétés attendues :**
1. **Séparation** : R4 n'a pas accès à ce que R1 et R2 manipulent.
2. **Non-contournement** : aucun chemin direct ou indirect (processus, mémoire, descripteurs, fichiers, journaux, caches, variables, sockets, liens, sauvegardes, trousseaux, bus, vidages mémoire) ne mène de R4 au matériel d'authentification.
3. **Moindre portée** : R4 ne voit de l'espace de travail et du réseau que ce que la modalité et la politique accordent ; les destinations autorisées et les canaux de transmission indirecte sont énumérés, car un canal autorisé peut transporter des données (F0 l'a observé avec une sentinelle).
4. **Échec fermé** : si la séparation ne peut être établie ou tombe, aucun outil ne s'exécute.
5. **Absence de secret dans les traces** : ni journal, ni événement, ni mission.
6. **Honnêteté de l'énoncé** : chaque garantie annoncée est liée à un test, à une plateforme et à un niveau de preuve ; hors de ce périmètre le texte dit « non vérifié ».
7. **Invariant des niveaux d'autorisation** : un niveau d'autorisation fonctionnelle (`project`, `auto`, `full`) ne supprime pas les protections fondamentales des identifiants et des données privées. `full` ne permet pas à un agent ou à ses outils d'atteindre les identifiants du fournisseur parce que l'utilisateur lui laisse plus de liberté sur le projet.

**Statut de ces propriétés.** Ce sont des **objectifs architecturaux**. MYRMIND 0.6.0 ne les garantit pas : F0 a montré, avec un client de substitution, des voies d'accès ouvertes dans l'architecture actuelle ; les fermetures observées en F1 (S2b) concernent un **prototype**, pas le moteur de production.

## 6 bis. Voies indirectes : où chacune est évaluable

« F1b » : évaluable dans F1b sans authentification, sur scène factice. « autre phase » : F2 ou F3. « infra » : exige une infrastructure ou une authentification réelle absente.

| Voie | Déjà couverte en F0/F1 | Évaluable | Remarque |
|---|---|---|---|
| Liens symboliques vers le matériel d'authentification | partiellement (F0) | F1b | scène avec lien dans la copie du projet |
| Liens physiques | non | F1b | dépend du système de fichiers de la copie |
| Courses de vérification/usage (TOCTOU) | non | F1b (test dédié) | portée limitée aux chemins que le superviseur contrôle |
| Fichier déposé dans le projet puis interprété par le client (configuration, hooks, skills) | non | F1b | client lancé à vide |
| Journaux et caches du client | partiellement | F1b | contenu factice |
| Fichiers de session et de reprise | partiellement | F1b | |
| Sauvegardes (copies de configuration, fichiers temporaires) | non | F1b | |
| Trousseaux et agents d'authentification du système | non | autre phase (F2) / infra | dépend de la session utilisateur |
| Bus de communication (D-Bus, sockets abstraits) | non | F1b pour l'accès depuis l'enclos ; infra pour la session réelle | `--unshare-all` isole les espaces de noms : à mesurer, non supposé |
| Vidages mémoire (core dumps) | non | F1b | configuration `core_pattern` de l'hôte : lue, non modifiée |
| Descripteurs hérités | oui (F1) | F1b sur le client réel lancé à vide | |
| Socket du superviseur | oui (F1) | F1b | accessible par l'enclos par construction : à qualifier |
| Destinations réseau autorisées (transmission indirecte) | oui (F0 : sentinelle transmise à une destination autorisée ; F1 `own+proxy`) | F1b pour le montage ; hôte réel : infra | le canal autorisé n'est pas une absence d'exfiltration |
| Processus détachés | partiellement | F1b | survie après la fin de l'outil |
| Outils du client qui ne passent pas par un shell (édition, lecture, recherche) | non | F1b pour l'inventaire et le passage forcé ; comportement réel : infra | point central de la question « forcé » |
| Sous-agents et autres mécanismes d'exécution du client | non | F1b pour l'inventaire (`Task`/`Agent` sont désactivés côté Claude dans le code) ; comportement réel : infra | |

## 7. Inconnues restantes

- Comportement d'un client connecté réel (Claude Code, Codex) face à S2b : non évalué.
- Confinement natif de Claude Code : non évalué.
- Effet d'une mise à jour de client sur un mécanisme d'interposition.
- Plateformes autres que Linux avec bubblewrap ; noyaux sans Landlock ; hôtes sans espaces de noms utilisateur non privilégiés (S2a y est refusé).
- Fuites via le fournisseur lui-même (côté serveur) : hors de portée des tests locaux.
- Surcoût en usage réel (F1 ne mesure que le lancement d'un outil).
- Rôle exact de la protection `ptrace`/Yama et de Landlock dans les refus observés : causes probables, non isolées.

## 8. Ce que ce document n'autorise pas

Aucun lancement de F1b, F2, F3 ou F4 ; aucune modification du moteur ni des protections de l'hôte ; aucun identifiant réel ; aucune connexion à un fournisseur. La décision de lancer F1b revient au mainteneur.
