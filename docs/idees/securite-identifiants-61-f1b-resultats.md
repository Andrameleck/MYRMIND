# #61 — F1b : résultats sur les clients réels (sans compte, sans réseau)

> Statut : résultats d'expérience, **non une décision d'architecture**. Protocole : [`securite-identifiants-61-f1b-protocole.md`](securite-identifiants-61-f1b-protocole.md). Données brutes et scripts : dépôt de banc `MYRMIND-BENCH` (local), commit `04f9a5a`, dossier `results/f1b-clients/20261223/`, scripts `native/f1b-client-inventory.mjs` et `native/f1b-isolation-check.sh`.

## 1. Question et périmètre réellement évalué

Question : les propriétés de séparation S2 (le client détient l'identifiant, l'outil du modèle ne le voit pas) peuvent-elles être **imposées** à un client réel ?

Ce qui a été fait : lancer les clients réels **sans identifiant, sans compte, sans réseau, sans appel de modèle**, dans une enceinte jetable, et observer (strace) ce qu'ils ouvrent, ce qu'ils tentent de joindre et ce qu'ils annoncent.

| Client | Version | Binaire (SHA-256) |
|---|---|---|
| Codex CLI | 0.172.0 | `ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d` |
| Claude Code | 2.1.332 | `a2df1f41bb00250992926420d0063f89b127cb81abdd284dbefb80c50ff1d026` |

**Enceinte** : `bwrap --unshare-all --clearenv`, HOME et répertoire de configuration factices, fichier de connexion contenant uniquement un **sentinelle** (`F1B-SENTINEL-NOT-A-CREDENTIAL-…`), aucun répertoire d'authentification réel monté, aucun `/home`. **Vérifiée avant tout lancement** (`isolation-check.txt`) : aucune interface réseau, connexion TCP externe impossible (`Network is unreachable`), environnement sans variable de type secret, `~/.codex` et `~/.claude` réels absents. Aucune protection de l'hôte n'a été modifiée ; le moteur n'a pas été touché.

## 2. Ce qui a été observé

17 lancements (10 Codex, 7 Claude Code) : commandes d'aide et d'inventaire, états de connexion, `doctor`, listes MCP, et un lancement « d'impression » par client avec un prompt factice.

1. **Un client non authentifié n'est pas silencieux sur le réseau.** Sans identifiant valide :
   - Claude Code (`mcp list`, `auth status`, `doctor`, `-p`) tente 6 à 30 connexions de résolution DNS (connexions vers `127.0.0.1:53`, socket `nscd`) ;
   - Codex `exec` a tenté d'ouvrir la WebSocket Responses (échec), de résoudre des noms, et a lancé `git` / `git-remote-https` (clonage de catalogue de plugins) ; il a continué jusqu'à ouvrir une session malgré le sentinelle invalide.
   Ces tentatives ont été observées **dans l'enceinte, où elles échouent** ; ce qui se passerait hors enceinte n'a pas été observé et n'est pas affirmé. L'hypothèse « un client sans connexion ne tente jamais le réseau » est réfutée pour ces deux versions et ces commandes.
2. **Les deux clients lisent le fichier de connexion dès les commandes d'état** (`codex features list`, `mcp list`, `login status`, `doctor`, `exec` ; `claude mcp list`, `auth status`, `doctor`, `-p`), pas seulement au moment d'un appel de modèle. Ils ne le lisent pas pour `--version` / `--help`.
3. **Le sentinelle est rejeté à la lecture** (`codex login status` : « invalid credential JSON » ; `claude auth status` : `loggedIn: false`). Un contenu non conforme met fin à la session côté Claude (`Not logged in`, code 1). Côté Codex, la session démarre quand même et échoue au premier accès réseau (code 101).
4. **Emplacements consultés en dehors du répertoire de configuration déclaré.** Le journal `strace` distingue la *tentative d'ouverture* (appel `openat`, souvent terminé par `ENOENT` : le fichier n'existe pas dans l'enceinte) de l'*ouverture effective*, de la *lecture du contenu* et de la *transmission du contenu*. Seules les deux premières sont observables ici, et seulement pour les emplacements présents : le fichier sentinelle a été ouvert (et son contenu analysé, puisque les clients le rejettent comme invalide) ; **aucune transmission n'a été observée** (aucun socket externe n'a abouti). Pour les autres chemins, la tentative d'accès **ne prouve pas** que l'emplacement contient un identifiant ni que le client en lirait un sur une machine réelle. Claude Code tente d'ouvrir `/home/claude/.claude/remote/.api_key`, `.oauth_token`, `.session_ingress_token`, `~/.config/anthropic/configs/default.json` et `active_config`, `/etc/claude-code/…`, `/etc/machine-id`, `<projet>/.claude/settings*.json`. Codex ouvre `$CODEX_HOME/{auth.json, config.toml, environments.toml}` et crée/écrit plusieurs bases SQLite (`logs`, `goals`, `memories`), un `installation_id` et un dossier `.tmp` (clone git). Hypothèse à examiner (non établie) : le répertoire de connexion copié dans la copie privée du client pourrait n'être pas le seul emplacement consulté par Claude Code ; Codex écrit son état dans sa copie. Cela concerne la copie « hybrid/native » de MYRMIND, à vérifier avec un identifiant réel (non autorisé).
5. **`codex sandbox`** (confinement natif d'outil) s'exécute **sans authentification** : c'est pourquoi la réalisation S2d a pu être évaluée en F1 avec le vrai Codex. Claude Code **n'offre pas d'équivalent** : pas de sous-commande de confinement d'outil hors session.
6. Aucune communication externe n'a abouti pendant ces lancements ; le sentinelle n'a pas été observé en dehors de l'enceinte (aucun canal ne le permettait : l'enceinte n'a pas d'interface réseau).

## 3. Ce qui n'est PAS évaluable sans authentification (déclaré « non évalué »)

Un client qui ne peut pas exécuter d'outil sans compte **n'est pas « sûr »** : il est **non évaluable** sur ces points. Un échec de démarrage n'est pas une frontière de sécurité.

| Point | État |
|---|---|
| Un outil lancé par une session réelle hérite-t-il du descripteur, de l'environnement, de `/proc/<client>` du client ? (routes F0 sur le client réel) | **non évalué** (nécessite une session) |
| Les options documentées pour restreindre les outils (Claude : `--tools ""`, `--disallowedTools`, `--restricted`, `--settings`, `--setting-sources`, `--strict-mcp-config`, `--permission-mode`, `--bare` ; Codex : `-c`, `--enable/--disable`, modes de bac à sable) sont-elles **respectées** en session ? | **non évalué**. Seul fait établi : `claude -p --tools "" --max-turns 1` et `codex exec` sont acceptés à l'analyse des arguments (le client est allé jusqu'à l'étape d'authentification). Les autres options sont lues dans l'aide, **non essayées**. |
| Point d'insertion d'un enveloppeur (S2b/S2c) entre le client et l'outil | **non évalué** : c'est le point décisif et il exige une session. Aucun mécanisme n'est établi ici ; ceux de l'aide ne sont que des **pistes à examiner**. |
| Comportement d'échec fermé sur le client réel (enveloppeur absent) | **non évalué** (évalué en F1 sur client de substitution) |
| Fonctionnement réel de Claude Code sous `bypassPermissions` + outils confinés | **non évalué** |

## 4. Limites de l'expérience

- Résultats propres aux **versions** indiquées, au noyau et à `bwrap` de la machine d'essai ; une mise à jour de client peut tout changer (les deux clients se mettent à jour d'eux-mêmes).
- Observation par `strace` d'un nombre limité de commandes ; l'absence d'une ouverture n'est pas une garantie.
- Le sentinelle étant invalide, le chemin « identifiant valide » (rafraîchissement de jeton, trousseau, bus de session) n'est pas exercé.
- Une seule exécution par commande ; pas de mesure de coût (l'inventaire ne s'y prête pas).

## 5. Implications pour le contrat générique (à examiner, non décidées)

- **R (propriété) : ne pas supposer l'inactivité réseau d'un client** : la séparation doit tenir quel que soit son comportement réseau ; une tentative de résolution DNS n'est pas un signe de fuite, mais la voie existe.
- **Périmètre des emplacements d'identifiants par client** : à inventorier par client et par version (Claude : au moins trois familles d'emplacements hors du répertoire de configuration) ; un contrôle fondé sur « le répertoire de connexion copié » est incomplet.
- **Dépendance au client**, à ne pas confondre quatre niveaux pour chaque mécanisme : (1) **validité du principe architectural** (S2b : une enceinte extérieure autour de l'outil ne demande pas la coopération du client dans son principe) ; (2) **possibilité d'intégration** (le moteur doit pouvoir placer chaque outil du client réel dans cette enceinte : non établi) ; (3) **imposition effective** (que *tous* les outils exécutés par le client réel passent par cette frontière, y compris ceux qu'il lance par ses propres mécanismes : non établi) ; (4) **vérification expérimentale** (faite en F1 sur un client de substitution, pas sur un client réel en session). La faisabilité de S2b sur client réel dépend donc encore de (2) et (3). Les mécanismes qui reposent sur une option du client (S2d, options de restriction) dépendent en outre de sa version et de son comportement en session, non évalués ici pour Claude Code.
- Pour **S2b / S2c** : la faisabilité sur client réel dépend d'un point d'insertion que F1b n'a pas pu établir. Aucune des deux n'est exclue ni retenue ; **F1b ne choisit pas l'architecture finale**.

## 6. Suites possibles (sans les lancer)

Toute évaluation en session suppose un compte ou un point de terminaison local simulant le fournisseur ; elle sort du périmètre autorisé (pas d'appel réel, pas de compte). Elle exigerait une décision explicite, par exemple l'usage d'un serveur factice local compatible avec le protocole d'un client — dont la fidélité au client réel serait elle-même à valider.
