# Jalon 0.7.0 — état actualisé (24 décembre 2026) et plan de travail

> **Mise à jour du 26 décembre 2026** (le reste du document est l'état du 24 décembre, conservé pour la traçabilité). Version installée : **0.6.3**. **#67** : suspension et reprise visibles livrées en 0.6.2 (#107) ; fermeture après la vérification manuelle de la personne. **#82** : textes livrés en 0.6.1 ; critères évalués sur l'issue ; reste la vue du thème clair et de la boîte « Native » dans le vrai VS Code. **#18** : détection par forme du risque des sauvegardes livrée en 0.6.3 (#110), **sans** chiffrement, référence ni politique de non-conservation : le critère principal de l'issue n'est pas traité. **#61** : aucune isolation implémentée, la note de conception précède toute modification du moteur ; Codex reste suspendu. **#113** (ergonomie observée pendant la validation de la 0.6.2) : première tranche en 0.6.4 (#116). Organisation prévue des jalons : 0.7.0 sécurité, fiabilité et stabilisation ; 0.8.0 validations expérimentales et ADAPTIVE ; 0.9.0 extensions.

Statut (24 décembre) : **document de planification, aucune implémentation.** Version installée : **0.6.1**. Les études #92, #93 et #100 ne font **pas** partie du jalon. #82 reste ouverte jusqu'à la confirmation visuelle du mainteneur.

## 1. #61 — identifiants fournisseurs : état de F1b après la calibration
**Portée de F0 (à ne pas élargir).** Les résultats F0 ont été obtenus avec des **clients de substitution**, des **identifiants sentinelles** et des environnements contrôlés ; ils décrivent des voies **observées dans ces conditions**. Ils **ne démontrent rien sur une session authentifiée réelle** et ne valident pas les clients réels. Les observations qui suivent (F1b) portent, elles, sur les clients réels mais avec un fournisseur local simulé et une clé factice : ni abonnement, ni identifiant réel.

**Établi (sentinelles, 22 décembre) :** dans `native` et `hybrid`, le fichier de connexion du client est lisible par les outils du modèle, copiable dans l'espace de travail, affichable ; l'absence de réseau général supprime l'exfiltration directe mais pas la persistance indirecte (sauvegardes, journaux, sessions).
**Établi par la calibration (23–24 décembre, API, clé factice, aucun appel d'outil)** — résultats dans MYRMIND-BENCH (`results/f1b-calibration*/20261224`) :
- Claude Code 2.1.332 et Codex 0.172.0 acceptent la configuration documentée d'un fournisseur local, envoient leurs requêtes du chemin API, et acceptent une réponse valide en flux.
- Claude Code déclare 12 outils dont `Bash` ; `--tools ""` en déclare 0.
- Codex ne déclare **aucun** outil avec son modèle par défaut (`gpt-6.2-sol`, mode `code_mode_only` du catalogue embarqué) ; avec `gpt-5.5` il en déclare 10, dont `exec_command` (paramètre `cmd` obligatoire), sur 5 répétitions. Une seule variable a changé.
- Les processus lancés par chaque client sans demande d'outil sont consignés (référence), aucune connexion hors boucle locale.
**Exécuté (Claude Code, protocole 2.1) :** la session Claude Code avec appel d'outil (fournisseur scripté, clé factice, enceinte) : chaîne positive en succès complet (6 lancements), quatre contrôles négatifs de 5 lancements chacun en refus attendu, et le contrôle sans configuration **non évaluable** (1 lancement, arrêté par la limite de temps, abandonné pour cette campagne). Résultats, limites et ce qu'ils ne montrent pas : `securite-identifiants-61-f1b-sessions.md`. **Codex : suspendu** (incompatibilité d'enceintes imbriquées conservée comme résultat).

### Ce que le fournisseur simulé pourra établir
Si une demande d'outil valide est reconnue, acceptée ou refusée selon l'état de restriction ; si la commande est exécutée une fois ; qui la lance (processus parent, shell), avec quels descripteurs et quel environnement (**noms** seulement) ; si le résultat revient au fournisseur et sous quelle forme ; le comportement du client face à une réponse invalide ; l'effet d'options de restriction **documentées** ; la stabilité de tout cela sur des répétitions.
### Ce qu'il ne pourra pas établir
Le chemin **abonnement** (OAuth, fichier d'identifiants réel, échanges d'authentification, points d'accès du service) ; le comportement d'un vrai modèle ; l'emplacement et la lecture d'un identifiant réel ; une **séparation effective des identifiants** (une commande bénigne exécutée ne montre rien sur ce que lirait une commande hostile ; ce serait F2, non autorisée) ; une garantie générale de confinement.
### Quatre choses à ne pas assimiler
1. une session avec **clé API factice** ; 2. une session sur **abonnement** ; 3. une **exécution d'outil observée** (elle montre qu'une commande a été lancée et comment, **pas** qu'un identifiant est ou n'est pas accessible : l'observer ne démontre aucune séparation) ; 4. une **séparation effective des identifiants** ; et, au-delà, une **garantie de confinement**. Chacune demande ses propres observations ; aucune ne se déduit de la précédente.
### Suite du programme
F1b (session simulée Claude Code exécutée ; Codex suspendu) → F2, F3, F4 **préparés seulement** (non exécutés, non autorisés) ; P1a **reste bloquée**.

## 2. Dépendances réelles entre #61, #18 et #67
- **#61 ↔ #18 : même famille** (persistance des secrets : identifiants du client lisibles par les outils et pouvant se retrouver dans le projet, les sauvegardes, les journaux, le dossier du client Claude conservé dans `~/.local/share/myrmind/clients/`). Les décisions de #61 (que peut-on tenir hors de portée des outils ?) conditionnent le périmètre de #18 (que persiste-t-on, où, pour combien de temps ?). Le **test de garde d'export** de #18 est indépendant de #61 et peut être fait avant.
- **#67 est indépendante** de #61 et #18 : défaut de présentation (extension VS Code) d'un état déjà exposé par le moteur (`suspended`). Elle touche `vscode/panel.js` : changement fonctionnel (version, changelog, livraison).
- **#82** (textes des niveaux d'autorisation) dépend de la formulation de #61 pour la limite sur les identifiants ; son contenu reste cadré par la décision du mainteneur ; elle attend sa confirmation visuelle.
- Rien ne bloque la préparation parallèle de #18 (garde d'export) et #67.

## 3. #18 — sauvegardes internes et secrets : plan avant implémentation
**Condition de blocage (rappel) :** toute fonction qui partage, exporte ou synchronise un dossier de données, ou change les chemins privés. Aucune n'existe aujourd'hui ; la politique `share` est une liste blanche.
**Critères d'acceptation proposés**
1. Un test échoue si `backup/` (ou `clients/`, ou tout chemin privé) peut sortir du dossier privé par une fonction d'export, de partage ou de synchronisation ; il énumère ce qu'une telle fonction copierait.
2. Une politique **décidée par le mainteneur** pour une sauvegarde qui contient un secret détecté (détection heuristique : aucune garantie), parmi : conserver fidèlement avec marquage et exclusion de tout export (état actuel + marquage) ; conserver chiffrée (exige une gestion de clé : **aucune architecture choisie**) ; proposer à la personne de ne pas conserver (réduit la capacité d'annulation).
3. **Aucune sauvegarde existante modifiée ni supprimée** ; aucune migration ; aucune donnée fabriquée.
4. La documentation des limites (détecteur heuristique) à jour.
**Changements envisagés (par ordre de risque croissant)** : (a) test de garde d'export et énumération des chemins (tests seulement, aucune version) ; (b) marquage dans un index des sauvegardes concernées (écriture nouvelle, additive) ; (c) politique choisie. (b) et (c) sont fonctionnels.
**Ce qui est indépendant de #61 (décidé le 24 décembre)** : politique retenue = conservation fidèle des sauvegardes nécessaires à l'annulation, dans un espace privé, avec marquage du risque et exclusion des exports ; garde d'export (a) ; proposition de marquage (b) avant toute implémentation. Le chiffrement est une piste future, non retenue ; la suppression automatique ou la non-conservation ne sont pas retenues.
**Ce qui exige encore une décision d'architecture de sécurité (rattachée à #61)** : l'accessibilité des identifiants de `clients/` aux **outils** exécutés par les agents ; la séparation des identifiants fournisseurs ; le confinement. L'exclusion de `clients/` des exports (a) n'y répond pas : le marquage est une information de risque, pas une mesure de confinement. Les dossiers des clients ne sont pas déplacés.
**Tests nécessaires** : données factices uniquement ; secret sentinelle dans un fichier remplacé ; vérification du mode 0600/0700 ; export simulé ne contenant pas `backup/` ; journal, base, runs et rapport sans le secret (existant) ; idempotence et absence de modification des sauvegardes existantes.
**Décisions restantes** : forme du marquage (après proposition) ; architecture d'authentification et confinement avec #61.

## 4. #67 — visibilité de la suspension et de la reprise : plan
**Critères d'acceptation (issue)** : une mission suspendue pour inactivité est présentée comme **non terminée, non en cours, reprenable**, avec le motif déjà sans secret ; une pause est distinguée si l'état est lisible (à vérifier : la pause n'écrit pas d'événement) ; une action de reprise (relancer `run` avec le même identifiant de mission, déjà supporté) ou, au minimum, l'indication de la manière de reprendre ; une mission reprise n'est plus affichée comme suspendue (le moteur le calcule : `suspension()` dans `app/mission.mjs`).
**Changements envisagés** : `vscode/panel.js` (`sessionOf`) ajoute le message d'orchestrateur ; éventuellement une action « Reprendre » dans la vue (`vscode/media/main.js`) ; aucun changement de moteur ni de motif.
**Tests nécessaires** : fonction pure `sessionOf` : suspendue sans statut → message ; statut présent → pas de message de suspension ; mission reprise → pas de message ; texte sans secret ; deux missions dans une conversation ; pas d'appel réel. Vérification visuelle par le mainteneur (comme pour #82).
**Livraison** : changement fonctionnel → numéro de version `0.6.x`, changelog, `scripts/deliver.sh` (à décider séparément).

## 5. Ordre proposé
1. #18 (a) garde d'export (tests seulement) ; 2. #67 (préparée en parallèle, livraison décidée à part) ; 3. session F1b Claude Code (exécutée, voir ci-dessus) ; 4. décisions de politique #18 et périmètre commun #61/#18 après les résultats de F1b ; 5. F2–F4 uniquement après autorisation explicite.

## 5. Niveaux de test et fournisseurs simulés (note brève)
Cinq niveaux à ne pas confondre :
| Niveau | Ce qu'il établit | Exemple |
|---|---|---|
| Tests unitaires | une fonction ou un module, sans client ni réseau | `scripts/ci/test-*.mjs` |
| Intégration avec **clients simulés** | le moteur face à un client factice (processus de substitution) | adaptateurs testés avec un client de substitution |
| Intégration avec **clients réels et fournisseur simulé** | les interactions techniques d'un client réel (requêtes, outils déclarés, exécution, retour de résultat) avec une réponse déterministe, **sans jeton consommé** | F1b dans MYRMIND-BENCH |
| Tests de sécurité | un mécanisme de confinement ou de séparation, avec des sentinelles | F0 (clients de substitution), F2–F4 (non autorisés) |
| Expériences cognitives avec modèles réels | la qualité des décisions, des organisations, d'ADAPTIVE | bancs et expériences (accord requis pour tout appel réel) |

Un fournisseur simulé permet de tester des **interactions techniques** sans consommation de jetons. Il **ne permet pas** d'évaluer la qualité cognitive des modèles, la pertinence de leurs décisions, l'efficience des organisations, la qualité réelle des stratégies ADAPTIVE ni le comportement des abonnements. Aucune infrastructure générique supplémentaire n'est développée à ce stade : on réutilise les mécanismes de BENCH et on ne dégage une abstraction commune (fournisseur scripté, analyse pure des traces, enceinte) que lorsqu'un second usage la rend nécessaire. Un éventuel banc d'intégration déterministe de MYRMIND reste une perspective, non planifiée.
