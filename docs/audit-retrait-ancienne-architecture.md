# Audit avant le retrait de l'ancienne architecture

Établi le 17 décembre 2026. **Aucune suppression n'a été faite.** Point de restauration créé : tag Git annoté `restore/legacy-architecture-2026-12-17` (commit `874d4c3`) ; `git checkout restore/legacy-architecture-2026-12-17` retrouve l'ancienne architecture intacte.

## 1. Ce qui est « ancien » et ce qui est « nouveau » (lignes suivies par Git)

| Ensemble | Fichiers | Lignes | Rôle |
|---|---|---|---|
| **Nouveau socle** : `core/` `strategies/` `adapters/` `app/` `sim/` | 58 | 5 280 | moteur déterministe, quatre modes, routeur, registre, modalités, stockage, mémoire |
| Panneau du nouveau socle : `vscode/experimental.js`, `memory.js`, `media/mission.html` | 3 | 500 | missions, agents, connaissances, ressources, configuration |
| **Ancien moteur** : `forum/` (serveur MCP, Hive, rôles), `lib/` (config, dsh, quotas, compétences, efforts, clés, zoo), `plugins/` (4 greffons du moteur `dsh`), `dsh/` (consignes des modes), `config/` | 46 | 3 811 | Solo / Delegation / Team / Hive d'origine, orchestrés par le moteur externe `dsh` (867 Mo hors dépôt, `upstream/`) |
| **Ancienne extension** : `vscode/extension.js`, `session.js`, `solo.js`, `setup.js`, `wikiexport.js`, `media/main.js` `main.css` `index.html` | 8 | 3 116 | vue principale « Orchestrator » (conversation), historique, installation de `dsh`, export du wiki |
| Tests du nouveau socle / de l'ancien moteur | — | ≈ 2 500 / ≈ 700 | `test-hive.mjs`, `test-solo.mjs`, `test-limits.mjs`, `test-extension.mjs`, `test-memory-modes.mjs` (partiel) touchent l'ancien |
| Paquet VSIX | 210 fichiers | 706 Ko | embarque une copie du moteur (`engine/`, 186 fichiers, 2 Mo) |

Ordre de grandeur du retrait : **≈ 7 000 lignes** (ancien moteur + ancienne extension) pour ≈ 800 lignes de ponts à écrire ; le VSIX perdrait la copie du moteur.

## 2. Ce que fait l'ancienne extension et ce que le nouveau socle fait déjà

Legende : **✔** équivalent présent et testé · **◐** partiel · **✘** absent.

| Fonction de l'ancienne vue principale | Équivalent actuel | État |
|---|---|---|
| Quatre modes (Solo, Delegation, Team, Hive) | `strategies/` (mêmes quatre modes, directives, décisions cognitives) | ✔ (modèles réels : un seul essai, Solo managed) |
| Moteur d'exécution des agents | modalités managed / native / hybrid, bac à sable, backends Codex, Claude, OpenAI-compatible | ✔ |
| Connaissances, wiki de conversation | Knowledge Engine, export/import Markdown, mémoire du projet | ✔ (onglet Knowledge) |
| Stockage, consentement, migrations | `app/storage.mjs`, `core/migrate.mjs`, `memory.js` | ✔ |
| Missions reprises après arrêt | états de reprise, `Pause` / `Resume` | ✔ |
| Budgets et consommations | ressources, grand livre pondéré, onglet Resources | ✔ |
| Suivi des agents et tâches | onglets Agents / Messages / Knowledge | ✔ |
| **Conversation continue** (poser des questions de suite, « steer » en cours de tâche) | `decide`, messages d'une mission ; pas de fil de conversation libre | ◐ |
| **Historique des conversations** (liste, reprise, suppression) | liste des missions et reprise ; pas de suppression, pas d'archive de conversation | ◐ |
| **Pièces jointes** (📎, glisser-déposer, images) | absentes du nouveau socle | ✘ |
| **Niveaux de permissions** (« Project only », « Approve for me », « Full access ») | remplacés par les modalités ; pas de correspondance un pour un | ◐ |
| **Assistant d'installation** (installe `dsh`, détecte Node, clients, fournisseurs) | inutile sans `dsh` ; il reste à détecter Node 22.13, Codex et Claude | ◐ |
| **Fournisseurs et clés** (`providers.json`, `keys.env`, connexion des comptes, efforts par modèle, « zoo » de modèles) | accès déclarés en JSON (`curia.experimental.accesses`) ; aucune interface de saisie, de connexion ni de clés | ◐ |
| **Profils d'agents** (rôles, grades, `forum/roles.json`) | rôles par les stratégies ; pas de profils personnalisables | ◐ |
| **Compétences (skills)** (ajout, suppression, liaison aux clients) | absentes | ✘ |
| **Quotas d'abonnement** et tableau de consommation (Stats, copie, journal d'actions) | grand livre de la mission ; lecture des quotas absente de l'interface | ◐ |
| **Export du wiki en PDF/HTML** | export Markdown seulement | ◐ |
| **Forum visible** (fils, messages humains dans un fil) | messages d'une mission ; pas de fil de forum affiché ni de message humain libre | ◐ |
| Notifications, commande `MYRMIND: Open`, vue dans la barre latérale | seulement la commande expérimentale | ◐ |

## 3. Conséquence

Le nouveau socle couvre le **moteur** (les quatre modes, la connaissance, le stockage, les modalités). Il ne couvre pas encore plusieurs fonctions de la **vue principale** que vous demandez de préserver : conversation continue, pièces jointes, saisie des fournisseurs et des clés, quotas, compétences, profils d'agents, export PDF. Supprimer l'ancien moteur et l'ancienne vue maintenant ferait perdre ces fonctions.

Le gel des fonctionnalités et l'exigence de préserver les fonctions existantes se contredisent donc sur ces points : les reprendre dans le nouveau socle, c'est du développement.

## 4. Plan proposé, en commits distincts (chaque étape testée avant la suivante)

0. ✔ Point de restauration (fait).
1. **Basculer le défaut** : le panneau du nouveau socle devient la vue principale (`curia.open`, barre latérale), sans le paramètre `newCore` ; l'ancienne vue reste disponible une étape, pour comparer.
2. **Transférer ce qui manque** (selon vos choix, § 5) : pièces jointes, saisie des fournisseurs et des clés dans le panneau, lecture des quotas, export du wiki, conversation de suite, profils d'agents, compétences.
3. **Migrer les données** : lecture de `providers.json`, `keys.env`, historiques et profils d'agents vers la nouvelle configuration ; `.scratch/`, `.forum/`, `.myrmind/wiki/` sont déjà couverts (copie vérifiée).
4. **Retirer** `forum/`, `lib/`, `plugins/`, `dsh/`, `config/`, `session.js`, `solo.js`, `setup.js`, l'ancienne vue, le paramètre `newCore`, la copie `engine/` du VSIX ; adapter `test-hive`, `test-solo`, `test-limits`, `test-extension` au nouveau moteur au lieu de les supprimer.
5. **Audit des références résiduelles** (recherche de `dsh`, `forum`, `.scratch`, `newCore`, `experimental`), typecheck, tests, génération du VSIX, bilan chiffré (fichiers et lignes supprimés, taille du paquet).

## 5. Décisions qui vous reviennent

Pour chaque fonction marquée ◐ ou ✘, la reprendre dans le nouveau socle, la reporter à plus tard ou l'abandonner. Recommandation : reprendre maintenant ce qui bloque l'usage quotidien (saisie des fournisseurs et clés, pièces jointes, conversation de suite, lecture des quotas), reporter les compétences, les profils personnalisables et l'export PDF, avec leurs limites documentées.
