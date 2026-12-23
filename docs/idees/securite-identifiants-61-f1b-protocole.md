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

- **Faisable** : un mécanisme documenté force le passage, aucun chemin alternatif n'a été trouvé sur la plateforme testée, fail-closed observé, F0 rejoué sans route ouverte nouvelle.
- **Partiel** : forcé seulement pour une partie des outils ou une plateforme ; le périmètre est écrit.
- **Non faisable** : un chemin direct subsiste ; S2 reste un prototype et l'on passe à F2.
Aucune de ces conclusions n'est une garantie générale : elle vaut pour le client, la version et la plateforme testés.

## 6. Proposition de contrat de sécurité générique (conceptuelle, **non implémentée**)

Énoncé indépendant du fournisseur et du client, à discuter, que F1b–F4 chercheraient à satisfaire ou à réfuter :

1. **Séparation des rôles** : un composant qui détient ou renouvelle l'authentification (superviseur) et un composant qui exécute des outils pour le modèle (enclos) ; l'enclos ne détient rien de ce que détient le superviseur.
2. **Non-contournement** : l'enclos n'a pas de chemin d'exécution ni de lecture vers le matériel d'authentification, ni direct, ni indirect (processus, mémoire, descripteurs, journaux, caches, variables).
3. **Moindre portée** : l'enclos ne voit de l'espace de travail que ce que la modalité accorde (lecture, copie écrivable, écriture directe) et du réseau que ce que la politique autorise.
4. **Fail-closed** : si la séparation ne peut pas être établie ou tombe, aucun outil n'est lancé.
5. **Absence de secret dans les traces** : ni journal, ni événement, ni mission ne contient de matériel d'authentification.
6. **Honnêteté de l'énoncé** : chaque garantie annoncée à l'utilisateur est liée à un test et à une plateforme ; hors de ce périmètre, le texte dit « non vérifié ».
7. **Niveaux d'autorisation** : `full` ne suspend que ce que son texte déclare ; il ne suspend pas les points 2 et 5 tant que ce n'est pas décidé explicitement (voir l'investigation sur `full`).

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
