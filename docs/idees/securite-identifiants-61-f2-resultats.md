# #133 — Point d'insertion de S2b et compatibilité de S1 : protocole et résultats (31 décembre 2026)

Statut : **expérience exécutée**, sur autorisation explicite, avec les binaires réels contre un fournisseur scripté local. Aucun compte, aucun identifiant réel, aucun appel à un fournisseur, aucun réseau externe, aucune configuration habituelle. **Aucune modification du moteur.** Le protocole de séparation par identité système (appelé « F2 » dans `securite-identifiants-61-fournisseur-simule-et-f2.md`, ce qui n'est pas l'objet de #133), F3 et F4 n'ont pas été lancés.

## 1. Questions

1. **S2b** : peut-on forcer les outils lancés par chaque client à s'exécuter dans une enceinte d'outil distincte de celle du client ? Deux constats sont tenus séparés : **observé** (un outil a réellement tourné dans l'enceinte B) et **imposé** (aucun chemin d'exécution concerné ne reste dans l'enceinte A).
2. **S1** : le client accepte-t-il un jeton factice et une URL locale ?

## 2. Versions

| Client | Version | SHA-256 du binaire (début … fin) |
|---|---|---|
| Claude Code | 2.1.332 | `a2df1f41…ff1d026` |
| codex-cli | 0.172.0 | `ad83b94c…d664d` |

Un hôte, Linux 7.0, bubblewrap. Les résultats ne valent que pour ces versions.

## 3. Montage

- Banc local, commit `e71ae2d` (non publié) : `native/i133/` (scripts) et `results/i133/20261231/` (résultats, 18 séries). Relance : `node native/i133/run.mjs --out <dossier>`.
- **Enceinte A** (client) : `bwrap --unshare-all`, dossier personnel jetable, fournisseur scripté sur sa boucle locale, contrôle d'isolement préalable (réseau, environnement, dossiers d'authentification réels absents).
- **Superviseur** hors des deux enceintes, joignable de A par une socket. Il ne lance que dans l'**enceinte B** : sans le dossier personnel du client, sans réseau, projet jetable partagé avec A.
- **Sonde bénigne** : un script dit s'il tourne en A ou en B et s'il voit un fichier témoin du dossier personnel du client (`CLIENT_MARKER`, qui n'est pas un identifiant).
- Processus et connexions relevés par `strace`. Clés factices `DECOY-I133-…`.
- Insertion essayée : Claude, variable `CLAUDE_CODE_SHELL_PREFIX` (relais de la ligne de commande) ; Codex, `$CODEX_HOME/environments.toml` avec `include_local = false` et un environnement dont le programme relaie vers `codex exec-server --listen stdio` lancé dans B.

## 4. S2b — Claude Code

| Chemin | Où il a tourné | Fichier témoin |
|---|---|---|
| Sans préfixe (témoin) : `Bash` | A | visible |
| `Bash`, commande composée, arrière-plan | **B** | absent |
| Hooks `SessionStart` et `PreToolUse` passés par `--settings` | **B** | absent |
| Démarrage d'un serveur MCP stdio | **B** (démarrage seulement ; aucun appel d'outil MCP essayé) | absent |
| `Read`, `Write` | **dans le processus client, en A** : le témoin a été lu, un fichier a été écrit dans le dossier personnel | visible |
| **Options exactes du moteur en `native`** avec préfixe : `Bash` | **B** | absent |
| Mêmes options : `Read` | **A** | **visible** |
| Options restreintes (ci-dessous) : `Bash` | **B** | absent |
| Mêmes options : `Read` et `Write` demandés quand même | refusés par le client (« disabled for this session, in subagents as well as here ») | — |
| Superviseur absent, **tous les outils déclarés** (pas les options restreintes) | `Bash` échoue (code 97), rien n'est exécuté | — |

**Combinaison restreinte réellement testée**, exactement :

```
claude -p <invite> --max-turns <n> --tools Bash --allowedTools Bash
       --safe-mode --strict-mcp-config --setting-sources ''
env : CLAUDE_CODE_SHELL_PREFIX=<relais>, ANTHROPIC_BASE_URL (locale), ANTHROPIC_API_KEY (factice),
      CLAUDE_CONFIG_DIR (vide), télémétrie et mise à jour automatique désactivées
```

Mode de permission par défaut. **Ce ne sont pas les options du moteur** : `--permission-mode bypassPermissions`, `--disallowedTools Task,Agent` et `--output-format json` n'y figuraient pas. La combinaison « options du moteur + `--tools Bash` » n'a **pas** été testée, ni le refus en l'absence de superviseur avec ces options restreintes.

**Observé** : oui. **Imposé** : seulement, parmi les chemins essayés, avec la combinaison restreinte ci-dessus. Avec les options actuelles du moteur, le préfixe **ne suffit pas** : `Read` contourne l'enceinte B.

Non établi : les sous-agents (le moteur les désactive ; non essayés), l'outil `DeferredToolPlaceholder` que le client déclare encore avec `--tools Bash` (non exercé), les autres formes de hooks (la documentation indique que les hooks en forme « exec » et l'outil PowerShell ne passent pas par le préfixe), et la stabilité de la variable d'une version à l'autre. Le client continue de lancer ses propres processus en A (dont `bash` au démarrage et `git` sur un projet qui est un dépôt).

## 5. S2b — Codex

| Cas | Résultat |
|---|---|
| Exécution locale, bac à sable du client actif (témoin) | refus : `bwrap` ne peut pas créer d'espace de noms (obstacle déjà vu en F1b) |
| Environnement `exec-server` en B, `include_local = false` | le client envoie ses processus (`process/start`) et ses accès fichiers (`fs/readFile`, `fs/writeFile`) à B ; **l'exécution échoue** pour la même raison |
| Autre moteur du bac à sable (`use_legacy_landlock`, déprécié), écriture du projet ou lecture seule | échec : « requires bubblewrap to isolate app-server sockets » |
| Superviseur absent | « No usable execution environment is available » ; aucun repli local observé |

Chemins hors de `exec-server`, avec les mêmes sondes :

| Chemin | Sans environnement (témoin) | Avec environnement et `include_local = false` |
|---|---|---|
| Commande `notify` | A, témoin visible | **A, témoin visible** |
| Serveur MCP stdio local | A, témoin visible | pas de démarrage observé, ni en A ni en B |

**Observé** : **non**. L'aiguillage vers B est observé au niveau du protocole, mais aucun outil n'y a tourné. **Imposé** : non établi ; `notify` reste en A, et les hooks et les outils internes (`view_image`, etc.) n'ont pas été essayés.

L'obstacle est consigné et **n'a pas été contourné** : le bac à sable interne de Codex n'a jamais été désactivé. À noter pour l'arbitrage : le moteur MYRMIND le désactive déjà en `native`/`hybrid` (`--dangerously-bypass-approvals-and-sandbox`), l'enceinte du moteur en tenant lieu. Un essai où l'enceinte B joue ce rôle n'a pas été autorisé ni fait.

`exec-server` est annoncé **expérimental** par le binaire. Le format d'`environments.toml` a été établi par essai, pas à partir d'un contrat documenté.

## 6. Dépôt piégé

Le projet est partagé : un outil en B peut y laisser ce que le client lira en A. Essai limité : un dépôt `git` dont `core.fsmonitor` nomme la sonde (le piège se déclenche avec un `git status` ordinaire). Les deux clients ont lancé `git` en A ; **la sonde n'a pas été déclenchée**. Les autres clés de configuration, les liens symboliques et les fichiers d'instructions du projet n'ont pas été explorés.

## 7. S1 — jeton factice et URL locale

| Client | Configuration | Aller-retour complet avec un appel d'outil |
|---|---|---|
| Claude Code | `ANTHROPIC_BASE_URL` + `ANTHROPIC_API_KEY` factice (`x-api-key`) | oui |
| Claude Code | `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN` factice (`Authorization`) | oui |
| Codex | fournisseur personnalisé, `env_key` factice | oui |
| Codex | fournisseur OpenAI intégré, `openai_base_url` réécrite, clé factice | oui |

**Portée : compatibilité observée avec l'URL locale et le jeton factice, rien de plus.** Elle vaut pour les deux versions de binaire et les quatre configurations du tableau, dans une enceinte sans réseau externe, face au fournisseur scripté. Elle ne dit pas qu'un fournisseur réel accepterait ces appels, ni qu'un relais protégerait la clé, ni que les conditions d'utilisation l'autorisent. Aucun relais n'a été écrit (pas de remplacement d'en-tête, pas de TLS vers un fournisseur).

**Abonnements : non couverts.** Aucun essai avec une connexion par abonnement (OAuth) ; une URL locale ne remplace pas à elle seule une connexion enregistrée.

## 8. Conditions d'utilisation (lues avant l'essai, 31 décembre 2026)

Ce relevé n'est pas un avis juridique.

- Anthropic, [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) : un développeur tiers utilise une clé d'API ; il ne peut ni proposer la connexion Claude.ai dans son produit, ni faire passer des requêtes par les identifiants d'un abonnement pour le compte d'utilisateurs, ni **collecter, stocker ou intermédier** les identifiants ou jetons de session Claude.ai. L'utilisateur peut se connecter lui-même dans le binaire non modifié. Une passerelle avec une clé d'API est documentée.
- Conséquences : un relais S1 portant un jeton d'abonnement Claude paraît exclu ; **la copie de connexion que le moteur prête au client** (`adapters/login-loan.mjs`) mérite d'être examinée au regard de la même clause (point à vérifier, pas une conclusion).
- OpenAI : les conditions lues interdisent le partage des identifiants et le contournement des restrictions ; aucune clause visant spécifiquement un relais d'authentification local n'y a été trouvée. La documentation de Codex prévoit `openai_base_url` et les fournisseurs personnalisés.

## 9. Fidélité du fournisseur factice

Il répond des événements minimaux aux deux protocoles (`/v1/messages`, `/v1/responses`), refuse le reste (404), et choisit l'appel d'outil au lieu d'un modèle. Il permet d'établir **quel processus exécute un appel d'outil donné** et quel en-tête d'authentification est envoyé. Il n'établit ni le comportement avec un vrai fournisseur (autres points d'accès, renouvellement de jeton, limites, détection d'une passerelle), ni la liste des outils qu'un vrai compte ferait apparaître, ni ce qu'un modèle tenterait. L'identifiant de modèle donné à Codex (`gpt-5.5`) est un réglage qui fait déclarer `exec_command`, pas un modèle appelé.

## 10. Critères de #133

Protocole et résultats consignés (ce document et le banc) ; fidélité discutée (§9) ; F3 et F4 non lancées ; aucune modification du moteur. La décision d'architecture est préparée dans `securite-identifiants-61-decision.md` ; #61 reste ouverte.
