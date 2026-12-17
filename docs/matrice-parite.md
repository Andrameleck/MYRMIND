# Matrice de parité : ancienne extension → socle unique

Établie le 17 décembre 2026, avant tout retrait. Ancienne architecture récupérable : tag `restore/legacy-architecture-2026-12-17`. Statut : **◻** à faire · **◐** service fait, interface à raccorder · **✔** transféré et testé · **Δ** divergence documentée. Cette matrice est mise à jour à chaque commit de transfert ; **aucun retrait avant que toutes les lignes soient ✔ ou Δ**.

## Fonctions utilisateur

| # | Fonction de l'ancienne extension | Où elle vit aujourd'hui | Cible dans le socle unique | Statut |
|---|---|---|---|---|
| 1 | Quatre modes (Solo, Delegation, Team, Hive) | `forum/`, `dsh/`, `lib/config.js` | `strategies/` | ✔ moteur et tests ; essais réels : Solo managed seulement (autres modes et modalités testés avec modèles de substitution) |
| 2 | Connaissances, wiki de conversation | `.myrmind/wiki` + outils du forum | Knowledge Engine, `wiki_read/write` | ✔ (outils `wiki_read/wiki_write` du forum retirés : le wiki est l'export du Knowledge Engine ; **Δ** : pas d'écriture libre de pages par les agents) |
| 3 | Pièces jointes, images, glisser-déposer | `session.js` `saveAttachments` | `app/attachments.mjs` → mémoire `scratch/attachments`, jointes au contexte de la mission (images par les clients qui les lisent) | ✔ service, branchement (bouton, glisser-déposer, coller), tests de bout en bout par le processus du moteur ; images nommées mais lues seulement par un client natif (**Δ**) |
| 4 | Compétences (Skills) | `lib/skills.js` (`~/.config/curia/skills`, `vendor/mattpocock-skills`) | `app/skills.mjs` : mêmes dossiers ; catalogue dans chaque appel de l'adaptateur commun (donc des **quatre modes**), texte demandé comme un fichier (`skill:<nom>`), liens vers les clients à outils | ✔ service, adaptateur commun (quatre modes, toutes modalités : catalogue **sélectif** (6 au plus, seulement ceux dont le nom ou l'objet recoupe la demande, rien sinon) + lecture `skill:<nom>`), gestion dans Réglages, tests ; **Δ** : plus de liens dans les comptes des clients (le texte passe par le prompt) |
| 5 | Conversation de suite | `session.js` (fil de messages) | conversation = suite de missions liées partageant la mémoire du projet ; « suite » = nouvelle mission avec le contexte de la précédente | ✔ service, branchement (suite d'une conversation = nouvelle mission avec rappel court), tests |
| 6 | Steer en cours de mission | `plugins/dsh-steer`, `steerFile` | message de l'utilisateur à une mission en cours (commande `message.send` du socle), pris en compte au prochain appel | ✔ service (message de l'utilisateur à l'agent responsable, lu au prochain contexte), champ d'envoi pendant une mission, tests ; refus sur mission terminée |
| 7 | Historique des conversations (liste, reprise, suppression) | `workspaceState.history` | registre des conversations dans la mémoire du projet (liste, reprise, archivage, suppression de l'index, pas de la connaissance) ; import de l'ancien historique | ✔ liste, ouverture, renommage, archivage, suppression de l'entrée seule, import de l'ancien historique (lecture seule), tests |
| 8 | Fournisseurs et modèles en interface | `config/providers.json`, `lib/config.js` | `app/userconfig.mjs` (fichier utilisateur) → accès du socle ; panneau Configuration | ✔ formulaire fournisseurs/modèles dans Réglages, validation, migration automatique non destructive, tests |
| 9 | Clés API sécurisées | `~/.config/curia/keys.env` (0600) | `app/keys.mjs` : même fichier, jamais dans un projet, jamais renvoyées à l'interface | ✔ saisie dans le formulaire (champ mot de passe), stockage `keys.env` 0600, jamais renvoyée à la vue, tests |
| 10 | Quotas d'abonnement | `lib/quota.js`, `config/quotas.json` | `app/quota.mjs` (Codex, Claude), sans appel cognitif | ✔ lecture Codex/Claude sans appel cognitif, affichage dans Réglages, tests avec clients de substitution ; non revérifié depuis la vue dans VS Code |
| 11 | Profils d'agents (rôles, grades, efforts, forces/faiblesses de modèle) | `forum/roles.json`, `models[].strengths…` | `app/profiles.mjs` : profils utilisateur + rôles par défaut, lus par les stratégies | ✔ rôles par défaut + profils de l'utilisateur (validation, pas de droit ni de modèle), donnés aux agents qui planifient, édition dans Réglages, tests ; **Δ** : les grades/efforts par agent de l'ancien moteur n'existent plus (le routage du socle choisit le modèle) |
| 12 | Niveaux de permissions (`project`, `auto`, `full`) | `lib/config.js` PERMISSIONS | correspondance restrictive vers les modalités (voir ci-dessous) | ✔ correspondance restrictive, sélecteur sous la zone de saisie, **confirmation à chaque élargissement**, tests ; **Δ** documenté plus bas |
| 13 | Export PDF/HTML du wiki | `vscode/wikiexport.js` | conservé, branché sur le wiki de la mémoire (en dernier) | ✔ `vscode/wikiexport.js` conservé, branché sur l'export du Knowledge Engine (bouton « Export as PDF ») ; non exercé dans VS Code |
| 14 | Vue principale « Orchestrator », identité visuelle | `media/main.js`, `main.css`, `index.html` | interface unifiée : ergonomie et style de l'ancienne vue, données du nouveau socle | ✔ vue unique (barre de marque, composeur, historique, détails de mission, mémoire, réglages), styles de l'ancienne vue ; **non vérifiée visuellement dans VS Code** (essai à faire) |
| 15 | Installation assistée (Node, clients, fournisseurs détectés) | `setup.js`, `lib/detect.js` | détection de Node ≥ 22.13, Codex, Claude ; plus d'installation de `dsh` | ✔ détection de Node ≥ 22.13 (message dans la vue), clients Codex/Claude (état dans Réglages) ; plus d'installation de `dsh` |
| 16 | Commande `MYRMIND: Open`, vue latérale, notifications | `extension.js` | commande unique, sans `newCore` ni commande expérimentale | ✔ commande unique `MYRMIND: Open`, vue latérale ; `curia.experimental.*` renommés `curia.*` (anciens noms encore lus), plus de `newCore` |
| 17 | Consommation, tableau d'actions, copie | `usage.jsonl`, `actions.jsonl` | grand livre de la mission (déjà) + onglet Stats | ✔ onglet « Resources » (grand livre de la mission, mesures par source) ; **Δ** : le grand livre par appel remplace `actions.jsonl` (heure, entrée, cache, sortie, coût, durée ; bouton « Copy the table ») |
| 18 | Politique de l'orchestrateur (texte libre) | `dsh/orchestrator.md` | politique cognitive du projet (`config.json`), consignes des stratégies | ✔ champ « Instructions for the agents » (≤ 6000 car.) donné aux agents qui planifient, sans effet sur droits ni budget ; case « minimal code » ; **Δ** : l'ancien texte par défaut (outils `agent_*`/`forum_*` de dsh) n'a pas de sens ici et n'est pas repris ; `dsh/orchestrator.md` reste sur disque |

## Données à migrer (non destructif, vérifié)

| Donnée | Source | Cible | Règle |
|---|---|---|---|
| Fournisseurs, modèles, moyens d'accès | `config/providers.json` (dépôt) ou `engine/config/providers.json` (stockage de VS Code) | `~/.config/curia/config.json` | copie ; l'ancien fichier n'est jamais modifié ni supprimé ; **une connexion « habituelle » (`~/.codex`, `~/.claude`) n'est pas reprise sans accord explicite** |
| Clés API | `~/.config/curia/keys.env` | même fichier | inchangé ; jamais copiées ailleurs |
| Compétences de l'utilisateur | `~/.config/curia/skills/` | même dossier | inchangé |
| Historique des conversations | `workspaceState` de VS Code | registre du projet | copie, ancien historique conservé |
| Wiki, forum, scratch | `.myrmind/wiki`, `.forum`, `.scratch` | `<mémoire>/wiki|forum|scratch` | déjà fait (copie vérifiée, rien supprimé) |
| Autorisations de stockage | `~/.local/share/myrmind/projects.json` | inchangé | déjà fait |
| Préférences (permissions, effort, mode) | `providers.json` (`orchestrator`, `permissions`) | `config.json` utilisateur | copie |

## Permissions : correspondance (restrictive)

| Ancien niveau | Ce qu'il permettait | Nouvelle politique | Divergence |
|---|---|---|---|
| `project` (« Project only ») | les agents modifient les fichiers du projet, sans exécuter de commande hors périmètre | modalité **managed** seule (le modèle propose, MYRMIND écrit et teste dans le bac à sable) | **plus strict** : plus d'outils du client ; les tests sont lancés par MYRMIND |
| `auto` (« Approve for me ») | le client approuve lui-même ses actions courantes | **managed** et **hybrid** (le client explore avec ses outils dans une copie privée ; MYRMIND applique) | **plus strict** : tout reste dans une copie, un changement hors périmètre est mis en quarantaine |
| `full` (« Full access ») | aucun bac à sable, accès complet | **managed**, **hybrid** et **native** (le client agit librement mais dans une copie privée, diff relu avant application) | **plus strict** : jamais d'accès au vrai projet ni à `.myrmind/` ni aux identifiants |

Règle générale : l'absence de niveau, un niveau inconnu ou une configuration non reproductible donnent `managed` seul. Rien n'est élargi silencieusement ; une divergence est signalée à l'utilisateur dans l'interface.

## Limites connues de la parité (à lever ou à documenter)

- Le backend `openai` du socle parle le protocole `chat/completions` ; les protocoles `anthropic-messages`, `google-generative-ai` et `openai-responses` des anciens fournisseurs API ne sont pas encore pris en charge : à signaler à la migration (les fournisseurs concernés sont conservés dans la configuration, désactivés).
- Les anciens accès Codex/Claude sur la connexion habituelle sont désactivés tant que l'utilisateur ne les autorise pas.

## Écarts assumés à la parité (décidés, pas subis)

- **Relais d'un compte épuisé** : l'ancien relais automatique (qui choisissait lui-même un remplaçant, y compris payant) n'est pas repris. À la place, une limite atteinte marque l'accès comme épuisé ; **le routage** peut alors choisir un autre accès **déjà déclaré par l'utilisateur** et admissible (mêmes modalités et permissions), sauf politique `fixed` (aucun repli) ou accès unique : la mission s'arrête alors avec la raison. Le choix est journalisé (`routing.record`) et affiché. Testé (`test-mission`).
- **Outils du forum** (`forum_*`, `agent_*`) et ruche en outils MCP : remplacés par les stratégies et les commandes du cœur ; la couverture est celle des tests du cœur (hive-core, team-core, organisation, sim).
- **`scripts/import-zoo.js`** (fusion d'un export de fournisseurs dans `config/providers.json`) : retiré avec ce fichier ; la saisie se fait dans Réglages.
- **Session perdue** : reprise une fois avec tout le prompt (comportement de l'ancien moteur conservé, testé).
- Ce qui n'a **pas** été vérifié : l'affichage réel de la vue dans VS Code (seul un faux `vscode` l'exerce), le glisser-déposer depuis l'explorateur, l'export PDF réel, la lecture des quotas depuis la vue.
- **Politique d'orchestration** : les règles utiles de l'ancienne politique qui ont un sens sans dsh sont reprises dans le prompt de chaque appel (langue de la demande, s'arrêter quand l'objectif est atteint, ne pas redemander ce qui est vérifié, ne pas poser de question dont la réponse est dans le projet, hypothèses en une ligne). Le reste est assuré par le code des stratégies (modèle choisi par le routage selon coût et qualité, tâches parallèles sans fichier commun, contrat/critère de fin, vérification indépendante). Non repris : la proposition d'équipe soumise à approbation avant lancement (c'était une fonction de l'ancien orchestrateur ; une nouvelle fonction ne s'ajoute pas ici).
