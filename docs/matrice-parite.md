# Matrice de parité : ancienne extension → socle unique

Établie le 17 décembre 2026, avant tout retrait. Ancienne architecture récupérable : tag `restore/legacy-architecture-2026-12-17`. Statut : **◻** à faire · **◐** service fait, interface à raccorder · **✔** transféré et testé · **Δ** divergence documentée. Cette matrice est mise à jour à chaque commit de transfert ; **aucun retrait avant que toutes les lignes soient ✔ ou Δ**.

## Fonctions utilisateur

| # | Fonction de l'ancienne extension | Où elle vit aujourd'hui | Cible dans le socle unique | Statut |
|---|---|---|---|---|
| 1 | Quatre modes (Solo, Delegation, Team, Hive) | `forum/`, `dsh/`, `lib/config.js` | `strategies/` | ✔ moteur (essai réel : Solo managed seulement) |
| 2 | Connaissances, wiki de conversation | `.myrmind/wiki` + outils du forum | Knowledge Engine, `wiki_read/write` | ✔ |
| 3 | Pièces jointes, images, glisser-déposer | `session.js` `saveAttachments` | `app/attachments.mjs` → mémoire `scratch/attachments`, jointes au contexte de la mission (images par les clients qui les lisent) | ◐ service `app/attachments.mjs` et tests (texte cité comme donnée ; images/binaires nommés, lus seulement par un client natif) ; glisser-déposer à brancher dans le panneau |
| 4 | Compétences (Skills) | `lib/skills.js` (`~/.config/curia/skills`, `vendor/mattpocock-skills`) | `app/skills.mjs` : mêmes dossiers ; catalogue dans chaque appel de l'adaptateur commun (donc des **quatre modes**), texte demandé comme un fichier (`skill:<nom>`), liens vers les clients à outils | ◐ service, adaptateur et tests ; gestion dans le panneau à raccorder |
| 5 | Conversation de suite | `session.js` (fil de messages) | conversation = suite de missions liées partageant la mémoire du projet ; « suite » = nouvelle mission avec le contexte de la précédente | ◐ service `app/conversations.mjs` et tests ; branchement au panneau à faire |
| 6 | Steer en cours de mission | `plugins/dsh-steer`, `steerFile` | message de l'utilisateur à une mission en cours (commande `message.send` du socle), pris en compte au prochain appel | ◐ service `app/conversations.mjs` et tests ; branchement au panneau à faire |
| 7 | Historique des conversations (liste, reprise, suppression) | `workspaceState.history` | registre des conversations dans la mémoire du projet (liste, reprise, archivage, suppression de l'index, pas de la connaissance) ; import de l'ancien historique | ◐ service `app/conversations.mjs` et tests ; branchement au panneau à faire |
| 8 | Fournisseurs et modèles en interface | `config/providers.json`, `lib/config.js` | `app/userconfig.mjs` (fichier utilisateur) → accès du socle ; panneau Configuration | ◐ service, validation, migration et tests ; formulaire du panneau à raccorder |
| 9 | Clés API sécurisées | `~/.config/curia/keys.env` (0600) | `app/keys.mjs` : même fichier, jamais dans un projet, jamais renvoyées à l'interface | ◐ service + tests (`test-userconfig`) ; saisie dans le panneau à raccorder |
| 10 | Quotas d'abonnement | `lib/quota.js`, `config/quotas.json` | `app/quota.mjs` (Codex, Claude), sans appel cognitif | ◐ service et tests (clients de substitution, aucun chemin de connexion renvoyé) ; affichage à raccorder |
| 11 | Profils d'agents (rôles, grades, efforts, forces/faiblesses de modèle) | `forum/roles.json`, `models[].strengths…` | `app/profiles.mjs` : profils utilisateur + rôles par défaut, lus par les stratégies | ◐ service `app/profiles.mjs` (rôles par défaut dans `app/roles.json` + profils de l'utilisateur, validés, sans droit ni modèle), feuille donnée aux agents qui planifient ; édition dans le panneau à brancher |
| 12 | Niveaux de permissions (`project`, `auto`, `full`) | `lib/config.js` PERMISSIONS | correspondance restrictive vers les modalités (voir ci-dessous) | ◐ correspondance et tests (`modalitiesOf`, connexion habituelle jamais offerte sans accord) ; sélecteur à raccorder |
| 13 | Export PDF/HTML du wiki | `vscode/wikiexport.js` | conservé, branché sur le wiki de la mémoire (en dernier) | ◻ |
| 14 | Vue principale « Orchestrator », identité visuelle | `media/main.js`, `main.css`, `index.html` | interface unifiée : ergonomie et style de l'ancienne vue, données du nouveau socle | ◻ |
| 15 | Installation assistée (Node, clients, fournisseurs détectés) | `setup.js`, `lib/detect.js` | détection de Node ≥ 22.13, Codex, Claude ; plus d'installation de `dsh` | ◻ |
| 16 | Commande `MYRMIND: Open`, vue latérale, notifications | `extension.js` | commande unique, sans `newCore` ni commande expérimentale | ◻ |
| 17 | Consommation, tableau d'actions, copie | `usage.jsonl`, `actions.jsonl` | grand livre de la mission (déjà) + onglet Stats | ◐ |
| 18 | Politique de l'orchestrateur (texte libre) | `dsh/orchestrator.md` | politique cognitive du projet (`config.json`), consignes des stratégies | ◻ |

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
