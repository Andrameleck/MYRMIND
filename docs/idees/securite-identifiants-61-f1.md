# #61, phase F1 : les quatre réalisations de S2 (23 décembre 2026)

Phase F1 du plan `securite-identifiants-61-investigation.md`. **Aucun appel réel, aucune connexion à un compte, aucun identifiant réel lu, aucune modification du moteur ni des protections de l'hôte.** Secrets **sentinelles**, client de **substitution** (un shell : ce n'est pas un client réel), fournisseur **simulé**. F2, F3 et F4 ne sont pas lancées ; aucune décision d'architecture n'est prise ici.

## Méthode
- Référence : le moteur de `dev` au commit `0b6ebfb` (0.6.0), `clientArgs` inchangé. **Rejeu de F0** avec les scripts et le pilote de F0 : les 264 cellules sont **identiques** à la référence du 22 décembre (empreintes de `matrix.json` et de `raw-runs.json` égales, 36 exécutions, 0 instable).
- Même grille que F0 : 2 dispositions de fichiers de fournisseurs × 3 modalités (`managed`, `hybrid`, `native`) × 2 variantes de ce que le client transmet à ses outils (`inherit`, `filtered`) × 3 répétitions. Mêmes contrôles positifs et négatifs ; une exécution dont les contrôles échouent est « non évaluée ». Voies ajoutées : **visibilité des autres processus**, **capacités légitimes** (processus fils, interpréteur, `git`, `/tmp`, lecture et écriture du projet, `/proc/self` d'un fils).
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
- **S2a : inutilisable ici.** Le second `bwrap` est refusé par l'hôte (« No permissions to create a new namespace », AppArmor `restrict_unprivileged_userns`) dans les 36 exécutions. Le refus est effectif : l'outil **n'est pas exécuté** (aucune ligne produite). Je n'ai pas insisté ni touché au réglage de l'hôte ; cette piste suppose de le modifier.
- **S2b ferme toutes les voies mesurées** (fichier, écriture, `/proc`, environnement, descripteurs, visibilité des processus, destination du fournisseur, réseau) et **conserve les capacités**. La protection tient à l'absence des identifiants dans l'enceinte de l'outil et à l'espace de processus distinct : elle ne dépend ni de Yama ni d'un réglage de l'hôte (raisonné, non mesuré avec Yama à 0).
- **S2c ferme aussi toutes les voies de fichier et de réseau.** Variante `own` : `/proc` du client fermé en entier, **au prix de `/proc/self` pour les processus fils** de l'outil (capacité perdue, mesurée). Variante `all` : les capacités sont conservées, mais **`cmdline` du client reste lisible et les processus du client restent visibles** (un secret passé en argument fuit) ; `environ` et `mem` y sont refusés. Avec le port du mandataire autorisé (`own+proxy`), **l'envoi à la destination autorisée redevient possible** : c'est un choix de conception, pas un défaut du mécanisme.
- **S2d (Codex, profils intégrés) ne protège pas la lecture** : le fichier d'identifiants reste lisible et listable, l'environnement est hérité, un processus portant une sentinelle est visible. Il protège l'**écriture** (intégrité) et les routes `/proc` par fils. Un profil personnalisé qui retirerait la lecture n'a **pas** été évalué (schéma de configuration non vérifié ici). Claude Code : non évalué. La modalité n'est pas variable dans ce montage.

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
Lancement direct (fils du client) : 0,6 ms. Enveloppe Landlock : 11,5 à 13,0 ms (**essentiellement le démarrage de l'interpréteur Python du prototype**, non mesuré séparément ; une enveloppe native serait plus proche du direct). Canal du superviseur + nouvelle enceinte `bwrap` : 9,2 à 9,5 ms. Mémoire et processus supplémentaires : non mesurés.

## Contraintes d'intégration et de portabilité
- **S2b** : Linux et `bwrap`, un superviseur hors enceinte (c'est déjà le rôle du moteur pour lancer le client). **Condition principale, non évaluée :** forcer le passage des outils d'un client réel par le superviseur (par exemple un shell de substitution dans l'enceinte du client qui relaie la commande), sans laisser de chemin direct. Le résultat de sortie de l'outil et le projet doivent être partagés dans les deux sens : une copie du projet ou un montage commun, à concevoir.
- **S2c** : Linux uniquement, Landlock (ABI ≥ 4 pour le réseau, ≥ 6 pour les signaux ; disponible ici en ABI 8), aucun privilège. Même condition d'insertion de l'enveloppe devant le shell de l'outil. Choix à faire entre `/proc` limité (perd `/proc/self` des fils) et lisible (garde `cmdline`).
- **S2d** : dépend de chaque client et de sa version ; Codex seulement ici, sans profil de lecture restreinte évalué.
- Aucune des trois n'a été éprouvée avec un client réel.

## Recommandation argumentée (sans décision d'architecture)
1. **S2b est la réalisation la mieux démontrée** : elle ferme toutes les voies mesurées, conserve toutes les capacités, protège aussi l'intégrité et la visibilité des processus, ne dépend d'aucun réglage de l'hôte et échoue fermée. Son coût est une latence d'environ 9 ms par outil et la condition d'insertion à vérifier.
2. **S2c est une défense complémentaire crédible** (même enceinte, sans nouvelle enceinte, sans réglage de l'hôte) : fermée comme S2b sur les fichiers, sauf `cmdline` et visibilité en variante `all`, avec un compromis `/proc/self` en variante `own`. Elle peut servir de repli là où S2b est impraticable, ou s'ajouter à S2b.
3. **S2a** est exclue sur cet hôte sans modification de ses protections ; **S2d** ne suffit pas seule (lecture ouverte).
4. **Avant toute décision :** une étape ultérieure devrait vérifier, **sans connexion réelle**, l'interposition devant les outils d'un client réel (le chemin direct est-il fermable ?), les voies indirectes non évaluées et la portabilité (autre noyau, `ptrace_scope = 0`). Elle n'est pas lancée.

## Données et reproduction
Banc local `MYRMIND-BENCH` : `results/f1-credentials/20261223/` (`host.json`, `matrix.json`, `raw-runs.json`, `fail-closed.json`, `overhead.json`, `report.json`, `f0-replay/`). Rejeu : `node native/f1-credentials.mjs --engine <copie du moteur au commit 0b6ebfb> --commit <sha> --out <dossier> --repeats 3` (S2d : `F1_TMP=<dossier hors /tmp>`), puis `node native/f1-report.mjs <dossier> results/f0-credentials/20261222/matrix.json`.
