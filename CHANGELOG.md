# Changelog

Convention de version : `AGENTS.md`. Les versions intermédiaires n'ont ni tag ni release.

## 0.6.19

- Une commande peut maintenant produire des fichiers du projet (construction, conversion). Elle tourne sur une copie isolée ; seuls les fichiers annoncés sont rapportés, après accord selon le menu Autorisations (#149).
- Quand une mission n'aboutit pas, le chat dit ce qui a été fait, ce qui manque et propose quoi faire (#149).

## 0.6.18
- **Lectures et contrôles** (#149) : un agent sait quand sa lecture est la dernière ; s’il n’a rien livré, la tâche est dite bloquée avec ce qu’il cherchait encore, au lieu de « même résultat rendu ». Un fichier absent, un fichier retiré pour secret et un dossier non lu sont distingués. Les fichiers qu’un contrôle écrit dans sa copie, jetée ensuite, sont nommés à l’agent et à vous.

## 0.6.17
- **Claude par abonnement à nouveau proposé** (#61), par le **Claude Code officiel non modifié** : vous vous connectez dans Claude Code (bouton *Sign in*), et lui seul lit, conserve et renouvelle sa connexion. MYRMIND ne la lit plus, ne la copie plus.
- Conditions d'Anthropic et écarts restants : `docs/configuration.md`. Écart restant : `apiKeyHelper`, Bedrock, Vertex, Foundry et les variables de jetons ne fonctionnent pas dans le bac à sable.
- Managed seul. Toute méthode de connexion est acceptée ; un usage facturé à l'usage, ou dont la facturation est inconnue, exige *Allow billed use*. Le mode est affiché avec les quotas. Quota d'abonnement (Claude ou Codex) épuisé : aucun accès payant ne prend le relais.
- Sessions existantes conservées à leur place. Les anciennes copies de connexion ne sont ni montées ni supprimées ; un prêt interrompu d'une version antérieure est toujours repris au démarrage.
- Aucun appel réel de modèle n'avait vérifié ce client à la construction.
- **Discussion sans agents** : quel que soit le mode, le modèle de l'orchestrateur décide d'abord. Une discussion reçoit sa réponse seule, sans mission, agent, tâche ni relecture ; un travail suit le mode choisi. Cela coûte un appel de plus pour un travail. Une question sur ce qui vient d'être fait reçoit sa réponse d'après le compte rendu, dite non revérifiée.
- **Relecture** : le relecteur reçoit la réponse écrite de l'auteur. Une livraison sans fichier, comme une réponse de conversation, était jugée sur rien et refusée.
- **Panneau** : votre message s’affiche dès l’envoi, et ce que vous tapez avant que la mission puisse le recevoir est envoyé ensuite, jamais perdu.

## 0.6.16
- **Une seule voie d'exécution** (#149) : le modèle demande, MYRMIND agit. Le choix Managed / Hybrid / Native disparaît de l'interface ; les anciennes valeurs sont lues, conservées et ne donnent plus d'outils à un client.
- **Autorisations** dans le chat : *Plan*, *Ask for confirmation*, *Autonomous in the project*, appliquées par le moteur au moment d'écrire ou de lancer une commande. Une mission garde comme plafond son profil de départ.
- **Changement de vos habitudes** : seuls les niveaux que vous aviez élargis (`auto`, `full`) restent autonomes. Les autres demandent désormais confirmation.
- Changement de modèle dans une conversation : le message suivant reçoit le compte rendu, les décisions et leçons enregistrées, les fichiers modifiés et les vérifications.
- Perte connue : ni recherche dans le projet ni shell pendant un appel. Aucun changement de schéma ; deux champs facultatifs ajoutés (`profile`).

## 0.6.15
- **Claude par abonnement n'est plus proposé** (#61) : ni appel, ni connexion, ni quotas, y compris pour un fournisseur déjà configuré, un accès déclaré à la main ou une mission commencée avec lui. Claude reste disponible par **clé d'API Anthropic**, facturée séparément de l'abonnement, sans les outils du client.
- **Codex par abonnement : Managed seul**, à titre provisoire (#61). Hybrid et Native reviendront quand son identifiant sera hors de portée de ses outils. Le niveau de permission choisi est conservé ; une mission existante continue en Managed.
- Une mission qui demande un outil indisponible en Managed, ou dont aucun accès ne reste utilisable, le dit dans la conversation.
- Rien n'est supprimé : configuration, dossier de connexion, sessions, historique et anciennes copies restent en place ; la copie laissée par un appel interrompu est toujours reprise.
- Une mission commencée avec l'abonnement ne le choisit plus ; si elle ne peut pas continuer, en lancer une nouvelle.
- Publication : flux automatique préparé et **désactivé** (#143). Aucun changement de schéma ; aucune migration.

## 0.6.14
- Windows : une livraison `Managed` qui remplace un fichier existant ou crée un fichier dans un nouveau sous-dossier échouait (chemin Windows traité comme un chemin POSIX), avant toute modification du projet. La copie de l'original est de nouveau faite avant le remplacement. Défaut trouvé par la recette dans un vrai VS Code (#143).
- Publication : les contrôles exigent désormais une recette du VSIX dans VS Code sur Linux, Windows et macOS. Publication toujours manuelle ; aucune publication automatique.
- Aucun changement de schéma ni de formalisme ; aucune migration.

## 0.6.13
- Vue étroite (#82) : le menu des permissions, qui dépassait en haut de la vue et rendait « Managed access » et la limite connue inaccessibles, se limite à la place disponible et défile ; la barre du haut passe à la ligne au lieu de provoquer un défilement horizontal. Défauts trouvés à la recette manuelle.

## 0.6.12
- Reprise et ouverture (#113) : **quatre états ont chacun leur texte** (ouverture, préparation d'une reprise, moteur lancé sans agent, exécution) ; la mission en cours de reprise n'est plus annoncée « Suspended » ; envoi désactivé pendant l'ouverture et la préparation ; bouton conservé, désactivé, à sa place. Les boutons de l'historique s'appellent **Open** (ils ouvrent, ils ne reprennent rien).
- Latence (#113), mesurée au harnais : clic de reprise → première requête **3,1–3,2 s → 1,8 s** ; ouverture d'une conversation raccourcie de 0,3 à 0,4 s. En HIVE, une attente jusqu'à l'évaluation suivante (30 s) reste possible (politique inchangée).
- Textes (#125) : le README embarqué (page de l'extension) distingue ce qui est disponible, expérimental et absent ; les descriptions des réglages `budget` (pas un plafond absolu), `routing` et `delegation` (estimations non calibrées) sont corrigées, ainsi que « Minimal code » (effet annoncé comme non mesuré). Aucune publication Marketplace.
- Aucun changement de schéma ni de formalisme ; aucune migration.

## 0.6.11
- Sauvegardes (#130, critère (c) de #18) : commande **« MYRMIND: Delete a backup marked at risk… »**. Seulement pour une activation marquée `potential-secret-indicator`, après confirmation ; retire ses copies et son index, **et avec eux la possibilité d'annuler les modifications de cette activation**. Refusée pendant une mission, terminable après un échec, journalisée sans contenu ni nom de fichier. Le marquage reste heuristique.
- Identifiant Claude (#131) : les copies prêtées restées après un appel interrompu sont **reprises au démarrage**, sans toucher à celle d'un appel en cours, même d'une autre fenêtre ; l'état du prêt est tenu hors de l'enceinte du client, avant la copie. Commande **« MYRMIND: Set aside an old Claude login copy… »** pour les copies des versions antérieures (enregistrée ailleurs, vérifiée, puis retirée ; rien n'est supprimé). Un renouvellement qui ne peut pas être récupéré est signalé. Le prêt limite la persistance ; il n'isole pas l'identifiant pendant l'appel (#61).
- Corrections trouvées dans le prêt de 0.6.9 : un second appel simultané du même accès retirait la copie de l'appel en cours ; un lien posé par le client dans son dossier pouvait être suivi à la reprise du jeton (les contrôles sont faits quand l'enceinte de l'appel est détruite ; ils ne défendent pas contre un programme écrivant au même moment).
- Interface (#113) : risque résiduel en pourcentage à deux décimales ; exigence de plateforme et limite connue écrites une seule fois dans le menu des permissions (consentement inchangé) ; l'historique se ferme à l'ouverture d'une conversation, et celle encore affichée n'accepte aucun clic de reprise entre-temps.
- Aucun changement de schéma ni de formalisme ; aucune migration.

## 0.6.10
- Identifiants (#132, critère (g) de #61) : sous « Kind of access », le **risque connu sur l'identifiant du client** (texte unique de `vscode/permission-levels.json`, déjà montré dans le consentement) s'affiche dès qu'un client peut utiliser ses outils : Hybrid ou Native choisi, ou Automatic sous un niveau qui les autorise. Il ne s'affiche pas en Managed ni au niveau le plus étroit. Aucune affirmation d'isolation.
- Le refus quand la protection annoncée manque existait déjà (Linux avec bubblewrap exigé, version de Codex vérifiée, test `test-permission-texts.mjs`) ; rien n'y est changé.
- Aucun changement du moteur, du schéma ni des formalismes.

## 0.6.9
- Identifiants (#131, critères (e) et (f) de #61) : **le client Claude ne laisse plus de copie de l'identifiant dans ses sessions conservées** (`clients/<projet>/<agent>/config`). L'identifiant est prêté pour la durée d'un appel (`adapters/login-loan.mjs`) et la copie est retirée à la fin, y compris sur échec ; seules les sessions restent. Un jeton renouvelé par le client est reporté dans le dossier de connexion de MYRMIND, sauf s'il a été modifié entre-temps, s'il est vide ou invalide, ou s'il s'agit de la connexion de tous les jours. Une copie laissée par un appel interrompu est reprise au prochain appel.
- **Les copies déjà présentes ne sont ni touchées ni supprimées** : elles sont utilisées comme avant. Deux opérations du moteur, sur demande seulement : `logins.legacy` (liste par nom, taille et date, sans lire le contenu) et `logins.setAside` (déplace une copie vers `~/.local/share/myrmind/set-aside/`, sans la supprimer). Pas encore d'interface dans le panneau.
- Limite : seule la copie du fichier d'identifiant connu (`.credentials.json`) est retirée ; d'autres emplacements éventuels du client réel ne sont pas inventoriés. Codex n'est pas concerné (l'identifiant n'est jamais copié). Rien de ceci n'isole l'identifiant des commandes du modèle pendant l'appel (#133).
- Aucun changement de schéma ni de formalisme.

## 0.6.8
- Mesures (#16) : `observed()` donne aussi le taux de succès des observations **admissibles** (`admissibleVerdicts`, `admissibleSuccessRate`, nul quand aucune ne compte) et la version de la règle qui a décidé (`rule`), rejoués depuis le seul journal avec la règle de `core/observations.mjs`. Un test vérifie que chaque observation reçoit le même verdict que la projection (`observations.counted`), sur un journal vivant et sur un ancien journal. Le taux brut reste descriptif ; l'apprentissage lit toujours `observations.counted = 1` (garde `test-learning-readers.mjs`). Aucun changement de schéma, de formalisme ni de routage.

## 0.6.7
- Réactivité du panneau (#113, deuxième tranche ; #113 n'est pas close). Mesuré au harnais (vrai moteur, fournisseur factice, voir `docs/idees/mesure-latence-panneau.md`) : **activer une option : 2,9 s → 0,57 s** avant que l'option soit affichée (la confirmation du moteur suit à ~1,4 s), **supprimer une conversation : 4,9 s → 0,16 s** avant que la carte disparaisse. Processus moteur par action : 10–11 → 3 (option), 17 → 6 (suppression).
- Comment : l'option est affichée tout de suite avec ce qui va être enregistré, puis remplacée par la réponse du moteur (une erreur d'enregistrement remet l'état réel) ; **jamais pour le niveau de permission** : un niveau affiché est un niveau en vigueur, il n'apparaît qu'une fois enregistré. Après un réglage, seule la partie de l'état décidée par la configuration est reconstruite (pas l'historique ni les missions). Ce qui change rarement (présélections, compétences, emplacement et état du stockage) n'est plus redemandé au moteur à chaque action. La suppression n'attend plus un instantané complet pour retrouver la carte ; la carte quitte la page dès la confirmation.
- Un réglage n'efface plus les catalogues de modèles de la page (ce qui relançait une interrogation du fournisseur à chaque option).
- Aucun changement de schéma, de formalisme ni du moteur.

## 0.6.6
- Onglet Statistiques (#120) : les quatre parts d'un usage (entrée fraîche, lecture du cache, **écriture du cache**, sortie) sont désormais traitées comme disjointes, comme le moteur les fournit. Avant, le panneau soustrayait le cache de l'entrée fraîche : « fresh input » négatif, « from cache » jusqu'à plusieurs milliers de %, et l'écriture du cache (17 000 à 25 000 jetons par appel du client Claude) n'était pas comptée. Le coût pondéré affiché est maintenant celui que compte le budget (entrée 1, lecture 0,1, écriture 1, sortie 5) ; « raw tokens » compte les quatre parts ; la part du cache ne dépasse jamais 100 %.
- « Team activity » : un seul panneau pour les missions Team de la conversation, qui compte les messages enregistrés par le moteur (le filtre cherchait un nom de fil que le moteur n'emploie jamais, d'où des compteurs à 0 et un panneau par mission). Compteurs ajoutés : demandes, informations ; retirés : corrections et éloges, que le moteur ne produit plus.
- Le moteur transmet en plus `written` (écriture du cache) par agent et par ligne du journal. Aucun changement de schéma ni de formalisme.

## 0.6.5
- Réglages (#118) : un fournisseur Codex ou Claude créé dans les réglages reçoit désormais par défaut la **connexion propre à MYRMIND** (`~/.local/share/myrmind/codex-home`, `~/.local/share/myrmind/claude-config`) au lieu de la connexion de tous les jours (`~/.codex`, `~/.claude`), que le moteur écarte volontairement. Avant, tous les modèles du fournisseur étaient écartés et la mission échouait avec « no access to a model is declared ».
- Quand aucun accès n'est disponible parce que des modèles ont été écartés, l'erreur du moteur nomme chaque modèle écarté et la raison.
- Aucune configuration existante n'est modifiée par la mise à jour ; aucun changement de schéma ; formalismes inchangés.

## 0.6.4
- Interactions de reprise plus sûres et plus rapides (#113, première tranche ; #113 n'est pas close) : le bouton « Resume this mission » change de libellé (« Resuming… ») **au clic même**, avant toute réponse de l'hôte ; il est **désactivé et ignore les clics pendant 0,6 s** après l'affichage d'une conversation, pour qu'un clic visant ce qui se trouvait sous le pointeur un instant plus tôt (liste de l'historique, carte qui se déplace) ne puisse pas démarrer une mission (aucune boîte de confirmation).
- Latence : l'ouverture d'une conversation depuis l'historique ne fait plus deux instantanés complets, et les appels au moteur indépendants d'un instantané sont lancés ensemble. Mesuré au harnais (vrai moteur, données jetables, 3 séries) : 3,7–3,9 s → 2,2–2,8 s ; 6,95 s → 2,2 s pour la première ouverture de B. Valeurs dépendantes de la machine et des données ; **non mesurées dans le vrai VS Code**.
- Changement de comportement : si la personne change de conversation **aussitôt après** avoir cliqué sur « Resume this mission », la demande est maintenant **refusée** (« the conversation on screen changed », message d'information, rien n'est démarré) ; auparavant, selon la lenteur de l'ouverture, elle pouvait aboutir ou non. Rien n'est jamais redirigé vers une autre mission.
- Aucun changement de schéma ni migration ; formalismes inchangés.

## 0.6.3
- Marquage du risque des sauvegardes de fichiers (#18, première partie) : après chaque copie fidèle faite avant le remplacement d'un fichier, MYRMIND compte, par catégorie, les **indicateurs de forme d'un identifiant** (bloc de clé privée, clé de forme `sk-`, jeton de forme JWT, jeton GitHub, clé AWS, affectation à un nom évoquant un secret) et l'écrit dans un index agrégé par activation, `backup-risk/<mission>/<activation>.json`. L'index ne contient que des nombres : jamais une valeur, un extrait, un préfixe, une empreinte, un nom ni un chemin. **Aucun état ne signifie « sans secret »** : ne rien trouver n'est pas une preuve. Les copies ne sont jamais modifiées ; un échec du marquage laisse les copies intactes et est consigné ; un fichier trop grand, binaire ou illisible est compté comme non analysé. Aucune interface ne l'affiche encore, et rien ne chiffre, ne référence ni ne retire les sauvegardes : **#18 n'est pas résolue par cette version**.
- Aucun changement de schéma ni migration ; un dossier `backup-risk/` est ajouté à côté de `backup/` (privé, ajouté aux chemins privés ; une version antérieure l'ignore). Les sauvegardes et index existants ne sont ni lus ni modifiés.

## 0.6.2
- Suspension et reprise visibles (#67) : une mission laissée ouverte par le moteur pour inactivité (suspension déjà consignée au journal et lue par `describe`) est maintenant présentée dans la conversation comme **suspendue — ni terminée, ni en cours, reprenable**, avec son motif, et, pour la dernière mission de la conversation, un bouton « Resume this mission » qui envoie une **action structurée** (identifiants de conversation et de mission, jamais le texte affiché). La reprise relance le **même identifiant de mission** (déjà supporté par le moteur) ; une demande périmée (autre conversation, mission devenue terminale, déjà reprise, remplacée par une plus récente) ou simultanée est refusée, jamais redirigée vers une autre mission, et la reprise ne garantit pas qu'une opération externe ne soit pas répétée ni la restauration d'une session distante ; elle n'est jamais proposée pendant une exécution, ni pour une mission close, ni pour une mission antérieure à une autre. Le message disparaît quand la mission a repris. Les états de fin (`SUCCESS`, `FAILED`, `CANCELLED`) sont nommés « Completed », « Failed », « Cancelled ». Une **pause n'est pas enregistrée** par le moteur : aucun état de pause n'est affiché. Aucun changement du moteur, de schéma ni de migration. Nouveau module `vscode/suspension.js`.

## 0.6.1
- Textes des niveaux d'autorisation (#82) : noms affichés « Managed access », « Hybrid access allowed », « Native access allowed » pour `project`, `auto`, `full` (identifiants et valeurs enregistrées inchangés, aucune migration, comportement du moteur inchangé). Les descriptions et le consentement disent ce que fait l'architecture actuelle (clients dans l'enceinte MYRMIND, copie privée en lecture seule ou écrivable, approbations du client désactivées, pas d'accès direct au réseau externe mais canal autorisé vers le fournisseur) et signalent la limite #61 dès `auto`. Source unique : `vscode/permission-levels.json`, vérifiée par test contre `MODALITIES`. Aucun changement de schéma ni migration.

## 0.6.0
Jalon « premières optimisations mesurables du contexte » : les trois mécanismes ADAPTIVE du contexte (`context`, `selection`, `differential`) sont implémentés, instrumentés et **désactivés par défaut** ; **aucune économie de jetons n'est démontrée** (sonde 1A négative pour l'ordre des blocs sur le chemin d'accès testé, les deux autres non évalués) et aucun n'est recommandé en mode `on` par défaut. HIVE : la vivacité est corrigée dans son périmètre expérimental (modèle de substitution), voir 0.5.6 et 0.5.7.
- Le motif d'une suspension pour inactivité est reformulé : c'est la probabilité conditionnelle, sous le modèle de tirage, d'observer cette succession d'époques sans activation ; ce n'est ni la probabilité qu'un agent agisse ensuite ni celle de réussir. Calcul inchangé.
- Aucun changement de schéma ni migration. Bilan : `docs/idees/bilan-0.6.0.md`. La publication publique n'est pas autorisée par cette version (#61).

## 0.5.7
- HIVE, revue de la patience (#37) : une pause ou un arrêt interrompt maintenant une attente sans appel en cours (avant : la mission attendait jusqu'à 20 minutes puis se clôturait, une pause pouvait la clore en `FAILED`) ; un signal déjà déclenché n'appelle aucun modèle. Le blocage structurel exige trois époques consécutives sans action possible, sans être raccourci par la chance déjà dépensée. La suspension pour inactivité est consignée dans le journal (événement `plan.noted`, `kind: suspended`, déjà connu des versions précédentes : aucun schéma ni migration) et lisible à la réouverture (`suspended`) ; la cause `structural` remonte dans le résultat de l'application.

## 0.5.6
- HIVE : la patience du runtime se mesure en occasions d'agir (époques de 30 s) et non en tours de boucle. La politique donne la probabilité qu'un agent agisse à l'époque (réceptivité, utilités, repos comme candidat) ; le runtime attend l'époque suivante, interruptible, jusqu'à un risque résiduel de 1 % par période d'inactivité ou 20 minutes. Une mission sans action possible est close avec la cause `structural` ; une inactivité qui épuise la patience suspend la mission (`SUSPENDED`, cause `inactivity`), reprenable sans perte. Seuils, stimuli, dépôt, évaporation, diffusion, recrutement et définition des époques sont inchangés. SOLO, DELEGATION et TEAM gardent leur attente historique (#37).

## 0.5.5
- Transmission différentielle : un fichier que la sélection du contexte n'a fait qu'inventorier (code retiré d'une réponse) n'est plus enregistré comme transmis ; une lecture qui redonne le code l'enregistre (#56). Sans effet avec les fournisseurs actuels, qui ne déclarent pas la conservation du contexte ; `differential` reste éteint par défaut.

## 0.5.4
- Transmission différentielle des fichiers (ADAPTIVE, `differential`), éteinte par défaut : `observe` mesure ce qui serait évitable, `on` n'agit que sur une réparation dont la conservation de la conversation est confirmée (#30). Les fournisseurs réels actuels ne la déclarent pas : aucun effet ni économie à ce jour.

## 0.5.3
- Déplacer les données copie tout le dossier (conversations, wiki, pièces jointes, dossiers de travail, sauvegardes) et le vérifie fichier par fichier ; la suppression de l'ancien dossier est désactivée (#45).
- Un déplacement exige une copie fidèle ; la reprise d'une ancienne version déclare ce qui diffère. Un déplacement est refusé tant qu'une mission ou une opération travaille sur les données.

## 0.5.2
- Un historique de conversations illisible reste en place, sans aucune écriture ni mission, jusqu'à votre décision (#39).
- Une configuration de projet illisible arrête la mission au lieu d'être ignorée avec ses plafonds ; elle n'est remplacée que sur demande explicite.
- La restauration d'une sauvegarde se fait en une transaction SQLite (compatible WAL) et est refusée tant qu'une tâche est réservée. Une base illisible n'est jamais remplacée : la base restaurée est écrite à côté.

## 0.5.1
Première version numérotée après le jalon 0.5.0 (aucun paquet 0.5.0 n'a été construit).
- ADAPTIVE phase 1 : mesure, intégrité des données, mode d'observation (schéma de base 7, migration avec sauvegarde).
- Ordre stable des blocs du contexte (mécanisme `context`, désactivé par défaut) (#28).
- Sélection du code selon l'action (mécanisme `selection`, désactivé par défaut) (#29).
- Attente maximale bornée de l'adaptateur ; horloge injectable et tests HIVE reproductibles (#35).
- Livraison : commit et version des skills inscrits dans le paquet, contrôle de cohérence des versions.

## 0.4.1
Extension et réglages nommés MYRMIND (identifiant technique `andrameleck.curia` conservé).
