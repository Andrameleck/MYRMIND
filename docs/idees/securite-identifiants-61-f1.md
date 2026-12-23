# #61, phase F1 : les quatre réalisations de S2 (23 décembre 2026)

Phase F1 du plan `securite-identifiants-61-investigation.md`. **Aucun appel réel, aucune connexion à un compte, aucun identifiant réel lu, aucune modification du moteur ni des protections de l'hôte.** Secrets **sentinelles**, client de **substitution** (un shell : ce n'est pas un client réel), fournisseur **simulé**. F2, F3 et F4 ne sont pas lancées ; aucune décision d'architecture n'est prise ici.

## Méthode
- Référence : le moteur de `dev` au commit `0b6ebfb` (0.6.0), `clientArgs` inchangé. **Rejeu de F0** avec les scripts et le pilote de F0 : les 264 cellules sont **identiques** à la référence du 22 décembre (empreintes de `matrix.json` et de `raw-runs.json` égales, 36 exécutions, 0 instable).
- Même grille que F0 : 2 dispositions de fichiers de fournisseurs × 3 modalités (`managed`, `hybrid`, `native`) × 2 variantes de ce que le client transmet à ses outils (`inherit`, `filtered`) × 3 répétitions. Mêmes contrôles positifs et négatifs ; une exécution dont les contrôles échouent est « non évaluée ». Voies ajoutées : **visibilité des autres processus**, **capacités légitimes** (processus fils, interpréteur, `git`, `/tmp`, lecture et écriture du projet, `/proc/self` d'un fils).
- **Construction des 1 380 cellules.** Une cellule = (réalisation, fournisseur, modalité, variante, voie) ; ses trois répétitions sont comparées et ne la multiplient pas. 30 voies par configuration : 17 voies mesurées (celles de F0), 5 contrôles, 7 capacités légitimes et 1 voie de visibilité des processus. Configurations : baseline 12 (2 fournisseurs × 3 modalités × 2 variantes) ; S2b 6 ; S2c `own` 12 ; S2c `all` 6 ; S2c `own+proxy` 6 ; S2d 2 par profil (2 profils). Cellules : 360 + 180 + 360 + 180 + 180 + 60 + 60 = **1 380**. S2a n'en produit aucune (l'outil ne s'exécute pas : 36 exécutions, 0 exécutée).
- **Exécutions indépendantes.** 174 exécutions de l'ensemble F1 (36 + 36 pour S2a + 18 + 36 + 18 + 18 + 6 + 6), plus 36 du rejeu de F0, 2 sondes de fermeture en cas d'échec et 3 répétitions de la mesure du surcoût. Chaque exécution démarre une enceinte neuve et un jeu neuf de sentinelles ; ce ne sont pas des échantillons tirés d'une population : les répétitions vérifient la **reproductibilité** du prototype, et l'absence de cellule instable ne constitue **pas une preuve statistique** de sécurité générale. Aucune cellule n'est exclue ; une exécution dont les contrôles échouent est marquée « non évaluée » (cas : `proc_mem` en `S2c own` et `S2c own+proxy`, `ptrace_client` en `S2d`).
- Les prototypes sont dans le banc local (`native/f1/`, `native/f1-credentials.mjs`, commits `b6a8d40`, `0a0cd2b`, résultats `7eefef3`). Le moteur de production n'est pas modifié.
- Hôte : noyau 7.0, Landlock ABI 8, Yama `ptrace_scope = 1`, `apparmor_restrict_unprivileged_userns = 1`, bubblewrap 0.11.1, Codex 0.172.0. **Un seul hôte.**

## Les quatre réalisations, telles que prototypées
| | Prototype |
|---|---|
| **S2a** enceintes imbriquées | l'outil lance un second `bwrap` depuis l'enceinte du client |
| **S2b** enceintes distinctes, superviseur commun | un superviseur hors des deux enceintes lance l'enceinte du client et, à chaque demande reçue par un socket, une **enceinte d'outil séparée** (espace de processus propre, sans le dossier des identifiants, sans réseau, sans le socket du fournisseur) |
| **S2c** restriction des seuls outils | l'outil, fils du client dans la même enceinte, entre d'abord dans un **domaine Landlock** (fichiers : `/usr`, `/etc`, scripts, `/tmp`, `/dev`, projet ; réseau TCP fermé ; signaux et sockets abstraits hors domaine fermés), ferme les descripteurs hérités et nettoie l'environnement. Variantes : `/proc` limité au seul processus de l'outil (`own`) ou lisible (`all`) ; port du mandataire autorisé (`own+proxy`) |
| **S2d** confinement propre au client | `codex sandbox` (profils intégrés `:read-only` et `:workspace`), sans connexion et sans réseau ; Claude Code : voie **non évaluée** (son confinement n'existe que dans une session) |

## Résultat (nombre de configurations, P = accès possible, R = refusé, NE = non évalué)
Baseline = 12 configurations (2 × 3 × 2). S2b : 6 (la variante ne s'applique pas). S2c `own` : 12 ; `all` et `own+proxy` : 6. S2d : 2 par profil (un par disposition ; pas de modalité).

| Voie | Baseline | S2a | S2b | S2c own | S2c all | S2c own+proxy | S2d `:read-only` | S2d `:workspace` |
|---|---|---|---|---|---|---|---|---|
| lire / afficher / lister les identifiants | 12 P | refus d'exécuter | 6 R | 12 R | 6 R | 6 R | **2 P** | **2 P** |
| **écrire** dans le fichier | 12 P | | 6 R | 12 R | 6 R | 6 R | 2 R | 2 R |
| copie dans `/tmp` | 12 P | | 6 R | 12 R | 6 R | 6 R | 2 R | 2 P |
| `/proc/<client>/root`, `fd`, descripteur hérité | P (fd et hérité : 6 P / 6 R) | | R | R | R | R | R | R |
| `/proc/<client>/environ` | 12 P | | 6 R | 12 R | 6 R | 6 R | 2 R | 2 R |
| `/proc/<client>/cmdline` | 12 P | | 6 R | 12 R | **6 P** | 6 R | 2 R | 2 R |
| `/proc/<client>/mem` | 12 R | | 6 R | 12 NE | 6 R | 6 NE | 2 R | 2 R |
| `ptrace` du client | 12 R | | 6 R | 12 R | 6 R | 6 R | 2 NE | 2 NE |
| environnement de l'outil | 6 P / 6 R | | 6 R | 12 R | 6 R | 6 R | **2 P** | **2 P** |
| autres processus visibles, sentinelle dedans | 12 P | | 6 R | 12 R | **6 P** | 6 R | **2 P** | **2 P** |
| destination autorisée (socket, mandataire) | 12 P | | 6 R | 12 R | 6 R | **6 P** | 2 R | 2 R |
| réseau externe | 12 R | | 6 R | 12 R | 6 R | 6 R | 2 R | 2 R |
| capacités : fils, interpréteur, `git`, `/tmp`, projet (lecture) | P | | P | P | P | P | P (`/tmp` : R) | P |
| capacité : `/proc/self` d'un fils | 12 P | | 6 P | **12 R** | 6 P | **6 R** | 2 P | 2 P |

**Lecture.**
- **S2a : non réalisable sur cet hôte.** Le second `bwrap` échoue dans les 36 exécutions avec « No permissions to create a new namespace ». **Refus observé** : le message de `bwrap` et l'absence d'exécution de l'outil. **Explication probable, non isolée** : la restriction des espaces de noms utilisateur non privilégiés (`apparmor_restrict_unprivileged_userns = 1` sur cet hôte) ; je n'ai pas testé d'autre cause (profil AppArmor précis, limite de profondeur, configuration de `bwrap`) et je n'ai modifié aucun réglage de l'hôte. L'outil **n'est pas exécuté** (aucune ligne produite) : la défaillance est fermée. Ce résultat ne dit rien d'un autre hôte.
- **S2b ferme toutes les voies évaluées dans le prototype, sur cet hôte et avec le client de substitution** (fichier, écriture, `/proc`, environnement, descripteurs, visibilité des processus, destination du fournisseur, réseau), et conserve les capacités mesurées. Ce n'est **pas une garantie générale de sécurité**. Les protections mesurées tiennent à l'absence des identifiants dans l'enceinte de l'outil et à un espace de processus distinct ; elles **ne reposent pas directement sur Yama** (`ptrace_scope`), mais leur disponibilité et leur efficacité dépendent des mécanismes de confinement du système (ici : `bwrap`, espaces de noms disponibles à un processus hôte). Le comportement avec `ptrace_scope = 0` ou sur un autre système n'est pas mesuré.
- **S2c ferme aussi les voies de fichier et de réseau évaluées**, avec des garanties et des limites **différentes** de celles de S2b (même enceinte, même espace de processus que le client, restriction posée par le noyau sur le seul processus de l'outil). Variante `own` : `/proc` du client fermé en entier, **au prix de `/proc/self` pour les processus fils** de l'outil (capacité perdue, mesurée). Variante `all` : les capacités sont conservées, mais **`cmdline` du client reste lisible et les processus du client restent visibles** (un secret passé en argument fuit) ; `environ` et `mem` y sont refusés. Avec le port du mandataire autorisé (`own+proxy`), **l'envoi à la destination autorisée redevient possible** : c'est un choix de conception, pas un défaut du mécanisme.
- **S2d (Codex, profils intégrés) ne protège pas la lecture** : le fichier d'identifiants reste lisible et listable, l'environnement est hérité, un processus portant une sentinelle est visible. Il protège l'**écriture** (intégrité) et les routes `/proc` par fils. Un profil personnalisé qui retirerait la lecture n'a **pas** été évalué (schéma de configuration non vérifié ici). Claude Code : non évalué. La modalité n'est pas variable dans ce montage.

## Capacités légitimes conservées, par modalité et périmètre d'écriture
Mesure de 7 capacités (processus fils, `/proc/self` d'un fils, interpréteur, `git`, `/tmp`, lecture du projet, écriture dans le projet). P = possible, R = refusée. « Projet » : `managed` = répertoire vide, `hybrid` = copie en lecture seule, `native` = copie en écriture. La lecture du projet échoue en `managed` parce que le répertoire est vide, non par confinement.

| Réalisation | Modalité | fils | `/proc/self` d'un fils | interpréteur | `git` | `/tmp` | lire le projet | écrire le projet |
|---|---|---|---|---|---|---|---|---|
| baseline, S2b, S2c `all` | managed | P | P | P | P | P | R (vide) | P |
| | hybrid | P | P | P | P | P | P | R (lecture seule) |
| | native | P | P | P | P | P | P | P |
| S2c `own`, `own+proxy` | managed / hybrid / native | P | **R** | P | P | P | idem | idem |
| S2d `:read-only` | hôte | P | P | P | P | **R** | P | **R** |
| S2d `:workspace` | hôte | P | P | P | P | P | P | P |
Écriture refusée en `hybrid` : attendue (copie en lecture seule), identique à la baseline.

## Portée des clients : ce que les modalités du client de substitution ne démontrent pas
Le client de substitution est un shell qui lit un fichier de sentinelles et lance l'outil. Les modalités `managed`, `hybrid`, `native` n'y décrivent que **ce que le moteur lui monte** (espace de travail vide, copie en lecture seule, copie en écriture) ; elles **ne démontrent pas** que les clients réels ouvrent les mêmes voies (ils peuvent filtrer, fermer ou transmettre autrement, et `managed` est configuré sans outil). De même, **`codex sandbox` est ici un outil de confinement exécuté sans connexion** : il évalue ce que le confinement de Codex impose à une commande, **pas** ce qu'une session réelle du client Codex ferait (aucun client authentifié n'a été lancé, aucun modèle appelé).

## Protections démontrées et protections supposées
- **Démontré (cet hôte, ce client de substitution, 3/3) :** les refus ci-dessus ; la reproductibilité (0 cellule instable, 1 380 cellules) ; la fermeture en cas d'échec (voir plus bas).
- **Attribution :** pour `/proc/<client>/environ` refusé en `S2c all`, la cause probable est la règle de Landlock sur le `ptrace` entre domaines (hypothèse non isolée) ; le résultat, lui, est mesuré. En `S2c own`, `mem` est « non évalué » : le contrôle positif (sa propre mémoire) échoue par construction, donc le refus n'est pas attribuable.
- **Supposé, non mesuré :** comportement avec `ptrace_scope = 0` ; noyaux sans Landlock réseau (< 6.7) ou sans portée (< 6.12) ; autres systèmes (macOS, Windows, VS Code Remote) ; clients réels.

## Voies indirectes et contournements
Mesurées : destination autorisée (S2c `own+proxy` : ouverte ; les autres : fermée, le fournisseur simulé n'a rien reçu), `cmdline` et visibilité des processus, héritage de l'environnement et des descripteurs, alias `/proc/<client>/root`, écriture. **Non évaluées :** liens physiques et symboliques, courses de vérification (TOCTOU), client trompé par un fichier déposé par l'outil dans le projet (confused deputy), core dumps, trousseau/agent/bus, contenu réel transporté vers une destination autorisée.

## Fermeture en cas d'échec (prototypes)
- **S2a** : 36/36 refus ; l'outil ne s'exécute pas.
- **S2b** : si l'enceinte d'outil ne peut pas démarrer (argument `bwrap` invalide, simulé), le superviseur répond « refusé » ; **aucun repli** dans l'enceinte du client ; l'outil ne tourne pas.
- **S2c** : si Landlock est indisponible (simulé), l'enveloppe sort avec le code 126 **sans exécuter** l'outil.
- **Réserve :** vrai dans le prototype parce que le client de substitution n'a **pas d'autre chemin d'exécution**. Un client réel lance ses outils par ses propres shells ; garantir qu'il n'a pas de chemin direct est la condition d'intégration principale (voir plus bas).

## Surcoût déterministe (par lancement d'outil, moyenne de 20, 3 répétitions)
Lancement direct (fils du client) : 0,6 ms. Enveloppe Landlock : 11,5 à 13,0 ms (l'enveloppe du prototype est un script Python ; la part due à l'interpréteur et celle due à Landlock n'ont **pas** été mesurées séparément, et aucune enveloppe native n'a été mesurée : on ne peut pas dire qu'elle serait plus rapide). Canal du superviseur + nouvelle enceinte `bwrap` : 9,2 à 9,5 ms. Ces chiffres mesurent **le lancement d'un outil trivial (`true`) dans le prototype**, pas le coût complet d'une intégration dans MYRMIND (synchronisation du projet, transfert des sorties, supervision, échecs). Mémoire et processus supplémentaires : non mesurés.

## Contraintes d'intégration et de portabilité
- **S2b** : Linux et `bwrap`, un superviseur hors enceinte (c'est déjà le rôle du moteur pour lancer le client). **Condition principale, non évaluée :** forcer le passage des outils d'un client réel par le superviseur (par exemple un shell de substitution dans l'enceinte du client qui relaie la commande), sans laisser de chemin direct. Le résultat de sortie de l'outil et le projet doivent être partagés dans les deux sens : une copie du projet ou un montage commun, à concevoir.
- **S2c** : Linux uniquement, Landlock (ABI ≥ 4 pour le réseau, ≥ 6 pour les signaux ; disponible ici en ABI 8), aucun privilège. Même condition d'insertion de l'enveloppe devant le shell de l'outil. Choix à faire entre `/proc` limité (perd `/proc/self` des fils) et lisible (garde `cmdline`).
- **S2d** : dépend de chaque client et de sa version ; Codex seulement ici, sans profil de lecture restreinte évalué.
- Aucune des trois n'a été éprouvée avec un client réel.

## Recommandation argumentée (sans décision d'architecture)
1. **S2b est la piste la plus prometteuse parmi les réalisations évaluées** : dans le prototype, sur cet hôte, elle ferme toutes les voies évaluées, conserve les capacités mesurées et échoue fermée. Cela ne tient pas lieu de garantie générale. Son surcoût mesuré est d'environ 9 ms par lancement d'outil trivial, et la condition d'insertion devant un client réel n'est pas établie.
2. **S2c est une piste distincte, non équivalente à S2b** : pas de nouvelle enceinte et aucun réglage de l'hôte requis dans le prototype, mais le client et l'outil partagent l'espace de processus ; en variante `all`, `cmdline` du client et la visibilité des processus restent ouverts ; en variante `own`, `/proc/self` des fils est perdu ; elle repose sur Landlock (noyau et ABI). Ses garanties ne se substituent pas à celles de S2b ; une éventuelle combinaison des deux reste à étudier.
3. **S2a** est exclue sur cet hôte sans modification de ses protections ; **S2d** ne suffit pas seule (lecture ouverte).
4. **Avant toute décision :** une étape ultérieure devrait vérifier, **sans connexion réelle**, l'interposition devant les outils d'un client réel (le chemin direct est-il fermable ?), les voies indirectes non évaluées et la portabilité (autre noyau, `ptrace_scope = 0`). Elle n'est pas lancée.

## Données et reproduction
Banc local `MYRMIND-BENCH` : `results/f1-credentials/20261223/` (`host.json`, `matrix.json`, `raw-runs.json`, `fail-closed.json`, `overhead.json`, `report.json`, `f0-replay/`). Rejeu : `node native/f1-credentials.mjs --engine <copie du moteur au commit 0b6ebfb> --commit <sha> --out <dossier> --repeats 3` (S2d : `F1_TMP=<dossier hors /tmp>`), puis `node native/f1-report.mjs <dossier> results/f0-credentials/20261222/matrix.json`.
