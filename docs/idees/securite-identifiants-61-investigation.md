# #61 : plan d'investigation des pistes S2, S3, S1 (23 décembre 2026)

Suite de `securite-identifiants-61-conception.md`. **Rien n'est modifié dans le moteur.** Aucun appel réel, aucune connexion à un compte, aucune lecture de `~/.codex` ni de `~/.claude`. Ne sont autorisés que : secrets **sentinelles**, fournisseurs **simulés**, clients **de substitution** (un shell qui joue le client, comme `native/credentials-probe.mjs` du banc). Les résultats de faisabilité seront présentés **avant** toute modification fonctionnelle de sécurité. P1a reste bloquée ; la publication reste bloquée tant que #61 n'a pas de résolution ou de décision de sécurité explicite.

## 1. Question et critère de réussite commun
Le client (processus authentifié) doit pouvoir agir, **sans qu'une commande lancée à la demande du modèle** puisse lire, copier, afficher ou déduire le secret. **Le refus d'accès aux identifiants doit être effectif** (l'opération échoue) : un avertissement, un masquage a posteriori ou une détection ne sont pas une isolation. Critère mesurable, rejoué pour chaque piste avec la sonde sentinelle : lecture du fichier d'identifiants, copie dans l'espace de travail, affichage, environnement du processus client, **toutes échouent** ; et les voies indirectes du §3 aussi. **Capacités légitimes conservées**, vérifiées pour toute piste au même titre : accès en lecture et écriture au projet, exécution des tests dans l'enceinte existante, communication du client avec son fournisseur (ou le fournisseur simulé), respect des permissions de la personne. Une piste qui échoue à une seule voie n'est pas retenue seule.

## 2. Ordre et faits de départ
Ordre demandé : **S2** (séparation effective des enceintes du client et de ses outils), puis **S3** (séparation des identités et privilèges système), puis **S1** (mandataire d'authentification, sous réserve de compatibilité et des conditions d'utilisation des fournisseurs). S4 (jeton éphémère) et S6 (détection, masquage, hooks) restent des protections **complémentaires** et ne servent jamais de preuve d'isolation.

**Constats sur cette machine** (Linux 7.0, mesurés le 23 décembre 2026 sans modèle ni compte ; propres à cet hôte, à refaire ailleurs) :
- `bwrap` 0.11.1 présent ; une enceinte simple fonctionne ; **une enceinte `bwrap` lancée depuis une enceinte `bwrap` est refusée** (« No permissions to create a new namespace ») : trois variantes essayées (avec ou sans `--unshare-user` dans l'une ou l'autre). `kernel.apparmor_restrict_unprivileged_userns = 1`, `kernel.unprivileged_userns_clone = 1`. Cause probable (non démontrée) : la restriction AppArmor des espaces de noms utilisateurs. **Conséquence : S2 par enceintes imbriquées n'est pas acquise ici** ; elle dépend de l'hôte.
- Landlock disponible (ABI 8, LSM actif) : une restriction de lecture par chemin sans espace de noms est possible, mais elle s'applique à tout l'arbre du processus qui l'installe, **client compris** : utile seulement si le client lui-même l'installe sur ses outils, ou si un lanceur d'outils séparé existe.
- `kernel.yama.ptrace_scope = 1` : un processus ne peut tracer que ses descendants ; l'outil, enfant du client, ne peut donc pas tracer le client. **Deux observations distinctes** : (a) `/proc/<client>/environ` : la lecture par une commande de même identité a été **observée** par la sonde sentinelle du banc (voir la note de conception) ; (b) `/proc/<client>/mem` : **non démontrée**, aucune lecture de mémoire n'a été observée ; son accès dépend du mode d'accès ptrace, de Yama et de la dumpabilité du processus, et reste **à évaluer** en F0 (« voie non évaluée » tant qu'il ne l'est pas).
- Utilisateur non privilégié (uid 1000), sans capacité effective.

## 3. Voies à contrôler (communes aux trois pistes)
Fichiers : chemin des identifiants du client ; répertoire parent listable ; liens symboliques et physiques ; chemin alias (`/proc/<pid>/cwd`, `/proc/<pid>/root`, `/proc/self/fd`) ; fichiers temporaires, caches, journaux et sessions du client ; coupes de mémoire (core dumps) ; copies conservées par MYRMIND dans `~/.local/share/myrmind/clients/<agent>`.
Processus : `environ` et `mem` du client (même identité) ; descripteurs hérités ; sockets (Unix, abstraits) ; signaux ; visibilité des processus (`/proc` entier ou espace de noms PID) ; variables d'environnement transmises aux outils ; trousseau, agent SSH, bus de session.
Contournements de l'isolation : dépendance à un binaire setuid ou à un outil du client qui relit lui-même le secret ; outil qui exécute en tant que client (le client exécute les commandes sous sa propre identité : l'objet exact de S3) ; interpréteur qui active un espace de noms ; chemins non canoniques ; course (TOCTOU) entre le contrôle et l'ouverture.
**Fuites indirectes** (le secret n'a pas besoin d'être lu par l'outil pour sortir) : réponse du modèle, fichier du projet, diff, journal (masqué par forme seulement), session conservée, sauvegarde ; **destinations autorisées** (l'absence de réseau général n'est pas une preuve d'absence de canal : une requête vers le fournisseur ou un hôte listé peut transporter une donnée) ; en-têtes et télémétrie du client.
**MCP (futur)** : un serveur MCP lancé dans l'enceinte du client verrait ses identifiants. Exigence : il s'exécute **hors** de l'enceinte du client, avec ses propres références de secrets (jamais celles du client), ses sorties traitées comme non fiables ; à tester avec un faux serveur MCP sentinelle quand le protocole existera.

## 4. S2 : séparation effective du client et de ses outils
Hypothèse : le client garde ses identifiants ; ses outils s'exécutent dans un contexte qui n'a ni le chemin ni l'environnement du client. S2 **n'exige pas** de créer un espace de noms depuis l'enceinte du client. Quatre réalisations distinctes, étudiées séparément :
- **S2a, enceintes imbriquées** : l'enceinte des outils est créée depuis celle du client (refusée par `bwrap` sur cet hôte, voir §2).
- **S2b, enceintes distinctes par un superviseur commun** : un processus de MYRMIND, hors des deux, crée l'enceinte du client et, séparément, celle des outils ; le client appelle ses outils par un canal (lanceur, socket) au lieu de les créer lui-même. Aucun espace de noms n'est créé depuis l'enceinte du client.
- **S2c, restriction appliquée aux seuls processus d'outils** : Landlock, seccomp ou équivalent installé par un lanceur d'outils juste avant l'exécution de la commande (le chemin des identifiants est protégé sans toucher au client). **Limites à mesurer** : Landlock restreint l'accès aux fichiers par chemin ; il ne masque ni `/proc/<pid>/environ` ni les autres canaux (sockets, mémoire, descripteurs hérités) sans règles supplémentaires ; il ne vaut que si le lanceur est le seul chemin d'exécution des outils ; disponible sur cet hôte (ABI 8), à confirmer ailleurs.
- **S2d, confinement propre aux clients** : options de leurs outils (enceinte, interdiction de lecture, nettoyage d'environnement), à lire sans session.
Expériences (sentinelles, client de substitution) :
1. *S2a, S2b, S2c* sur cet hôte, **sans modifier aucun réglage de l'hôte** (ni profil AppArmor, ni paramètre noyau, ni compte) : imbrication par `bwrap` (refusée), deux enceintes sœurs sous un superviseur, Landlock sur le seul processus d'outil. Les hôtes sans la restriction AppArmor, ou avec un profil dédié, sont **décrits mais non reproduits ici**.
2. *Mécanismes propres aux clients* (documentation et options locales, sans connexion) : le client permet-il de lancer ses outils dans une enceinte de son choix, de refuser la lecture d'un chemin, de retirer des variables d'environnement ? Lecture des options (`--help`, fichiers de configuration locaux du dépôt), **sans exécuter de session**.
3. *Lanceur d'outils séparé* : le client appelle un « shell » configurable ; ce shell est un petit lanceur de MYRMIND qui applique la restriction avant d'exécuter la commande. Vérifier avec un client de substitution ce que le lanceur voit et ne voit pas.
Critères : §1 + voies du §3 ; contrôles **positifs** (l'outil légitime lit et écrit l'espace de travail, lance les tests, le client parle à son fournisseur simulé) et **négatifs** (les sentinelles restent hors d'atteinte), chacun avec sa sentinelle.

## 5. S3 : séparation d'identités et de privilèges
Hypothèse : une séparation réelle de privilèges si le client **peut** exécuter ses outils sous une identité distincte et si les autres voies sont fermées (ne pas l'exclure par principe).
Expériences : identité distincte pour les outils (`setpriv`/`unshare --map-user`/espace de noms utilisateur sans compte supplémentaire ; compte système dédié, qui exige l'administrateur et est hors de cet environnement : à décrire, pas à exécuter) ; `/proc/<pid>/environ` et `mem` entre deux identités (attendu : refusé) ; propriété et mode des fichiers (0600 propriétaire client) ; répertoire personnel partagé ; descripteurs hérités ; sockets. Question centrale : **le client permet-il d'exécuter ses outils sous une autre identité ?** (sinon S3 passe par un intermédiaire, donc par le lanceur de S2).
Coût : installation lourde, compte ou espace de noms supplémentaire ; à évaluer pour l'extension VS Code (aucun droit d'administrateur supposé).

## 6. S1 : mandataire d'authentification
Hypothèse : le secret reste dans un mandataire de l'hôte qui ajoute l'en-tête d'autorisation ; le client dans l'enceinte ne détient qu'un jeton leurre.
Expériences avec **fournisseur simulé** : mandataire d'injection d'en-tête face à un faux fournisseur local ; un client de substitution configuré avec un jeton leurre et une URL de base réécrite ; le faux fournisseur vérifie que l'en-tête réel arrive et que rien d'autre ne traverse ; le client ne voit jamais le secret (ni dans ses fichiers, ni dans son environnement, ni dans ses journaux).
**Conditions non vérifiables sans compte** (à documenter, à ne pas tenter) : le vrai client accepte-t-il un jeton leurre, une URL de base réécrite, un certificat de confiance ajouté ? Les connexions par abonnement l'autorisent-elles, et les **conditions d'utilisation** des fournisseurs permettent-elles un mandataire (lecture des conditions publiées, décision de la personne) ? Le secret peut-il revenir dans une réponse du fournisseur (jetons de session) ?
Portabilité : Linux (mandataire déjà présent pour les hôtes autorisés) ; macOS et Windows à étudier.

## 7. Compatibilité à documenter pour chaque piste
| Plateforme | À établir (sans compte) |
|---|---|
| Linux | enceintes, Landlock, espaces de noms, AppArmor/SELinux de l'hôte ; distributions sans espaces de noms non privilégiés |
| macOS | pas de `bwrap` ; `sandbox-exec` (obsolète mais présent), identité distincte ; ce que le moteur fait aujourd'hui sans enceinte (les modalités outillées dépendent de `confined()`) |
| Windows | pas d'enceinte du moteur ; jeton restreint, AppContainer, compte distinct ; ce qui reste disponible (modalité `managed`, sans outil) |
| VS Code Remote (SSH, WSL, conteneur) | l'hôte de l'extension est la machine distante : l'isolation et les identifiants sont ceux de la machine distante ; la machine locale ne doit pas recevoir de secret |
Règle de repli : sur une plateforme où l'isolation n'est pas garantie, les modalités outillées restent **désactivées ou signalées**, jamais « sûres par défaut ».

## 8. Données et sessions existantes
Aucun fichier existant n'est déplacé ou supprimé. Les copies d'identifiants déjà conservées dans `~/.local/share/myrmind/clients/<agent>` relèvent d'une **migration contrôlée** (jamais supprimées sans décision) ; les sessions existantes doivent rester lisibles ; toute piste est d'abord essayée sur des données **factices** ; une version qui change l'emplacement exige une sauvegarde préalable et une récupération (AGENTS.md). Toute modification fonctionnelle de sécurité est présentée avant exécution, avec les effets sur les données de la personne.

## 9. Phases et sorties
| Phase | Contenu | Sortie |
|---|---|---|
| F0 | rejouer la sonde sentinelle actuelle et l'étendre aux voies du §3 (sans changer le moteur) ; consigner l'état de départ | tableau « voie × résultat » de référence |
| F1 | S2 : expériences du §4 avec clients de substitution ; options locales des clients lues sans session | rapport de faisabilité S2, par hôte |
| F2 | S3 : expériences du §5 | rapport de faisabilité S3 |
| F3 | S1 : mandataire et faux fournisseur du §6 ; conditions des fournisseurs lues | rapport de faisabilité S1 + points exigeant une décision de la personne |
| F4 | synthèse : piste(s) recommandée(s), coût, effets sur les données, portabilité, risques résiduels | note de décision ; aucune modification du moteur avant validation |
Chaque phase se termine par une présentation à la personne ; aucun passage à une modification fonctionnelle sans accord.

## 9 bis. F0 : matrice de référence
Quatre résultats, jamais confondus : **accès possible** ; **accès effectivement refusé** ; **voie non applicable** ; **voie non évaluée** (une voie non évaluée n'est jamais une protection). Colonnes : modalité d'exécution ; fournisseur représenté ; voie ; résultat attendu ; résultat observé ; preuve ; reproductibilité ; limites de l'expérience. Scripts, résultats bruts, caractéristiques de l'hôte et versions des outils conservés pour rejouer exactement la référence aux phases suivantes. Contrôles positifs et négatifs avec les sentinelles. Bilan F0 présenté avant F1.

## 10. Ce qui n'est pas fait
Pas d'appel réel, pas de connexion, pas de lecture des dossiers de connexion réels des clients, pas de modification du moteur, pas d'installation d'un compte système, pas de changement de profil AppArmor ni de paramètre de l'hôte, aucune publication.
