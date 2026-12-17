# Inventaire des données internes de MYRMIND

**Règle générale.** Toute donnée interne que MYRMIND crée *dans un projet* passe par le service commun de stockage (`app/storage.mjs`) et ne naît qu'après le consentement de l'utilisateur, posé une seule fois par projet (`vscode/memory.js`). Les données propres à l'utilisateur ou à l'installation (réglages, connexions, clés) ne sont pas dans les projets : elles sont hors périmètre du consentement. Rien d'interne n'est créé dans un dépôt sans cette autorisation ; rien n'est supprimé automatiquement.

Dossier de la mémoire `M` = `<projet>/.myrmind/` (autorisé) ou `~/.local/share/myrmind/projects/<uuid>/` (refus ou « plus tard »). Dernier inventaire : 17 décembre 2026.

## Dans le projet : tout est sous `M`

| Donnée | Emplacement | Persistance | Git / confidentialité | Ancien emplacement et migration |
|---|---|---|---|---|
| Base du Knowledge Engine (connaissances, journal, agents, reprise, métriques) | `M/core.sqlite` | permanente, schéma versionné, migrations sauvegardées | privée, jamais partagée | `.myrmind/core.sqlite` : déjà là ; copie vérifiée si le stockage change |
| Connaissances en Markdown | `M/knowledge/` | export à la demande | **seul dossier partageable** (politique *share*) | — |
| Configuration du projet | `M/config.json`, `M/store.json` | permanente | partageable (*share*), jamais un identifiant | — |
| Sauvegardes, essais, copies de travail | `M/backups/`, `M/runs/`, `M/backup/`, `M/sessions.json` | à durée limitée par l'utilisateur | privées | — |
| Wiki des conversations (anciens modes) et pointeur `current` | `M/wiki/<conv>/`, `M/current` | durée du projet | privé par défaut | `.myrmind/wiki/` : copie vérifiée à la demande (refus) |
| Tickets, specs, état du Hive, leçons, journaux d'actions et d'usage, pièces jointes | `M/scratch/` | durée du projet | privé | `.scratch/` : copié une fois, vérifié, **jamais supprimé** |
| Discussions brutes du forum (fils, états des membres, verrous) | `M/forum/` | durée du projet | **privées par défaut** ; les connaissances utiles passent par le wiki / le Knowledge Engine | `.forum/` : copié une fois, vérifié, jamais supprimé |
| Règles Git propres | `M/.gitignore` | selon la politique choisie | le `.gitignore` du projet n'est jamais modifié | — |

Le wiki est lu et écrit par les agents des anciens modes **par deux opérations de MYRMIND** (`wiki_read`, `wiki_write` du serveur du forum, présentes dans tous les modes) : un nom de page seulement, 20 000 caractères au plus, aucun secret, index et journal tenus par le programme. Les agents n'ont donc besoin d'aucune permission d'écriture hors du projet. Un client natif en Solo (sans outil du forum) n'est pas invité à écrire le wiki quand la mémoire est externe.

## Hors du projet (non concernées par le consentement)

| Donnée | Emplacement | Pourquoi hors du projet |
|---|---|---|
| Registre des projets (décisions, identités UUID) | `~/.local/share/myrmind/projects.json` | choix de l'utilisateur, identité des mémoires |
| Connexions propres aux clients Codex / Claude | `~/.local/share/myrmind/{codex-home,claude-config}`, `~/.local/share/myrmind/clients/<uuid>/` | peuvent contenir une connexion : jamais dans un projet |
| Mémoires à l'extérieur, copies de remplacement | `~/.local/share/myrmind/projects/<uuid>/`, `…/replaced/` | choix de l'utilisateur |
| Réglages, quotas, profils de l'extension, moteur embarqué | stockage global de VS Code (`andrameleck.curia`), `~/.dsh/profiles` | installation |
| Historique et état des conversations | stockage de l'espace de travail de VS Code | propre à VS Code (perdu si VS Code le réinitialise) |
| Clés des fournisseurs | `~/.config/curia/keys.env` (droits 0600) | secrets de l'utilisateur |
| Fichiers temporaires (événements, consignes, schémas) | dossier temporaire du système, droits 0600, durée d'un appel | jetables |

## Ce qui n'est pas géré par ce service

Les fichiers que les agents créent *dans le travail de l'utilisateur* (le code, les documents demandés) : c'est le résultat de la tâche, sous le contrôle de Git et des permissions choisies.

## Limites connues

- Les moteurs lancés à la main, sans l'extension (variable `MYRMIND_STORE` absente), gardent `.forum/` et `.scratch/` dans le projet : ce n'est pas le chemin de l'extension.
- Le moteur d'origine (`dsh`) et ses clients natifs gardent leurs propres journaux dans `~/.dsh`, `~/.codex`, `~/.claude…` selon leur configuration : hors du périmètre de MYRMIND.
- Un projet qui refuse tout stockage dans le dépôt a ses données dans `~/.local/share/myrmind/` : elles ne suivent pas un déplacement du projet sans rattachement (`relink`).
