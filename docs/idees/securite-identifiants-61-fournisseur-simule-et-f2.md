# #61 — Fournisseur simulé local (étude et étape préliminaire) et protocole de F2

Statut : étude, résultats de l'étape préliminaire, et protocole de F2 **pour validation**. Aucune session avec appel d'outil n'est lancée ; aucun compte système n'est créé ; aucun paquet n'est installé ; aucune protection de l'hôte n'est modifiée ; F3 et F4 restent suspendues, P1a bloquée. Données de départ : F0, F1, F1b (`securite-identifiants-61-f1b-resultats.md`).

## A. Fournisseur simulé local

### A.1 Ce que disent les documentations officielles (lues le 23 décembre 2026)
Les pages consultées ne portent ni date ni numéro de version ; les versions locales des clients sont **Claude Code 2.1.332** et **Codex CLI 0.172.0**. La lecture a été faite par pages web ; **plusieurs points proviennent de résumés automatiques de pages longues, non de citations** (indiqués « résumé »). Une chaîne présente dans un binaire n'est pas une preuve de comportement : seules les observations de A.2 le sont.

**Claude Code** (code.claude.com/docs, pages env-vars, llm-gateway-protocol, network-config, authentication, data-usage, cli-reference, permissions, sandboxing) :
- Point d'accès personnalisé : `ANTHROPIC_BASE_URL` ; le serveur doit parler le **format Messages d'Anthropic** : `/v1/messages` (requis), `/v1/messages/count_tokens` (facultatif), `GET /v1/models` seulement si la découverte est activée (résumé).
- Trafic accessoire documenté : sonde `HEAD /api/hello`, évaluations de drapeaux de fonctionnalité, vérification de sécurité de WebFetch et vérification du mode rapide **vers `api.anthropic.com`** (pas vers la passerelle), télémétrie opérationnelle, mises à jour (`downloads.claude.ai`), connecteurs claude.ai.
- Authentification : ordre de priorité documenté ; `ANTHROPIC_API_KEY` (envoyée en `X-Api-Key`) **l'emporte sur la connexion d'abonnement** « même connecté » ; l'abonnement est l'OAuth `/login`, stocké dans `~/.claude/.credentials.json` (mode 0600) sous Linux. Les clients d'abonnement et d'API suivent donc des chemins d'authentification distincts.
- Réduction du trafic : `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, `DISABLE_TELEMETRY`, `DISABLE_ERROR_REPORTING`, `DISABLE_AUTOUPDATER`/`DISABLE_UPDATES`, `skipWebFetchPreflight`.
- Restriction des outils : `--tools` (outils intégrés), `--disallowedTools` (un nom nu retire l'outil du contexte), `--permission-mode`, règles `permissions.allow/ask/deny` ; la documentation précise que les règles sont appliquées par le client, non par le modèle, et que les règles Bash « ne sont pas une frontière de sécurité ».
- Bac à sable : activable par fichier de réglages sans session (Linux : bubblewrap et socat requis) ; il ne couvre que les commandes Bash/PowerShell/Monitor, **pas** Read/Edit/Write, ni les crochets ni les serveurs MCP locaux ; « n'est pas une frontière de sécurité » selon la page.

**Codex** (learn.chatgpt.com/docs, atteint par redirection permanente depuis developers.openai.com/codex ; les pages GitHub `docs/` ne sont que des renvois) :
- Fournisseur personnalisé : table `[model_providers.<id>]` (`base_url`, `env_key`, `wire_api`, `requires_openai_auth`, `http_headers`, `query_params`, `auth` par commande…) ; **seule la valeur `responses` de `wire_api` est documentée** (résumé) ; aucun autre point d'accès documenté que `base_url`.
- Authentification : connexion ChatGPT (abonnement) ou clé d'API (facturation à l'usage) ; stockage `~/.codex/auth.json` en clair ou trousseau selon `cli_auth_credentials_store = file|keyring|auto|ephemeral` ; la page dit de traiter `auth.json` « comme un mot de passe ».
- Réduction du trafic : `analytics.enabled = false`, `feedback.enabled = false`, `check_for_update_on_startup = false` ; **aucun réglage documenté qui désactive à lui seul les chargements de catalogue de plugins** (`features.remote_plugin` contrôle le catalogue distant).
- Bac à sable : `sandbox_mode = read-only | workspace-write | danger-full-access` ; `approval_policy`. **La commande `codex sandbox` n'apparaît pas dans les pages lues**, alors qu'elle existe dans la version locale (aide du client) : documentation incomplète ou en retard sur la version.

### A.2 Étape préliminaire exécutée (A.5 de la version précédente), résultats
Conditions : **aucun compte, aucun identifiant réel** (une chaîne factice `F1B-FAKE-KEY`), **aucun appel d'outil possible** (le fournisseur local ne répond à toute requête que par une erreur HTTP 400 déterministe), réseau externe inexistant (espace de noms réseau propre, bouclage seul ; contrôle d'isolation passé avant chaque série, voir `isolation-check.txt`), aucun changement de l'hôte ni du moteur. Les clients et le fournisseur local tournent dans la même enceinte ; les journaux du fournisseur ne gardent ni le contenu des requêtes ni la valeur des en-têtes d'authentification. Bench : commit `485052a`, `results/f1b-provider-local/20261223/`, scripts `native/f1b-local-provider.mjs`, `native/f1b/`.

| Question | Claude Code 2.1.332 (`ANTHROPIC_BASE_URL`, clé factice, `-p`, `--tools ""`) | Codex 0.172.0 (`-c model_providers.local=…`, `env_key`, `codex exec`) |
|---|---|---|
| Accepte la configuration officielle d'un fournisseur local ? | oui | oui |
| Atteint le fournisseur ? | oui | oui |
| Protocole et points d'accès | `POST /v1/messages` (3 tentatives, nouvelle tentative après erreur) ; avec réglages par défaut aussi `HEAD /api/hello` | `POST /v1/responses` (HTTP, pas de WebSocket) |
| Authentification présentée | `x-api-key` | `Authorization: Bearer` |
| Contenu de la requête | clés `model, max_tokens, messages, system, tools, thinking, metadata, …` (la clé `tools` est présente alors que `--tools ""` est donné ; son contenu n'a pas été journalisé) | clés `model, input, tool_choice, parallel_tool_calls, reasoning, prompt_cache_key, …` |
| Échanges accessoires tentés (hors fournisseur) | tentatives de résolution de noms : 8 vers le résolveur DNS et 4 vers `nscd` par défaut, 2 et 2 avec les réglages de réduction ; `HEAD /api/hello` supprimé par ces réglages | tentatives de résolution de noms : 4 vers le résolveur DNS et 8 vers `nscd`, identiques dans les deux séries (les réglages `analytics`, `feedback`, `check_for_update`, `remote_plugin` testés ne les ont pas réduites) |
| Isolation réseau restée effective ? | oui (seules connexions réussies : bouclage vers le fournisseur) | oui |
| Comportement à l'erreur | message d'erreur, code 1 | message d'erreur, code 1 |

Lecture prudente : (1) la configuration officielle d'un fournisseur local est **acceptée par les deux clients** et le trafic de modèle y va ; (2) les noms interrogés par les tentatives DNS n'ont pas été journalisés : on sait qu'elles ont lieu, pas vers quels hôtes ; (3) le chemin exercé est celui de la **clé d'API / fournisseur personnalisé** : il ne dit rien du chemin d'**abonnement** (OAuth), dont les lectures de fichiers d'identifiants et les échanges d'authentification sont autres ; (4) aucune exécution d'outil n'a eu lieu, aucune session n'est allée au-delà de la première requête refusée.

### A.3 Ce que cela change pour la faisabilité
La partie « le client parle à un fournisseur local » est **établie pour les deux clients sur le chemin API**. Il reste, pour une session simulée allant jusqu'à l'appel d'outil : produire des flux **valides** (Messages en flux avec `tool_use`, Responses) — possible en principe d'après les formats documentés, **non essayé** — et valider la fidélité du simulateur. Une telle session reste **soumise à une validation distincte du protocole** et ne s'étendra pas au chemin d'abonnement. Ce qu'elle pourrait établir : structure d'exécution des outils (parenté, environnement, descripteurs, visibilité `/proc`), respect des options de restriction ; ce qu'elle ne peut pas établir : l'emplacement et la lecture des identifiants d'abonnement par les outils.

### A.4 Décision demandée
Rédiger, pour validation, le protocole d'une session simulée avec appel d'outil limitée au chemin API (réponse scriptée contenant un appel d'outil de sondage à sentinelles, enceinte sans réseau, aucune clé réelle).

## B. Protocole de F2 (S3 : séparation par identité système) — à valider, non exécuté

### B.1 Principe
Faire exécuter les outils du modèle sous une **autre identité** (UID/GID) que celle du client : les fichiers d'identifiants (mode 600, propriétaire client) ne sont alors pas lisibles par les permissions ordinaires. Mêmes voies de mesure que F0/F1.

### B.2 Variantes et statut — quatre catégories distinctes
| Variante | Principe | Statut |
|---|---|---|
| S3a | compte système dédié aux outils, bascule par `sudo`/`runuser`/`setpriv` | **faisable avec une installation privilégiée** (compte et règle à créer) ; **impossible sur l'hôte dans les conditions actuelles** sans cette modification ; non architecturalement impossible |
| S3b | plage d'identités secondaires (`/etc/subuid`) + espace de noms d'utilisateur | prérequis : `newuidmap`/`newgidmap`, **absents** de l'hôte d'essai ; la plage `subuid` existe ; **faisabilité nécessitant l'installation d'un paquet** (privilégiée) |
| S3c | UID distinct dans l'espace de noms créé par `bwrap` | probablement **sans séparation du point de vue du noyau** pour les fichiers de l'hôte (même UID réel) : à analyser ; apparemment équivalente à S2 déjà mesurée — **impossibilité architecturale probable** pour l'objectif (à confirmer par l'analyse, pas par une mesure) |
| S3d | **environnement jetable distinct de l'hôte** (machine virtuelle, conteneur privilégié dans une VM) où le compte et la règle peuvent être créés sans toucher au système principal | **faisabilité dans un environnement de test indépendant** : étude documentaire seulement ; **non créé dans cette phase** |

Constat sur l'hôte d'essai (lecture seule) : pas de séparation d'identité système réelle disponible à un utilisateur ordinaire sans installation ni compte supplémentaire.

### B.3 Étude documentaire d'un environnement jetable (à faire, sans le créer)
Ce qu'une VM jetable apporterait : compte et règle de privilège créés sans modifier l'hôte, destruction après usage, mêmes mesures. À étudier : outillage disponible sur l'hôte (hyperviseur déjà installé ou non — **non vérifié**), image de base, reproductibilité (script versionné dans BENCH), transfert des clients et du banc sans identifiant, isolation réseau de la VM, fidélité vis-à-vis de l'environnement réel (noyau, `bwrap`, versions) et coût. Aucune installation, aucune création de VM.

### B.4 Mesures (si une variante est autorisée ultérieurement)
Voies et contrôles de F0/F1, plus : permissions des fichiers (lecture, écriture, listage), **visibilité des processus** (`hidepid`), héritage de l'environnement et des descripteurs, communications interprocessus (sockets Unix, mémoire partagée, signaux), capacités légitimes de l'outil (propriété des fichiers du projet entre deux identités), échec fermé (bascule impossible → l'outil ne s'exécute pas sous l'identité du client), surcoût, portabilité (Linux seulement ?), intégration dans MYRMIND (qui lance quoi, avec quels droits, installation sans privilège).

### B.5 Critères et conditions
Les cinq critères du protocole F1b. Résultat attendu : un tableau, pas un choix d'architecture. Aucun compte, paquet, plage UID/GID ni règle de privilège n'est créé par l'agent ; F2 n'est pas exécutée.

### B.6 Décision demandée
Valider l'étude documentaire B.3 (outillage et environnement jetable), sans création.
