# Investigations documentaires (D0, suite) — `full`, `routing: adaptive`, budgets, publication, synchronisation de la documentation

Statut : **investigation non fonctionnelle**, 23 déc. 2026, sur `dev` à `3505a97` (corrigée après examen du mainteneur). Lecture du code et des textes embarqués, plus une requête publique en lecture seule de la galerie du Marketplace. Aucun appel de modèle, aucun identifiant lu, aucune connexion à un compte d'éditeur, aucun changement de code. « Non évalué » signifie que le comportement n'a pas pu être établi ici.

## 1. Niveau d'autorisation `full`

### 1.1 Ce que le code établit

- Le niveau n'ouvre **que des modalités** : `project` → `managed` ; `auto` → `managed`, `hybrid` ; `full` → `managed`, `hybrid`, `native` (`app/userconfig.mjs`, `MODALITIES`). Inconnu → `managed` seul.
- Un client (Claude Code, Codex) n'est lancé que si `confined()` est vrai, c'est-à-dire **Linux et `/usr/bin/bwrap`** (`adapters/sandbox.mjs`) ; sinon les adaptateurs refusent (`this access needs the Linux sandbox`). Il n'existe pas de chemin d'exécution de client hors de cet enclos dans le code.
- L'enclos (`clientArgs`) : `--unshare-all` (**pas d'accès direct au réseau externe depuis l'enceinte**), `--clearenv`, système en lecture seule, répertoire personnel privé, **un canal autorisé** : un socket vers un proxy CONNECT qui n'accepte que les hôtes de l'abonnement (liste codée par client) ; l'API payante n'en fait pas partie. Ce canal existe : il transporte des données de l'outil (voir § 1.4).
- Écriture : en `hybrid`, copie privée en lecture seule ; en `native`, copie privée **écrivable**, dont les changements sont ensuite **comparés à l'original** avant d'être appliqués (`adapters/agent.mjs`). Les dossiers `.git` et `.myrmind` ne sont pas copiés.
- Pour Codex, `native` et `hybrid` passent `--dangerously-bypass-approvals-and-sandbox` : le commentaire du code le justifie par le fait que seul un client **déjà dans notre enclos** peut s'en passer. Cela supprime le confinement *propre* de Codex, pas celui de MYRMIND. Pour Claude, `--permission-mode bypassPermissions` est utilisé en `native`/`hybrid` ; `Task` et `Agent` sont désactivés.
- Les accès par API (quatre protocoles) n'ont **pas d'outils** : ils sont `managed`, quel que soit le niveau.

### 1.2 Matrice

| Concept | Comportement observé | Source | Test | Limite | Texte actuel | Correction proposée |
|---|---|---|---|---|---|---|
| Effet de `full` | élargit les modalités autorisées à `native` ; ne retire aucun confinement du code | `userconfig.mjs`, `agent.mjs` | `test-userconfig.mjs`, `test-modalities.mjs` | confinement dépend de bubblewrap | interface : « No sandbox, no approval: any command, any file of this computer, and the internet. » | décrire ce que le code fait (voir 1.3) |
| Modalité × niveau | `managed` partout ; `hybrid` dès `auto` ; `native` en `full` | `MODALITIES` | idem | — | partiellement dit dans `docs/matrice-parite.md` | tableau unique dans la doc utilisateur |
| Client × plateforme | Linux + bubblewrap seulement ; autre système : accès clients refusés | `confined()` | testé sur Linux | macOS, Windows : **non évalué** (refus par construction, non mesuré) | non dit dans le README | dire « Linux uniquement pour les clients » |
| Disponibilité du confinement | bubblewrap requis ; S2a (bwrap imbriqué) refusé sur l'hôte de test | F1 | F1 | userns restreints : le client peut ne pas démarrer | non dit | prérequis explicite |
| Type d'outil | `managed` : aucun ; `hybrid`/`native` : outils du client dans la copie ; API : aucun | adaptateurs | modalités | — | « agents edit files but do not run commands » (project) | harmoniser |
| Portée de lecture | copie privée du projet (sans `.git`, `.myrmind` ; filtre `PRIVATE`) ; système en lecture seule ; pas le répertoire personnel réel | `agent.mjs`, `sandbox.mjs` | modalités, F0 | le contenu *du projet* copié est lisible par le client | interface : « any file of this computer » | **contredit le code** |
| Portée d'écriture | `hybrid` : aucune ; `native` : copie, puis comparaison avec l'original avant application | `agent.mjs` | modalités | la comparaison protège le projet, pas le contenu de la copie | « private copy » (README VSIX, consentement) | cohérent avec le code |
| Réseau | pas d'accès direct au réseau externe depuis l'enceinte ; un canal autorisé (socket → proxy limité à des hôtes d'abonnement) | `sandbox.mjs`, `provider.mjs` | F0 : une sentinelle a pu être transmise à la destination autorisée du montage évalué ; F1 `own+proxy` rouvre cette transmission | transmission indirecte possible par le canal autorisé ; destinations réelles non évaluées | `docs/capacites.md` : « Accès réseau : jamais offert » ; interface : « and the internet » | ni « aucun réseau » ni « internet » : décrire le canal autorisé et la limite (§ 1.4) |
| Approbations | aucune demande côté client (contournement des approbations *dans l'enclos*) ; l'approbation de MYRMIND porte sur les actions coûteuses (`myrmind.approval`) | `claude.mjs`, `codex.mjs`, `ops` | — | « approval » désigne deux choses | « no approval » | distinguer approbation du client et approbation MYRMIND |
| Protections du client | désactivées volontairement (Codex) ou contournées (Claude `bypassPermissions`) | adaptateurs | — | dépend à 100 % de l'enclos | non dit | le dire |
| Protections MYRMIND | enclos, copie privée, comparaison, `.git` exclu. **Identifiants** : le login est copié dans le répertoire personnel privé du client (`claude.mjs`) ; **F0 (client de substitution, architecture actuelle) : les voies d'accès au fichier d'identifiants, à l'environnement, à `/proc` et à la destination autorisée sont ouvertes dans les 6 configurations testées.** S2b (F1) ferme les voies évaluées **dans un prototype**, pas dans le moteur | F0, F1 | F0 (264 cellules), F1 | clients réels non évalués ; prototype non intégré | README : « credentials never extracted or copied » | dire que des voies ont été observées ouvertes (#61) ; ne pas présenter S2b comme protection livrée |
| Comportement de `full` hors Linux | non évalué | — | — | — | — | non évalué (voir § 1.5) |

### 1.3 Décision de conception (mainteneur)

`project`, `auto` et `full` déterminent les **modalités d'exécution autorisées** (managed ; managed + hybrid ; managed + hybrid + native). Ils ne sont **pas** des niveaux croissants de suppression des protections fondamentales ; le comportement actuel est conservé. « `full` ouvre la modalité native » signifie un **élargissement de l'ensemble admissible**, non une obligation d'y recourir. L'infobulle actuelle est une description **à corriger**, non une fonctionnalité à implémenter. Principe d'invariant (objectif architectural, **non garanti par 0.6.0**) : un niveau d'autorisation fonctionnelle ne supprime pas la protection des identifiants et des données privées. La proposition de textes (interface, consentement, documentation, README de l'extension, modalités, et les trois niveaux) est traitée à part, sans modifier les textes embarqués.

### 1.3 bis Constat sur les textes

Trois textes se contredisent. **Le code ne justifie pas** « No sandbox … any file of this computer, and the internet » : il accorde `native`, qui reste dans l'enclos, sans réseau, dans une copie. Deux explications sont possibles et ne sont pas tranchées ici : texte hérité d'une version antérieure (`docs/matrice-parite.md` parle de niveaux « jamais plus larges qu'avant »), ou intention d'un niveau plus large non implémentée. **Décision du mainteneur requise** avant toute correction du texte embarqué (livraison fonctionnelle, VSIX). Tant que ce n'est pas fait, la documentation du dépôt peut dire ce que fait le code, et l'écart avec l'interface est consigné comme limite connue.

### 1.4 Réseau : ce qui est démontré, ce qui ne l'est pas

| Question | Réponse |
|---|---|
| Accès direct au réseau externe depuis l'enceinte | absent par construction (`--unshare-all`) ; vérifié en F0/F1 pour les routes testées |
| Canal de communication autorisé | un socket vers un proxy CONNECT, seul chemin sortant |
| Destinations autorisées | hôtes de l'abonnement par client (`provider.mjs` : `chatgpt.com:443`, `auth.openai.com:443` ; `claude.mjs` : `api.anthropic.com:443`, `platform.claude.com:443`, `claude.ai:443`) |
| Transmission indirecte de données | **possible** : F0 a transmis une sentinelle à la destination autorisée du montage (fournisseur simulé) ; F1 `own+proxy` la rouvre |
| Garanties démontrées | pas d'accès direct à d'autres hôtes pour les routes testées |
| Limites connues | un canal autorisé n'est pas une absence d'exfiltration ; hôtes réels non évalués ; contenu transporté non filtré |

### 1.5 Plateformes : ce qui est établi, par niveau

| Périmètre | Code | Test automatique | Plateforme réelle | Remarque |
|---|---|---|---|---|
| Compatibilité de l'extension (VSIX universel, VS Code ≥ 1.85) | oui (manifeste) | paquet testé sur Linux, macOS, Windows en CI (`test-package.mjs`) | Linux seulement vérifié ici | le test du paquet ne vérifie pas une mission |
| Moteur (Node ≥ 22.13) | portable en principe | suite complète en CI **sur Linux seulement** | Linux | autres systèmes : non évalué |
| Accès par API (quatre protocoles) | oui | serveurs simulés, Linux | non évalué hors Linux, non validé avec les services réels | ne demande pas de confinement ; `managed` seulement |
| Clients locaux (Claude Code, Codex) | exigent `confined()` : Linux + `/usr/bin/bwrap` ; sinon refus explicite | Linux | Linux | macOS/Windows : refus **par construction**, comportement réel non évalué |
| Disponibilité du confinement | bubblewrap présent ; espaces de noms utilisateur non privilégiés requis | — | l'hôte de test les autorise, mais refuse bwrap imbriqué (S2a) | hôtes à userns restreints : non évalué pour MYRMIND lui-même |
| Disponibilité effective des outils | dépend du client et de la modalité | simulée | non évalué en session réelle | |
| Garanties de sécurité | voir § 1.2 et #61 | F0/F1 (substitut) | non évalué avec clients réels | aucune garantie générale |

Formulation à retenir : l'extension s'installe sur les trois systèmes ; les accès par API relèvent du moteur et ne demandent pas de confinement ; **les clients d'abonnement ne fonctionnent aujourd'hui que sous Linux avec bubblewrap**. Ne pas résumer par « compatible » ni par « Linux uniquement ».

## 2. `routing: adaptive`, `cognition: adaptive` et ADAPTIVE

Trois choses portent le mot « adaptive » ; il ne faut pas les confondre.

| | Réglage | Valeurs | Ce que c'est |
|---|---|---|---|
| **Politique de sélection des ressources** | `myrmind.routing.policy` | `first` (défaut du code), `fixed`, `multi`, **`adaptive`** | choix d'un modèle/accès pour une activation (`core/routing.mjs`) |
| **Politique de décision cognitive** | `myrmind.cognition` | `rules`, `adaptive` (défaut pour team, hive, delegation), `always` | qui décide l'organisation : règles seules, modèle consulté si la situation est floue, modèle toujours |
| **Mécanismes ADAPTIVE** | état par mission | `off` (défaut), `observe`, `on` | quatre mécanismes déclarés dans `core/adaptive.mjs` : `routing` (**`implemented: false`**), `context`, `selection`, `differential` (implémentés) |

### Ce que fait `routing.policy = adaptive`

| Question | Réponse | Source |
|---|---|---|
| Le réglage existe-t-il ? | oui (`ROUTING`) | `routing.mjs` |
| L'algorithme existe-t-il ? | oui : utilité = qualité − Σ poids × (coût, latence, risque, changement, quota) ; poids fixes (`WEIGHTS`) | `decide` |
| Utilise-t-il des observations ? | oui, **seulement avec `adaptive`** : `quality()` = (4 × prior + succès) / (4 + n), sur les observations `counted = 1` du couple modèle × domaine | `quality` |
| Peut-il changer la décision ? | oui : sans observation la qualité vaut son prior ; avec observations elle évolue | idem |
| Validation expérimentale ? | **aucune consignée** | — |
| Bénéfice démontré ? | **non** | — |
| Lien avec ADAPTIVE ? | **aucun** : le mécanisme ADAPTIVE `routing` est `implemented: false` ; la politique `adaptive` de `routing.mjs` n'est pas gouvernée par l'état `off/observe/on` | `adaptive.mjs` |
| Garde-fou | l'éligibilité (capacités, confinement, budget) passe toujours avant ; aucun repli silencieux en `fixed` | `decide` |

**Paramètres et conditions.**
- Valeur par défaut du code si rien n'est réglé : `first` ; `myrmind.routing` par défaut `{}`.
- Constante `PRIOR = 4` (poids de l'a priori) ; `WEIGHTS = {cost 0.3, latency 0.1, risk 0.5, switch 0.1, quota 0.3}`, surchargeables par `settings.weights` ; l'a priori de qualité est `resource.quality` (défaut 0,5).
- Observations lues : table `observations`, lignes `counted = 1` du couple (ressource, domaine de la tâche). Une observation est admissible si sa preuve est `engine-check`, `independent-review` ou `user` (jamais `self`), si un échec est d'origine `product` avec certitude établie ou jugée, et si ce n'est pas un doublon (`admissibility`, `core/observations.mjs`). Les échecs d'environnement, de permission, d'interruption ou d'origine inconnue ne comptent pas.
- Domaine : `task.domain`, « general » à défaut. Étendue de la base d'observations (mission ou projet) : non vérifiée ici.
- Le risque est (1 − qualité) × enjeu (`stakes`), l'éligibilité reste prioritaire.
- Journal : chaque décision est enregistrée avec candidats, termes et refus (`routing.decided`).

**Un mécanisme indépendant de `core/adaptive.mjs` peut tout de même changer effectivement la sélection** : c'est le cas ici. L'indépendance vis-à-vis des états `off/observe/on` ne dit rien de l'effet sur la décision.

C'est donc une **heuristique de lissage de taux de succès** (de type apprentissage léger), réglée par l'utilisateur, **non** un mécanisme ADAPTIVE et **non** validée. L'issue #16 (apprentissage du routage) reste différée : elle demande que l'activation d'un routage appris soit précédée d'une validation. **#16** : rien n'est modifié ; un commentaire à l'issue précisera qu'une heuristique exploitant les observations existe, mais que sa validation et son intégration cohérente à ADAPTIVE restent à traiter (issue non fermée). Proposition de texte : « `adaptive` : classe les ressources admissibles en combinant un a priori de qualité et le taux de succès observé par modèle et domaine. Réglage expérimental, sans bénéfice démontré. »

## 3. Garanties de budget

| Notion | Ce que c'est | Source |
|---|---|---|
| **Limite configurée** | `myrmind.budget` : jetons pondérés (`input` 1, `cacheRead` 0,1, `cacheWrite` 1, `output` 5), `maxModelCalls`, `maxActivations`, `maxConcurrent`, durée d'outils ; défaut 200 000 jetons, 60 activations, 3 en parallèle, 20 appels | `app/mission.mjs`, `core/resources.mjs` |
| **Estimation** | avant un appel, une réservation (`estimate`) est ajoutée au compte ; elle reste réservée tant que la fin de l'appel est inconnue (`running`, `unknown`) | `ledger` |
| **Mesure** | après l'appel, `charged` = usage mesuré pondéré, si le fournisseur le renvoie ; sinon la source est marquée comme estimée | `activations.mjs`, `weigh` |
| **Décision d'arrêt du moteur** | refus d'une activation si `dépensé + réservé + estimation > limite` ; au-delà de 85 % seuls vérification et clôture ; la boucle s'arrête si le reste est inférieur à une marge sur le coût moyen par appel ; statut `BUDGET_EXHAUSTED` | `resources.mjs`, `loop.mjs`, `runtime.mjs` |
| **Plafond du fournisseur** | **par protocole** (`adapters/backends/openai.mjs`) : `openai-completions` : aucun plafond envoyé ; `openai-responses` : aucun ; `anthropic-messages` : `max_tokens: 16000` (champ obligatoire du protocole) ; `google-generative-ai` : aucun. Pour les clients : aucun plafond par appel imposé par MYRMIND. Les plafonds propres aux fournisseurs (fenêtre de contexte, sortie maximale) s'appliquent sans être lus par MYRMIND | `openai.mjs`, `clients` |
| **Quotas** | fenêtres d'abonnement lues ou estimées (`quota`), utilisées pour l'éligibilité ; le détail dépend de la source | `quota` |

Les notions suivantes sont **distinctes et ne se convertissent pas** : réservation (jetons estimés d'un appel en cours ou de fin inconnue), estimation (avant l'appel), consommation observée (usage mesuré), consommation inconnue (appel dont la fin n'est pas vue, conservé en réservation), coût pondéré (`WEIGHTS`), coût financier (non calculé), quota (fenêtre d'abonnement), plafond fournisseur, décision d'arrêt (moteur).

**Un budget vérifié entre les appels n'est pas un plafond absolu.** Un appel déjà lancé peut dépasser son estimation ; un appel dont la fin n'est pas vue reste « inconnu » et réservé ; la durée des outils est comptée à part ; le coût en monnaie n'est pas borné, seulement des jetons pondérés ; un fournisseur peut facturer autrement que cette pondération. Le texte utilisateur doit dire « limite vérifiée avant chaque activation, dépassement possible d'un appel » et non « plafond ». La contradiction signalée en D-4 (« pas de plafond strict de jetons » vs « budget appliqué ») se résout ainsi : les deux sont vrais, à des niveaux différents.

## 4. État de la publication

### 4.1 Constats (requête publique de la galerie, 23 déc. 2026, sans compte ni jeton)

| Élément | Constat |
|---|---|
| Identifiant exact | `Andrameleck.curia` (id interne `c17a0faf-3117-4c9f-8267-f0ddab23282c`), nom affiché **MYRMIND** ; `andrameleck.myrmind` : absent ; Open VSX `Andrameleck/curia` : absent (404) |
| Visibilité | drapeaux `validated, public, preview` ; catégorie AI |
| Première publication / dernière mise à jour | 10 déc. 2026 14:45 UTC / 22 déc. 2026 21:44 UTC |
| Versions listées | 19 : 0.1.0, 0.1.1, 0.1.2, 0.1.3, 0.1.7, 0.1.8, 0.1.9, 0.1.15, 0.3.28, 0.3.40, 0.3.59, 0.4.1, 0.5.1, 0.5.2, 0.5.3, 0.5.4, 0.5.5, 0.5.7, **0.6.0** |
| Plateformes | une version universelle ; moteur VS Code `^1.85.0` |
| Statistiques publiques | 315 téléchargements, 8 installations, note 4,4 (non interprétables comme usage réel) |
| README affiché | celui de `vscode/README.md` ; ses liens visent `main` (0.4.0) |
| Releases GitHub | aucune ; ne prouve rien sur le Marketplace |

### 4.2 Preuves reproductibles (VSIX 0.6.0)

Méthode : requête `extensionquery` (filtre `7` = identifiant) sur `marketplace.visualstudio.com/_apis/public/gallery`, puis téléchargement de l'actif `VSIXPackage` de la version 0.6.0. Aucune donnée personnelle ni secret n'est conservée.

| Artefact | Taille | SHA-256 | Commit source (`engine/build.json`) | Heure |
|---|---|---|---|---|
| VSIX publié 0.6.0 (téléchargé) | 727 225 | `b1260d2a288e251658aa09f033fc73d095e02621497a27c99a7cb37f3240b66f` | `ed83389f8661be17cdf27a879b57724409786eb5` | construit le 22 déc. 22:13 (heure locale) |
| `dist/curia-0.6.0-before-20261222224215.vsix` | 727 225 | `b1260d2a288e251658aa09f033fc73d095e02621497a27c99a7cb37f3240b66f` | idem | 22:13 |
| `dist/curia-0.6.0.vsix` (installé localement) | 727 224 | `01bf5c35fc3be6af5709df1423ac4a1c89667cf0130bc17fb52b68056a593129` | `0b6ebfbb1c8b16cae4013eb7defda63ce524722a` | 22:42 |

`engine/build.json` publié : `{"version":"0.6.0","commit":"ed83389…","dirty":false,"skills":"b2fb4415…"}` ; local : même contenu sauf `commit` = `0b6ebfb…`.

**Contenu exécutable.** Les deux VSIX contiennent 232 fichiers. La comparaison fichier par fichier (SHA-256 de chaque entrée de `extension/`) ne relève **qu'une** différence : `engine/build.json`. Le manifeste VSIX est identique hors signature (la signature est ajoutée par le Marketplace). Entre les commits `ed83389` et `0b6ebfb`, `git diff` ne montre aucune différence dans `vscode/`, `core/`, `adapters/`, `app/`, `strategies/`, `scripts/`, `package.json` ni `CHANGELOG.md` : seules des pages de documentation et la fusion #71 diffèrent. **Les deux 0.6.0 ont donc un contenu fonctionnel identique ; ils ne diffèrent que par la métadonnée de construction.** Le changelog embarqué est celui du tag.

Distinctions à tenir : *version fonctionnelle* (0.6.0) ≠ *commit source* (`ed83389` publié, `0b6ebfb` local, tag local `v0.6.0` sur `0b6ebfb`) ≠ *métadonnée de construction* (`build.json`) ≠ *empreinte de l'artefact* ≠ *version publiée* (0.6.0) ≠ *version installée localement* (`code --list-extensions` : `andrameleck.curia@0.6.0`, dossier `~/.vscode-server/extensions` ; un dossier résiduel `andrameleck.curia-0.3.63` subsiste sous `~/.vscode/extensions`, non utilisé, non modifié). **0.6.0 n'est pas republiée pour corriger cette différence.**

### 4.3 Procédure de publication : ce que l'historique permet de dire

| Fait vérifié | Source |
|---|---|
| `publish.yml` et `docs/publication.md` ont été introduits le **21 déc. 2026** dans le même commit `4c0ba51` (« Marketplace publication by hand only… ») ; la règle correspondante d'AGENTS.md est de la même date | `git log --follow` |
| `publish.yml` existe sur `dev` ; il **n'existe pas sur `main`**, branche par défaut ; le seul workflow enregistré dans GitHub est `test` ; aucune exécution de `publish` n'est listée | API GitHub Actions |
| `docs/publication.md` exige que `publish.yml` soit sur `main` pour que GitHub propose son lancement | texte |
| Le CHANGELOG de 0.6.0 dit : « La publication publique n'est pas autorisée par cette version (#61) », alors que la galerie liste 0.6.0 comme publique : **contradiction documentaire** à signaler, non tranchée ici | `CHANGELOG.md`, galerie |
| Les versions 0.1.0 à 0.4.1 sont **antérieures** à cette règle (10 à 19 déc.) ; les versions 0.5.1 à 0.6.0 (22 déc.) lui sont **postérieures** | dates de la galerie |

Conclusions permises : les publications antérieures au 21 déc. ne relèvent pas de cette règle ; pour 0.5.x–0.6.0, **aucune exécution de `publish.yml` n'est retrouvée**. **La procédure réelle utilisée pour 0.5.x et 0.6.0 est inconnue** : elle n'est pas établie par ce qui est consultable, et aucune responsabilité n'est attribuée. Un journal de la galerie ou du compte d'éditeur la préciserait ; il n'a pas été consulté (aucune connexion à un compte).

### 4.4 Proposition de traçabilité des livraisons futures (non appliquée)

1. Le VSIX porte déjà `version`, `commit`, `dirty`, `skills` (`build.json`) : ajouter l'**empreinte SHA-256 du VSIX** et la date de construction à un **registre de livraison** versionné (`docs/` ou dépôt de banc), écrit à la livraison, jamais déduit après coup.
2. Un artefact publié est **celui qui a été installé et testé** : comparer l'empreinte avant publication, et refuser la publication d'un artefact dont l'empreinte diffère de celui du registre (`scripts/publication.mjs` compare déjà le contenu à la galerie).
3. Construction **reproductible** sur un arbre propre au commit annoncé ; `dirty:false` obligatoire.
4. Une différence de seule métadonnée n'impose pas de nouvelle version, mais est consignée au registre.
5. Le README du VSIX renvoie à la documentation **de ce commit** (voir § 5).

## 5. Proposition : documentation versionnée et synchronisation de `main`

Problème : le VSIX ne contient pas `docs/` ; ses liens visent `main` (0.4.0, 123 commits de retard), donc un utilisateur de 0.6.0 lit une documentation d'une autre version, et l'inverse arriverait si `main` avançait sans lien daté.

Stratégie proposée (à valider, **rien n'est exécuté**) :
1. **Liens versionnés** : les liens du README du VSIX visent un tag ou un chemin de version (`.../blob/v0.6.0/docs/...`) fixé à la construction ; une ancienne extension ne pointe jamais vers une documentation incompatible. Le tag `v0.6.0` n'existant pas à distance, cette étape exige une **autorisation explicite de pousser le tag** ; en attendant, un lien vers le SHA du commit livré est possible.
2. **`main` avance par jalon** (règle existante, `vX.Y.0`) ; sa documentation est celle du dernier jalon. Entre deux jalons, la documentation courante est celle de `dev`, et le README de l'extension le dit (« documentation de la version installée »).
3. **Bandeau de version** en tête des pages « référence courante » (« décrit 0.6.x »), contrôlé par un test sans modèle.
4. Toute modification des liens du README du VSIX est une **modification fonctionnelle livrée** : décision de livraison séparée.
Non fait : aucune synchronisation de `main`, aucun tag poussé.
