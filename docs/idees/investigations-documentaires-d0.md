# Investigations documentaires (D0, suite) — `full`, `routing: adaptive`, budgets, publication, synchronisation de la documentation

Statut : **investigation non fonctionnelle**, 23 déc. 2026, sur `dev` à `51088d9`. Lecture du code et des textes embarqués, plus une requête publique en lecture seule de la galerie du Marketplace. Aucun appel de modèle, aucun identifiant lu, aucune connexion à un compte d'éditeur, aucun changement de code. « Non évalué » signifie que le comportement n'a pas pu être établi ici.

## 1. Niveau d'autorisation `full`

### 1.1 Ce que le code établit

- Le niveau n'ouvre **que des modalités** : `project` → `managed` ; `auto` → `managed`, `hybrid` ; `full` → `managed`, `hybrid`, `native` (`app/userconfig.mjs`, `MODALITIES`). Inconnu → `managed` seul.
- Un client (Claude Code, Codex) n'est lancé que si `confined()` est vrai, c'est-à-dire **Linux et `/usr/bin/bwrap`** (`adapters/sandbox.mjs`) ; sinon les adaptateurs refusent (`this access needs the Linux sandbox`). Il n'existe pas de chemin d'exécution de client hors de cet enclos dans le code.
- L'enclos (`clientArgs`) : `--unshare-all` (donc **pas de réseau**), `--clearenv`, système en lecture seule, répertoire personnel privé, **un seul socket** vers un proxy qui n'accepte que les hôtes de l'abonnement ; le paquet public d'API payante n'en fait pas partie.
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
| Réseau | aucun dans l'enclos ; un socket vers un proxy limité à des hôtes d'abonnement | `sandbox.mjs`, `provider.mjs` | F0/F1 (réseau fermé, sentinelles) | exfiltration vers un hôte autorisé non évaluée hors F1 | `docs/capacites.md` : « Accès réseau : jamais offert » ; interface : « and the internet » | corriger l'interface |
| Approbations | aucune demande côté client (contournement des approbations *dans l'enclos*) ; l'approbation de MYRMIND porte sur les actions coûteuses (`myrmind.approval`) | `claude.mjs`, `codex.mjs`, `ops` | — | « approval » désigne deux choses | « no approval » | distinguer approbation du client et approbation MYRMIND |
| Protections du client | désactivées volontairement (Codex) ou contournées (Claude `bypassPermissions`) | adaptateurs | — | dépend à 100 % de l'enclos | non dit | le dire |
| Protections MYRMIND | enclos, copie privée, comparaison, `.git` exclu, identifiants hors enclos (F0 : 17 routes fermées sur l'architecture actuelle, avec limites) | F0, F1 | F0 | limites de #61 | README : « credentials never extracted or copied » | qualifier par #61 |
| Comportement de `full` hors Linux | non évalué | — | — | — | — | non évalué |

### 1.3 Conclusion de l'investigation

Trois textes se contredisent. **Le code ne justifie pas** « No sandbox … any file of this computer, and the internet » : il accorde `native`, qui reste dans l'enclos, sans réseau, dans une copie. Deux explications sont possibles et ne sont pas tranchées ici : texte hérité d'une version antérieure (`docs/matrice-parite.md` parle de niveaux « jamais plus larges qu'avant »), ou intention d'un niveau plus large non implémentée. **Décision du mainteneur requise** avant toute correction du texte embarqué (livraison fonctionnelle, VSIX). Tant que ce n'est pas fait, la documentation du dépôt peut dire ce que fait le code, et l'écart avec l'interface est consigné comme limite connue.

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

C'est donc une **heuristique de lissage de taux de succès** (de type apprentissage léger), réglée par l'utilisateur, **non** un mécanisme ADAPTIVE et **non** validée. L'issue #16 (apprentissage du routage) reste différée : elle demande que l'activation d'un routage appris soit précédée d'une validation. Proposition de texte : « `adaptive` : classe les ressources admissibles en combinant un a priori de qualité et le taux de succès observé par modèle et domaine. Réglage expérimental, sans bénéfice démontré. »

## 3. Garanties de budget

| Notion | Ce que c'est | Source |
|---|---|---|
| **Limite configurée** | `myrmind.budget` : jetons pondérés (`input` 1, `cacheRead` 0,1, `cacheWrite` 1, `output` 5), `maxModelCalls`, `maxActivations`, `maxConcurrent`, durée d'outils ; défaut 200 000 jetons, 60 activations, 3 en parallèle, 20 appels | `app/mission.mjs`, `core/resources.mjs` |
| **Estimation** | avant un appel, une réservation (`estimate`) est ajoutée au compte ; elle reste réservée tant que la fin de l'appel est inconnue (`running`, `unknown`) | `ledger` |
| **Mesure** | après l'appel, `charged` = usage mesuré pondéré, si le fournisseur le renvoie ; sinon la source est marquée comme estimée | `activations.mjs`, `weigh` |
| **Décision d'arrêt du moteur** | refus d'une activation si `dépensé + réservé + estimation > limite` ; au-delà de 85 % seuls vérification et clôture ; la boucle s'arrête si le reste est inférieur à une marge sur le coût moyen par appel ; statut `BUDGET_EXHAUSTED` | `resources.mjs`, `loop.mjs`, `runtime.mjs` |
| **Plafond du fournisseur** | l'accès par API envoie `max_tokens: 16000` (chat/completions) ; pour les clients, aucun plafond par appel n'est imposé par MYRMIND | `openai.mjs` |
| **Quotas** | fenêtres d'abonnement lues ou estimées (`quota`), utilisées pour l'éligibilité ; le détail dépend de la source | `quota` |

**Un budget vérifié entre les appels n'est pas un plafond absolu.** Un appel déjà lancé peut dépasser son estimation ; un appel dont la fin n'est pas vue reste « inconnu » et réservé ; la durée des outils est comptée à part ; le coût en monnaie n'est pas borné, seulement des jetons pondérés ; un fournisseur peut facturer autrement que cette pondération. Le texte utilisateur doit dire « limite vérifiée avant chaque activation, dépassement possible d'un appel » et non « plafond ». La contradiction signalée en D-4 (« pas de plafond strict de jetons » vs « budget appliqué ») se résout ainsi : les deux sont vrais, à des niveaux différents.

## 4. État de la publication

Constat par **requête publique de la galerie**, le 23 déc. 2026, sans compte ni jeton :

| Élément | Constat |
|---|---|
| Fiche | publiée, visible, drapeaux `validated, public, preview` |
| Identifiant exact | `Andrameleck.curia` (le nom affiché est **MYRMIND**) ; `andrameleck.myrmind` : **absent** |
| Première publication | 10 déc. 2026 ; dernière mise à jour 22 déc. 2026 21:44 UTC |
| Versions | 19 versions listées, de 0.1.0 à **0.6.0** (versions intermédiaires non contiguës) |
| Plateformes | une seule version universelle ; moteur VS Code `^1.85.0` |
| Statistiques publiques | 315 téléchargements, 8 installations, note 4,4 (les chiffres publics ne distinguent pas les usages de test) |
| Contenu de 0.6.0 | octet pour octet le même VSIX que `dist/curia-0.6.0-before-20261222224215.vsix` ; il diffère du `dist/curia-0.6.0.vsix` actuel **par un seul fichier**, `engine/build.json` (métadonnée de construction) |
| README affiché | celui de `vscode/README.md` (identique) ; ses liens visent la branche `main` (0.4.0) |
| Open VSX | `Andrameleck/curia` : **absent** (404) |
| Releases GitHub | aucune ; ne prouvait rien |
| Installation locale | `code --list-extensions` : `andrameleck.curia@0.6.0` (dossier `~/.vscode-server/extensions`) ; un dossier résiduel `~/.vscode/extensions/andrameleck.curia-0.3.63` existe encore, non utilisé par la commande ; rien n'y est modifié |

Points à signaler : (a) le Marketplace **publie déjà** MYRMIND : A-6 (« Install MYRMIND from the Extensions view ») n'est pas une promesse sans objet ; (b) `docs/publication.md` décrit une publication par `publish.yml`, mais ce fichier **n'existe pas sur `main`** (le seul workflow de la branche par défaut est `test`) et aucune exécution de `publish` n'est listée : les versions publiées l'ont donc été par une autre voie, **non documentée dans le dépôt** — la règle « publication uniquement par `publish.yml` » (AGENTS.md) et l'état réel sont à réconcilier ; (c) le contenu publié en 0.6.0 est la construction de 22:13, pas celle de 22:42. Cette investigation n'a pas identifié qui ou quoi a publié ; elle ne le suppose pas.

## 5. Proposition : documentation versionnée et synchronisation de `main`

Problème : le VSIX ne contient pas `docs/` ; ses liens visent `main` (0.4.0, 123 commits de retard), donc un utilisateur de 0.6.0 lit une documentation d'une autre version, et l'inverse arriverait si `main` avançait sans lien daté.

Stratégie proposée (à valider, **rien n'est exécuté**) :
1. **Liens versionnés** : les liens du README du VSIX visent un tag ou un chemin de version (`.../blob/v0.6.0/docs/...`) fixé à la construction ; une ancienne extension ne pointe jamais vers une documentation incompatible. Le tag `v0.6.0` n'existant pas à distance, cette étape exige une **autorisation explicite de pousser le tag** ; en attendant, un lien vers le SHA du commit livré est possible.
2. **`main` avance par jalon** (règle existante, `vX.Y.0`) ; sa documentation est celle du dernier jalon. Entre deux jalons, la documentation courante est celle de `dev`, et le README de l'extension le dit (« documentation de la version installée »).
3. **Bandeau de version** en tête des pages « référence courante » (« décrit 0.6.x »), contrôlé par un test sans modèle.
4. Toute modification des liens du README du VSIX est une **modification fonctionnelle livrée** : décision de livraison séparée.
Non fait : aucune synchronisation de `main`, aucun tag poussé.
