# Refonte documentaire, D0 : audit (23 décembre 2026)

**Statut :** audit **d'orientation**, première étape du chantier #76 : suffisant pour préparer D1, **pas un audit exhaustif de chaque affirmation** (voir § 5 pour ce qui reste à vérifier ligne par ligne). Rien n'est réécrit. Les actions proposées attendent la validation du mainteneur. Aucune modification du moteur, des documents fondateurs, des résultats expérimentaux ni de ce qui est distribué dans le VSIX.

## 1. États de référence comparés
| État | Identifiant | Remarque |
|---|---|---|
| Version 0.6.0 finalisée | tag local `v0.6.0` = `0b6ebfb` (non poussé) | jalon fonctionnel clos |
| `dev` utilisé pour l'audit | `b696fac42b2ac0dd8cd0585441d4da60e6006393` | |
| VSIX distribué | `dist/curia-0.6.0.vsix` (SHA-256 `01bf5c35fc3be6af…`), construit depuis `0b6ebfb` | contient `engine/` (211 fichiers), `media/`, `readme.md`, `changelog.md`, `package.json` ; **aucun dossier `docs/`** |
| `main` / `origin/main` | `7d44a7d` (0.4.0) ; `main` local `29764ed` (3 commits non poussés, contenus dans `dev`) | 123 commits derrière `dev` ; branche par défaut du dépôt public |
| Publication Marketplace | **fiche publique constatée le 23 déc. 2026** (requête publique de la galerie, sans compte) : `andrameleck.curia`, nom affiché « MYRMIND », version 0.6.0 du 22 déc. 2026 ; détail dans l'investigation de publication | l'absence de release GitHub ne prouvait donc rien ; A-6 à rouvrir sur cette base |
| Version installée localement | `andrameleck.curia@0.6.0` (livraison du 22 décembre) | |

Écarts constatés : entre `v0.6.0` et `dev` (à `51088d9`, après l'intégration de #75), `AGENTS.md` (+19 lignes) et quatre fichiers de `docs/` diffèrent ; **ce sont des différences réelles de dépôt et de documentation**. Seul **le contenu distribué dans le VSIX** (moteur, interface, README de l'extension, changelog) est identique entre `v0.6.0`, `dev` et le VSIX ; cela ne dit rien de la documentation du dépôt. Les références ont été actualisées après l'intégration de la PR #75 (F1, commit `51088d9`, CI verte sur `ced555a`). Le `readme.md` du VSIX est identique à `vscode/README.md`, son `changelog.md` à `CHANGELOG.md` du tag. La documentation n'est **pas** dans le VSIX : l'utilisateur installé ne la lit que par GitHub, et les liens du README du VSIX visent la branche **`main`** (0.4.0), donc une documentation en retard (voir C-3).

## 2. Inventaire
80 fichiers Markdown suivis par Git (≈ 108 000 mots), dont `app/lean.md` (texte de consigne embarqué, pas une documentation) et le modèle d’issue GitHub.

| Ensemble | Fichiers | Nature | Langue |
|---|---|---|---|
| Racine | `README.md` (935 mots), `CHANGELOG.md`, `AGENTS.md`, `LICENSE` ; **absents** : `CONTRIBUTING.md`, FAQ, `SECURITY.md` | entrée publique et règles | EN, FR (AGENTS, CHANGELOG partiel) |
| `vscode/README.md` | page Marketplace et VSIX | utilisateur | EN |
| `docs/` (racine, 38 pages) | architecture, configuration, installation, capacités, spécification du socle (10 681 mots), audits et matrices ADAPTIVE, protocoles, bilans, mesures | mélange d'état courant, de décisions et d'audits datés | EN (architecture, configuration, installation, science, benchmark, roadmap, publication partiel) et FR (le reste) |
| `docs/models/` | six PDF fondateurs CORE, ADAPTIVE, SOLO, DELEGATION, TEAM, HIVE (21 à 33 pages, créés le 16 décembre 2026) | références conceptuelles, **à ne pas modifier** | FR |
| `docs/connaissance/` (8) | état courant par sujet, avec statut et date | référence vivante | FR |
| `docs/journal/` (2) | chronologie en ajout seul | historique | FR |
| `docs/idees/` (12, + 2 de ce chantier) | idées, protocoles, bilans 0.6.0, #58, #61 | travail en cours | FR |
| `docs/historique/` (14) | bilans et analyses de chantiers terminés, lecture seule | historique | EN et FR |
| `docs/diagrams/` | 6 diagrammes SVG + sources `.txt` (`overview`, `solo/delegation/team` × `run`/`life`) ; **pas de diagramme HIVE propre** | illustrations de l'**ancienne** architecture | EN |
| `docs/logo.svg`, `docs/agent.svg`, `vscode/media/` | identité visuelle | | |
| Textes de l'application | `vscode/package.json` (description, 10 réglages, 1 commande), `vscode/panel.js`, `vscode/media/main.js` et `index.html` (libellés, infobulles, messages), `app/*.mjs` (messages d'erreur) | interface | EN |
| Contrôles existants | `scripts/ci/test-docs.mjs` (liens relatifs de `docs/`, pages d'entrée), `test-version.mjs`, `test-secrets.mjs` | | |

Contrôle de liens relatif sur les 80 fichiers : **0 lien relatif cassé**. Les liens absolus (GitHub) et les références `docs/…` citées dans le texte ne sont pas vérifiés.

## 3. Matrice d'audit
Priorité : **P1** = peut induire en erreur sur l'identité, les garanties, la sécurité ou le fonctionnement ; **P2** = périmé ou ambigu sans risque immédiat ; **P3** = amélioration.

### A. README.md
| # | Affirmation ou concept | État actuel | Source de vérification | Incohérence | Action proposée | P |
|---|---|---|---|---|---|---|
| A-1 | « an open-source **multi-agent orchestration extension for VS Code** » | identité liée à VS Code | package.json, architecture (moteur `app/cli.mjs` séparé de `vscode/`) | VS Code est l'interface actuelle, pas la nature du moteur ; identité visée : outil indépendant des fournisseurs | réécrire (D1/D7) | 1 |
| A-2 | Devise « Exploring how AI agents work better together. » | | cahier des charges | présuppose que la collaboration améliore ; devise visée : « …when, how, and whether… » | remplacer après validation | 1 |
| A-3 | Hive : « Allocation : **the core hands out ready tasks** » | faux pour la version actuelle | `strategies/hive/index.mjs` (« no queen, no orchestrator… each agent picks its own action »), `docs/connaissance/vivacite-hive.md` (réceptivité par tirage), PDF HIVE | contredit le modèle décentralisé | corriger le tableau | 1 |
| A-4 | Lien « docs/modes.md : the four modes… five diagrams » | pointe vers `historique/modes.md`, page marquée **Historical** (dsh, serveur forum) | en-tête de la page | document historique présenté comme actuel ; ses diagrammes montrent HIVE avec un orchestrateur et un forum | remplacer par la documentation actuelle ; garder le lien historique en annexe | 1 |
| A-5 | Lien « docs/conception-modes.md : the rules of each mode » | page datée du 14 décembre, « décrit la cible, pas le code actuel : rien de ceci n'est encore fait » ; HIVE y a une **reine** (l. 43, 63) | `strategies/hive`, PDF HIVE (« aucune reine »), spec-socle (« Il n'y a pas de reine », l. 379) | présentée comme règles actuelles, contredit le code et les documents fondateurs | bandeau historique immédiat (D1), remplacement en D3 | 1 |
| A-6 | « Install **MYRMIND** from the Extensions view » | aucune release GitHub ; la fiche Marketplace existe (voir § 2), mais le dépôt ne le dit pas | `gh release list` vide ; `docs/publication.md` ; #49 clos | l'installation décrite existe a priori ; reste à vérifier le texte exact et les plateformes | confirmer dans l'investigation de publication avant de réécrire | 1 |
| A-7 | « Credentials of subscriptions are **never extracted or copied** » | formulation absolue | #61 ouverte ; F0 (`securite-identifiants-61-f0.md`) : le fichier d'identifiants du client est lisible par les commandes d'outil en `native`/`hybrid` | garantie non démontrée, partiellement contredite | reformuler ; renvoyer vers la page de sécurité | 1 |
| A-8 | « Known limits » | liste courte | issues ouvertes #18, #61, #67, #16 | #18 (secret copié dans les sauvegardes), #61, #67 (mission suspendue sans interface), routage appris et ADAPTIVE désactivé par défaut absents | compléter | 1 |
| A-9 | Vocabulaire « mode » | « four modes », « Hive mode », « mode » ADAPTIVE (`off/observe/on`), modalités | AGENTS.md (organisations / modalités / politique de session) | un même mot désigne quatre notions | adopter « organisation », « modalité d'exécution », « mode d'ADAPTIVE » | 1 |
| A-10 | « Motivation » : « Recent research suggests… » | sans références inline | `docs/science.md` | affirmation correcte mais non sourcée à cet endroit | renvoyer à la bibliographie | 2 |
| A-11 | Absence de : ADAPTIVE, Knowledge Engine, BENCH, efficience, disclaimer scientifique, projets apparentés, FAQ | | cahier des charges | omissions | D1/D7 | 1 |
| A-12 | `scripts/install-extension.sh` comme installation « From the repository » | | AGENTS.md : « pour le développement seulement, pas pour une livraison » | acceptable pour un développeur, à étiqueter ainsi | préciser | 3 |
| A-13 | « Node.js 22.13 or later » | exact | `myrmind.node`, `docs/installation.md`, `node:sqlite` | #53 (runtime embarqué) ouverte : l'exigence peut changer | garder, noter #53 | 3 |
| A-14 | « The view has been exercised against a stand-in for VS Code and two real runs of the adapter » | ancien (0.4) | `docs/validation-adaptateur-extension.md`, `bilan-0.6.0.md` | niveau de validation non actualisé | revoir avec la matrice de capacités | 2 |

### B. vscode/README.md (page Marketplace, distribuée dans le VSIX)
| # | Affirmation | État | Source | Incohérence | Action | P |
|---|---|---|---|---|---|---|
| B-1 | « A multi-agent extension for VS Code… » | même cadrage qu'A-1 | | | aligner sur le README | 1 |
| B-2 | « Linux, macOS and Windows » | OS annoncés | `docs/installation.md` : « On Linux, bubblewrap… needed to run a test command or a client with tools in a sandbox » ; `adapters/sandbox.mjs` : `confined()` Linux seulement | le confinement n'existe que sous Linux ; ce qui protège sous macOS et Windows n'est pas documenté | auditer le comportement hors Linux, le documenter | 1 |
| B-3 | « Full access : a client may act with its own tools **in a private copy** » | | voir C-1 | contredit l'infobulle de l'interface | trancher après vérification | 1 |
| B-4 | Liens `github.com/…/blob/main/docs/science.md` | `main` = 0.4.0 | | documentation distribuée par un lien vers une branche en retard de 123 commits | décision de publication/synchronisation de `main` (hors périmètre ici) | 1 |
| B-5 | « Nothing else [is written] » | | AGENTS.md (emplacements des données), `docs/inventaire-donnees-internes.md` | liste à confronter à `codex-home`, `clients`, répertoires `engine` de VS Code | vérifier | 2 |
| B-6 | Aucune mention des limites de sécurité (#61, #18) ni de la mission suspendue (#67) | | | | compléter | 1 |

### C. Textes embarqués et interface
| # | Élément | État | Source | Incohérence | Action | P |
|---|---|---|---|---|---|---|
| C-1 | Niveau **Full access** (`main.js`, `PERMISSIONS`) : « **No sandbox, no approval: any command, any file of this computer, and the internet.** » | | `panel.js` (consentement) : « act with their own tools **in a private copy** of the project » ; `adapters/backends/codex.mjs` l. 34 : le drapeau `--dangerously-bypass-approvals-and-sandbox` est réservé à un client **dans le bac à sable de MYRMIND** (« Only a client inside our sandbox may skip its own ») ; `docs/capacites.md` : « Accès réseau : jamais offert » | **trois textes, trois sens** ; l'infobulle décrit un confinement nul que le code semble ne pas produire (à vérifier, y compris hors Linux sans `bwrap`) | trancher d'après le code et les tests, puis corriger **le** texte erroné (modification de texte embarqué : décision de livraison) | 1 |
| C-2 | Réglage `myrmind.routing` : valeur `adaptive` ; réglage `myrmind.cognition` : valeur `adaptive` (« a model is asked when the situation is unclear, the default ») | | `core/routing.mjs` (`adaptive` = taux de succès lissé par modèle et domaine, observations admissibles) ; `core/adaptive.mjs` (`MECHANISMS.routing.implemented: false`) ; #16 ouverte (« bloquant avant tout routage appris ») | le mot « adaptive » désigne trois choses (ADAPTIVE, une politique de routage qui apprend, une politique de cognition) ; le routage qui apprend existe comme réglage mais n'est pas validé | documenter précisément, renommer éventuellement (décision hors D0) | 1 |
| C-3 | Aucun lien vers la documentation depuis l'application (aucun `docs/` ni URL GitHub dans `main.js`, `index.html`, `panel.js`) | | recherche dans `vscode/` | l'utilisateur n'est pas orienté vers l'aide | proposer une rubrique Help (D7), sans développement | 3 |
| C-4 | Mission suspendue : pas de présentation dédiée | | #67 | capacité du moteur non reflétée par l'interface | documenter la limite ; correction dans le milestone 0.7.0 | 1 |
| C-5 | Description du paquet (`package.json`) : « orchestrate AI agents on your project… one engine with proofs, a journal and a shared memory » | | | cadrage « projet logiciel » | aligner avec A-1 | 2 |
| C-6 | Messages d'erreur et d'état (`app/*.mjs`, `panel.js`) | non inventoriés ligne à ligne | | | inventaire en D7 | 2 |

### D. Documentation de `docs/`
| # | Document | État | Source | Incohérence | Action | P |
|---|---|---|---|---|---|---|
| D-1 | `docs/architecture.md` (327 mots) | globalement exact : cœur déterministe, stratégies, adaptateurs, modalités, données | code | ne mentionne ni ADAPTIVE, ni mission suspendue, ni limites de sécurité ; « Enforced by code: the budget… » à confronter à D-5 | compléter (D4) | 2 |
| D-2 | `docs/spec-socle.md` (« v1.1 », 10 681 mots, FR) | spécification de référence, longue, liée aux PDF | | écrite à l'ère 0.4 ; sans bandeau de statut ; peut décrire des décisions remplacées | vérifier section par section, ajouter un statut (D4) | 2 |
| D-3 | `docs/audit-adaptive.md`, `docs/matrice-conformite-adaptive.md` (« contre le moteur 0.4.0 ») | audits **datés** classés par thème à côté de pages « courantes » | | risque de lecture comme état actuel | bandeau « audit au 0.4.0 » ; ne pas déplacer (liens) | 2 |
| D-4 | `docs/README.md` (index) | rubrique « Bilans et plans encore actifs » liste `roadmap.md`, marquée **Historical** | | contradiction interne | corriger l'index | 2 |
| D-5 | `docs/benchmark.md` : « MYRMIND has no hard token cap » | | `architecture.md` : « Enforced by code: the budget » ; réglage `myrmind.budget` (tokens pondérés, appels, activations) ; `core/missions.mjs` (`BUDGET_EXHAUSTED`) | deux textes sur le budget qui se contredisent en apparence (plafond du moteur vs plafond dur par fournisseur) | clarifier le périmètre de chaque garantie | 1 |
| D-6 | `docs/benchmark.md`, `docs/science.md` : « No controlled comparison… » | exact pour les organisations | | n'inclut pas les résultats expérimentaux existants (sonde du cache 1A, validation off/observe/on #31, résultats négatifs, bilan 0.6.0, protocole #58) ni MYRMIND-BENCH | ajouter un renvoi et un état des résultats (D3/D8) | 2 |
| D-7 | `docs/science.md` : 22 références contrôlées au 12 décembre 2026 | solide sur les débats multi-agents, la correction de soi, les échecs MAS | | **absent** : les fondements classiques (stigmergie, seuils de réponse, rationalité limitée, théorie de la coordination, protocoles de contrats) cités par les PDF ; pas d'ADAPTIVE ni de Knowledge Engine | D2 | 1 |
| D-8 | `docs/roadmap.md` (**Historical**) : « a general claim-level provenance system does not exist » | | `core/knowledge.mjs`, `docs/niveaux-de-preuve.md`, `docs/origine-des-echecs.md` (provenance et origine implémentées) | affirmation probablement dépassée | vérifier ; réviser ou conserver avec bandeau | 2 |
| D-9 | `docs/connaissance/vivacite-hive.md` : statut « correction implémentée en 0.5.6 (…en attente de validation) » | | #65 fusionnée, 0.5.7 puis 0.6.0 | **statut périmé** | corriger l'en-tête (la page « se corrige ») | 2 |
| D-10 | `docs/diagrams/*` (6 SVG) | `overview` : HIVE avec **[Orchestrator]** et « Hive state » ; autres : « Forum », MCP | `strategies/hive`, core | diagrammes de l'ancienne architecture, utilisés par README via `historique/modes.md` | remplacer en D6 ; conserver les anciens en `historical/` | 1 |
| D-11 | `docs/models/*.pdf` | six PDF, non versionnés textuellement, non diffables | | HIVE PDF (« aucune reine ») ≠ `conception-modes.md` (reine) ; chaque PDF porte ses références [1]–[19], non recoupées | D2 : recouper ; D1 : politique de révision (§ 10 de la demande) | 2 |
| D-12 | `docs/installation.md` | exact ; section « Marketplace » dépend d'A-6 | | | aligner après A-6 | 2 |
| D-13 | `docs/configuration.md`, `docs/capacites.md`, `docs/solo-boucle.md`, `docs/missions-experimentales.md`, `docs/valeur-verifiee-et-couts.md` | non audités ligne à ligne en D0 | | | audit complet en D4/D5 | 3 |
| D-14 | Doublons : `conception-modes` / `historique/modes` / `propositions-organisations` ; `plan-integration-adaptive` / `plan-integration-cognitive` ; trois bilans de phase | | | multiplicité des « descriptions des modes » | consolider (D1) | 2 |
| D-15 | Langue | FR et EN mêlés, sans règle | | | politique linguistique (voir proposition) | 2 |

### E. Compléments (protocoles, installation, réseau, budgets, ADAPTIVE)
| # | Élément | État | Source | Incohérence | Action | P |
|---|---|---|---|---|---|---|
| E-1 | `docs/configuration.md` : « Protocols other than chat/completions are kept in the configuration but **not offered yet** » | périmé | `adapters/backends/openai.mjs` (4 protocoles), `vscode/media/main.js` l. 937 (sélecteur « Protocol » à 4 valeurs), `app/presets.json` (25 présets : 22 `openai-completions`, 1 `openai-responses`, 1 `anthropic-messages`, 1 `google-generative-ai`), `scripts/ci/test-protocols.mjs` | la phrase contredit le code et l'interface | corriger (D5) ; ne pas confondre **protocole**, **fournisseur** et **backend** (le backend `openai.mjs` parle les quatre protocoles) | 1 |
| E-2 | `docs/installation.md` : « any server that speaks chat/completions » ; `configuration.md` : provider `openai` | réduit à un protocole | idem | omet trois protocoles disponibles | aligner | 2 |
| E-3 | Niveau de validation des protocoles | **présents** dans la configuration, **implémentés**, **testés** contre un serveur simulé local (un test par protocole + cas d'erreur) ; **aucune validation avec un service réel n'est documentée** | `test-protocols.mjs` ; aucun protocole d'essai réel dans `docs/` pour les API (les essais réels documentés concernent les clients Codex/Claude) | le README (« speaks four protocols ») peut laisser croire à une compatibilité établie | formuler les niveaux séparément dans la matrice des capacités | 1 |
| E-4 | `docs/capacites.md` : « Accès réseau : jamais offert : le bac à sable n'a pas de réseau » | exact pour la copie privée dans `bwrap` | `adapters/sandbox.mjs` (réseau désactivé, un socket vers le fournisseur) | contredit l'infobulle de `full` (C-1) et ne dit pas ce qui se passe sans `bwrap` | à lever par l'investigation autorisée sur `full` | 1 |
| E-5 | Budgets : « Enforced by code: the budget » (architecture) vs « MYRMIND has no hard token cap » (benchmark) | deux garanties de nature différente | `core/missions.mjs`, `core/resources.mjs` (dépenses terminées + réservées), `BUDGET_EXHAUSTED` | un budget vérifié **entre deux appels** n'est pas un plafond absolu de consommation ; la distinction n'est écrite nulle part | investigation autorisée (budgets), puis texte unique dans `limitations.md` | 1 |
| E-6 | Mécanismes ADAPTIVE (`routing` non implémenté ; `context`, `selection`, `differential` implémentés, **désactivés par défaut** ; `off/observe/on`) | décrits dans plusieurs pages d'audit datées (0.4.0) | `core/adaptive.mjs` | pas de page courante unique | `science/adaptive.md` (D3) + matrice des capacités | 1 |
| E-7 | Messages d'erreur et d'état de l'application | **non inventoriés** | `app/*.mjs`, `vscode/panel.js`, `vscode/media/main.js` | | inventaire en D7 | 2 |

## 4. Affirmations non démontrées à surveiller
Aucune économie de jetons n'est démontrée (README l'énonce déjà) ; l'optimisation `context`/`selection`/`differential` existe mais est **désactivée par défaut** ; le routage appris n'est pas validé (#16) ; les simulations de HIVE ne démontrent pas des performances avec des modèles réels ; la préservation des secrets (#18) et l'isolation des identifiants (#61) ne sont pas acquises ; la compatibilité « tout fournisseur » n'est pas établie (3 backends : Codex, Claude, compatible OpenAI ; 4 protocoles API) ; ni MCP général ni multimodalité (#42, #43) ne sont disponibles ; la création d'organisations personnalisées n'existe pas (`strategies/` : quatre, codées).

## 5. Périmètre non vérifié ligne par ligne
D0 a lu en entier : `README.md`, `vscode/README.md`, `docs/README.md`, `architecture.md`, `roadmap.md`, `installation.md`, la bibliographie de `science.md`, les en-têtes des autres pages ; et a confronté au code les affirmations citées ci-dessus. **Restent à vérifier ligne par ligne** : `docs/configuration.md` (hors la phrase E-1), `docs/capacites.md` (hors le réseau), `docs/spec-socle.md` (10 681 mots), `docs/conception-modes.md` (au-delà de HIVE), `docs/solo-boucle.md`, `docs/missions-experimentales.md`, `docs/valeur-verifiee-et-couts.md`, `docs/evenements.md`, `docs/composition-entree.md`, `docs/secrets-journal.md`, `docs/inventaire-donnees-internes.md`, les pages de `docs/connaissance/` (hors `vivacite-hive.md`), `docs/historique/` (conservées telles quelles, seuls les statuts seront contrôlés), les six PDF fondateurs, les textes de l'interface et les messages d'erreur (`app/`, `vscode/`), les descriptions du confinement et des niveaux d'autorisation.

## 6. Risques de maintenance
1. **`main` en retard** : tout lien vers `main` (README du VSIX, Marketplace) montre une documentation de 0.4.0.
2. **Documentation hors VSIX** : une correction de texte embarqué exige une version et une livraison ; une correction de `docs/` n'en exige pas. Ne pas confondre.
3. **Trois sources de vérité pour les permissions** (UI, panel, README) : centraliser (voir proposition §6).
4. **PDF fondateurs non diffables** : tout écart avec le code ne peut être documenté que dans des pages séparées.
5. **Langue mixte** : risque de divergence entre versions si l'on traduit tout.
6. **Terminologie** : « mode », « adaptive », « managed » ont plusieurs sens ; le lexique doit précéder la réécriture.
7. **Contrôles** : `test-docs.mjs` ne vérifie que les liens relatifs de `docs/` ; rien ne vérifie `README.md`, les chemins cités dans le texte, les versions citées, les paramètres documentés.
