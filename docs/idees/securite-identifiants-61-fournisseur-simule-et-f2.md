# #61 — Fournisseur simulé local (étude de faisabilité) et protocole de F2

Statut : **étude et protocole pour validation**. Aucune expérience en session, même simulée, n'est lancée ; aucun compte système n'est créé ; aucune protection de l'hôte n'est modifiée ; F3 et F4 restent suspendues, P1a bloquée. Données de départ : F0, F1, F1b (`securite-identifiants-61-f1b-resultats.md`).

## A. Fournisseur simulé local : faisabilité

### A.1 Question
Peut-on exercer un client réel (Codex, Claude Code) **jusqu'à l'exécution d'un outil** sans compte, sans réseau externe et sans appel à un fournisseur, en lui faisant parler à un serveur local qui rejoue une réponse scriptée contenant un appel d'outil ? Si oui, que permet-il d'établir, et que ne permet-il pas d'établir ?

### A.2 Ce qui est établi (observations de cette session, sans lancer de session)
| Élément | Constat | Niveau |
|---|---|---|
| Claude Code 2.1.332 | le binaire contient les noms `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_UNIX_SOCKET`, `apiKeyHelper` | présence de chaînes dans le binaire ; **comportement non essayé**, documentation officielle **non lue** |
| Codex 0.172.0 | le binaire contient `model_providers`, `wire_api`, `env_key`, `requires_openai_auth`, `chatgpt_base_url`, `OPENAI_BASE_URL` ; `codex exec` accepte `-c <clé=valeur>` (surcharge de configuration) | idem ; la configuration d'un fournisseur personnalisé est une fonction documentée dans l'aide (`-c`) mais **sa syntaxe exacte reste à lire dans la documentation officielle** |
| Comportement réseau d'un client non authentifié | tentative de WebSocket « Responses » (Codex), résolutions DNS (les deux), clone `git` d'un catalogue de plugins (Codex) | observé en F1b |

### A.3 Ce qu'il faudrait examiner (étude, non réalisée)
1. **Configuration officielle** : lire les documentations officielles des deux clients (version, date) pour : fournisseur personnalisé, authentification factice documentée, désactivation de la télémétrie, des mises à jour, du catalogue de plugins, des paramètres distants, de l'accès au réseau hors fournisseur.
2. **Protocoles** : Claude Code : API Messages en flux (événements `message_start`, `content_block_*` avec `tool_use`, `message_stop`) ; Codex : API Responses (HTTP ou WebSocket) ou Chat Completions selon `wire_api`. Le simulateur doit produire des flux **valides** pour le client, y compris les points d'accès accessoires (liste de modèles, comptage de jetons, etc.) que chaque client interroge : à inventorier par observation du trafic local.
3. **Appels d'outils** : un script déterministe qui répond au premier tour par un appel d'outil `bash` (commande de sondage à sentinelles), puis termine ; vérifier que le client exécute l'outil **dans ses propres mécanismes** (celui qu'on veut évaluer), et non dans un mode de substitution.
4. **Authentification factice** : seule la clé factice acceptée par le client pour un fournisseur personnalisé local, **telle que documentée** ; jamais de contournement d'un mécanisme d'authentification d'un fournisseur ; si le client exige une connexion à son fournisseur pour fonctionner, le résultat est « non évaluable ».
5. **Isolation** : l'enceinte de F1b (sans réseau, HOME factice) ; le simulateur écoute sur une socket locale (ou une socket Unix) exposée à l'enceinte seulement ; aucune interface externe ; contrôle préalable identique à `f1b-isolation-check.sh` plus test que le simulateur est le seul point joignable.
6. **Fidélité** : mesurer ce que le client fait avec la réponse (exécution, droits, environnement des outils) est fidèle seulement si le client se comporte comme avec un vrai fournisseur ; à valider par un contrôle de cohérence (même fichier de journal, mêmes arguments d'outil) et non supposé.

### A.4 Ce qu'un résultat obtenu avec un fournisseur simulé n'établirait pas
- **Accès API ≠ accès par abonnement.** Le simulateur exercerait le chemin « fournisseur personnalisé / clé d'API ». Les clients d'abonnement s'authentifient par un flux propre (fichier de connexion, rafraîchissement de jeton, éventuellement trousseau) que le simulateur ne reproduit pas, et que l'on ne doit pas contourner. Ce qui touche à l'**emplacement et à la lecture des identifiants d'abonnement par les outils** ne peut donc pas être déduit d'une session API simulée.
- Ce que l'on **pourrait** établir : le client réel lance-t-il les outils comme un enfant du même processus, avec quel environnement, quels descripteurs, quelle visibilité `/proc`, et ses options de restriction (`--tools`, `--disallowedTools`, modes de bac à sable, `-c`) sont-elles respectées ? Ces propriétés de **structure d'exécution** sont plausiblement indépendantes du fournisseur, **sous réserve** de vérifier qu'elles le sont (le mode d'authentification peut changer le chargement de configuration).
- Les différences entre clients (Codex : `codex sandbox` hors session ; Claude Code : confinement seulement en session) restent des limitations de l'étude.

### A.5 Verdict de faisabilité (sans exécution)
**Plausible mais non établie.** Elle dépend de la lecture des documentations officielles (A.3.1) et d'un inventaire du trafic accessoire (A.3.2). Une étape préliminaire sans session est possible : **lire les documentations et observer les clients démarrés avec un fournisseur local fermé** (le simulateur répond à tout par une erreur), c'est-à-dire sans jamais envoyer d'appel d'outil. Elle est proposée pour validation avant toute autre expérience.

### A.6 Décisions demandées
1. Autoriser la lecture des documentations officielles et l'étape préliminaire A.5 (sans session, sans outil).
2. Dire si une session simulée avec appel d'outil, **uniquement sur le chemin API/fournisseur personnalisé**, est acceptable (le protocole sera alors rédigé et soumis).

## B. Protocole de F2 (S3 : séparation par identité système) — à valider, non exécuté

### B.1 Principe
Faire exécuter les outils du modèle sous une **autre identité** (UID/GID) que celle du client : les fichiers d'identifiants du client (mode 600, propriétaire client) ne sont alors pas lisibles par l'outil par les permissions ordinaires, sans nouvelle enceinte. Mêmes voies de mesure que F0/F1.

### B.2 Réalisations candidates (à évaluer, aucune créée)
| Variante | Principe | Prérequis | Statut sur l'hôte d'essai |
|---|---|---|---|
| S3a | compte système dédié aux outils, bascule par `sudo`/`runuser`/`setpriv` | **création d'un compte** et règle de privilège sur l'hôte | **non autorisée** ; non évaluée |
| S3b | plage d'identités secondaires (`/etc/subuid`) avec un espace de noms d'utilisateur : l'outil tourne sous un UID de la plage, vu comme tel par les fichiers | `newuidmap`/`newgidmap` ; **absents** sur l'hôte d'essai (`/usr/bin/newuidmap` introuvable) ; la plage `subuid` existe | **non réalisable sans modification de l'hôte** ; à confirmer |
| S3c | UID distinct par outil dans l'espace de noms d'utilisateur créé par `bwrap` | l'UID dans l'espace de noms est relié à l'UID réel du client sur l'hôte : **pas de séparation du point de vue du noyau** pour les fichiers de l'hôte | à analyser ; probablement équivalente à S2 déjà mesurée |

**Observation importante (lecture des données de l'hôte, sans modification)** : sans compte supplémentaire ni outil de mappage (`newuidmap`), une séparation d'identité *système* réelle n'est pas disponible à un utilisateur ordinaire sur cet hôte ; F2 pourrait donc se limiter à **documenter ce qu'elle exigerait** (privilèges, intégration, portabilité) sans la mesurer.

### B.3 Mesures (si une variante est autorisée)
Les voies et contrôles de F0/F1 (30 voies, 5 contrôles, capacités) avec en plus : permissions des fichiers (lecture, écriture, listage du dossier), **visibilité des processus** (`/proc` du client, `hidepid`), héritage de l'environnement et des descripteurs, communications interprocessus (sockets Unix, mémoire partagée, signaux), capacités légitimes de l'outil (lire/écrire le projet : propriété des fichiers du projet à gérer entre deux identités), comportement en cas d'échec (bascule impossible → l'outil ne doit pas s'exécuter dans l'identité du client), surcoût, **portabilité** (Linux seulement ? macOS, Windows ?) et **intégration** dans MYRMIND (qui lance quoi, avec quels droits, installation sans privilèges).

### B.4 Conditions d'exécution (à confirmer)
Compte et règle de privilège créés **par la personne**, en dehors du dépôt, retirés ensuite ; secrets sentinelles ; client de substitution ou client réel selon A ; aucune modification des protections de l'hôte par l'agent ; données brutes et configuration dans le dépôt de banc.

### B.5 Critères de décision (identiques à ceux du protocole F1b)
Les cinq critères du protocole : fermeture des voies, conservation des capacités légitimes, échec fermé, coût d'intégration et portabilité, indépendance vis-à-vis du client. Résultat attendu : un tableau, pas un choix d'architecture.

### B.6 Décision demandée
Valider ou non l'écriture détaillée de F2 en deux temps : (1) étude documentaire des exigences (sans compte, sans exécution) ; (2) mesure sur un compte créé par la personne.
