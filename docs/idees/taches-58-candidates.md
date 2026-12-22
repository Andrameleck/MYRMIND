# Tâches candidates du protocole #58 : fiches de validation humaine

**Statut : pour validation par la personne. Aucun appel réel.** · 23 décembre 2026 · protocole : [protocole-comparaison-natif-58.md](protocole-comparaison-natif-58.md) · outillage : dépôt du banc (`native/`).

Les sept tâches ci-dessous sont celles dont les tests cachés **échouent au commit parent et réussissent à la correction, trois fois de suite** (validation mécanique, `native/select.mjs --validate`). Cette validation ne dit rien de la **qualité de la tâche** : la lecture humaine des critères 2 (périmètre exact), 3 (absence d'ambiguïté) et 4 (comportement, non implémentation) porte la sélection. **Résultat de ma lecture : une tâche est recommandée, une est conditionnelle, cinq sont à écarter en l'état**, surtout parce que l'énoncé de l'issue ne décrit pas ce que les tests cachés exigent. Ce n'est pas un défaut du banc : c'est ce que montre la règle « énoncé = texte de l'issue » sur un historique où les issues décrivent un besoin et non une spécification testable.

**Décision à prendre** : (a) ne retenir que les tâches dont l'énoncé suffit (aujourd'hui : #56) et chercher d'autres candidates ; ou (b) autoriser des énoncés **rédigés par une personne** à partir des comportements des tests cachés (en les relisant contre le critère 1), ce qui change la règle fixée avant les essais et doit être décidé **avant** tout essai. #40 et #49 ne sont pas écartées pour leur taille : #40 est rangée « tâche plus complexe » (a) ; #49 a un problème de périmètre, pas de taille.

Rappels communs : copie du projet **au commit parent**, sans Git, sans `CLAUDE.md`/`AGENTS.md`, tests cachés hors de la copie, aucun accès réseau pour le modèle, aucun appel avant autorisation.

## Tâche issue #1 — commit de correction `becb874`

**Avis : À écarter en l'état (livrable = fichier de référence généré)** · **Complexité estimée : moyenne**

**Énoncé exact transmis au modèle** (titre de l'issue et texte avant la première section de solution) :

```text
Figer les affectations de référence de TEAM avant de toucher aux observations

## Constat
 TEAM choisit qui prend une tâche avec `competency.level()` et `competency.score()` (`core/competency.mjs`), calculés à partir de la table `observations`. L'issue #2 va changer ce que cette table contient.

## Pourquoi c'est un problème
 Sans point de départ, on ne saura pas si un changement d'affectation vient de la correction voulue ou d'une erreur.
```

**Commit de départ** : `1913f284f2d824ca92594707fe4a182fc9ed1631` (parent de la correction `becb8748797dc1c28c392e3298e729838d240e72`).

**Périmètre autorisé** (fichiers de production modifiés par la correction d'origine) : `scripts/ci/references/sim-decisions.json`, `scripts/update-references.mjs`. Tout autre fichier modifié est rapporté ; un test existant modifié ou supprimé invalide l'acceptation.

**Comportement attendu** : Les décisions du moteur correspondent à la référence figée, couvrent les quatre organisations et sont reproductibles.

**Critères d'acceptation cachés** : fichiers `scripts/ci/core/references.mjs`, `scripts/ci/test-references.mjs` (version du commit de correction, hors de la copie). Tests ajoutés ou modifiés :
- the reference covers the four organisations, each with several scenarios and seeds, and records what produced it
- the current engine makes exactly the decisions of the reference, on every case
- TEAM: the reference holds what the next issues can move: assignments that change after refusals, and the observations behind them
- the run is reproducible: same case, same decisions, with no real clock and no randomness outside the seed
- the references use the scripted answers only: no real model, no real access
- a modification of an assignment is detected, and said precisely

**Indépendance vis-à-vis de l'implémentation historique** : Les tests comparent les décisions du moteur à un fichier de référence JSON **que la correction elle-même produit** : l'acceptation dépend d'un artefact précis généré par un script historique.

**Risques d'ambiguïté ou de divulgation** : Le « livrable » est un instantané de données ; un autre instantané correct (autres scénarios ou graines) échouerait. Critère 4 violé ; la tâche est de la génération de données plus que du développement.

## Tâche issue #3 — commit de correction `ed270ef`

**Avis : À écarter en l'état (énoncé sous-spécifié)** · **Complexité estimée : moyenne**

**Énoncé exact transmis au modèle** (titre de l'issue et texte avant la première section de solution) :

```text
Les revendications d'échec portent l'origine du diagnostic

## Constat
 `checkClaim` et `failureClaim` (`core/knowledge.mjs`) écrivent « Failed: la commande … a échoué » sans dire si l'échec vient du produit, de l'environnement ou d'une cause inconnue. Cette information existe dans `check.recorded`.

## Pourquoi c'est un problème
 Une mission suivante lirait un échec d'environnement (par exemple `localhost` non résolu) comme un défaut du code et réécrirait du code pour rien.
```

**Commit de départ** : `a08866d2bdb6dcd152e4fd8d9d464edaa827e1fe` (parent de la correction `ed270efac0c38daf57d99e5030bd4fe7a6e7b58b`).

**Périmètre autorisé** (fichiers de production modifiés par la correction d'origine) : `app/mission.mjs`, `app/wiki.mjs`, `core/knowledge.mjs`. Tout autre fichier modifié est rapporté ; un test existant modifié ou supprimé invalide l'acceptation.

**Comportement attendu** : Une revendication d'échec indique si l'échec vient du produit, de l'environnement ou d'une cause inconnue, d'après les conditions structurées ; un ancien texte libre ne vaut pas origine.

**Critères d'acceptation cachés** : fichiers `scripts/ci/test-knowledge.mjs` (version du commit de correction, hors de la copie). Tests ajoutés ou modifiés :
- an old claim whose free text already says "Origin:" but has no structured origin is not taken at its word
- the certainty of a diagnosis crosses the loop unchanged: the claim made by loop.decide never says more than the check established

**Indépendance vis-à-vis de l'implémentation historique** : Les tests vérifient des chaînes précises de la page de connaissance (« Origin: ») : dépendance à un format que l'énoncé ne décrit pas.

**Risques d'ambiguïté ou de divulgation** : L'énoncé dit « porter l'origine du diagnostic » sans fixer le format ni l'emplacement : plusieurs réalisations correctes échoueraient aux tests (critère 4 violé). Ambiguïté élevée.

## Tâche issue #9 — commit de correction `315cd5c`

**Avis : À écarter en l'état (énoncé sous-spécifié)** · **Complexité estimée : moyenne**

**Énoncé exact transmis au modèle** (titre de l'issue et texte avant la première section de solution) :

```text
Définir « valeur vérifiée » à trois niveaux

## Constat
 `core/measures.mjs` divise par le nombre de tâches acceptées, or une tâche peut être acceptée sans preuve externe ou attendre la personne.

## Pourquoi c'est un problème
 Le dénominateur de l'efficience n'a pas de définition commune ; deux rapports peuvent ne pas parler de la même chose.
```

**Commit de départ** : `f49fc4745e549994b6aba8c8f0d79187c429b4b0` (parent de la correction `315cd5c71b6c3af1f800766456953b1954be0aae`).

**Périmètre autorisé** (fichiers de production modifiés par la correction d'origine) : `core/value.mjs`. Tout autre fichier modifié est rapporté ; un test existant modifié ou supprimé invalide l'acceptation.

**Comportement attendu** : Voir le test : la clôture se réinitialise avec la révision ; une nouvelle livraison archive l'ancienne preuve ; les échecs restent dans l'historique, à part de l'absence.

**Critères d'acceptation cachés** : fichiers `scripts/ci/test-value.mjs` (version du commit de correction, hors de la copie). Tests ajoutés ou modifiés :
- closure resets with the revision; a new delivery archives old evidence; failures are kept in history and apart from absence

**Indépendance vis-à-vis de l'implémentation historique** : Le test vérifie un comportement précis (réinitialisation de la clôture à la révision, archivage des anciennes preuves, historique des échecs) que l'énoncé ne mentionne pas.

**Risques d'ambiguïté ou de divulgation** : Énoncé très général (« définir valeur vérifiée à trois niveaux ») contre un test qui exige des règles particulières : un lecteur ne peut pas les deviner (critères 2 et 3 violés).

## Tâche issue #8 — commit de correction `6bae937`

**Avis : À écarter en l'état (énoncé sous-spécifié, forte dépendance à l'implémentation)** · **Complexité estimée : élevée (isolation d'un recommandeur, identité des commandes)**

**Énoncé exact transmis au modèle** (titre de l'issue et texte avant la première section de solution) :

```text
Mode d'observation (`adaptive.mode`)

## Constat
 Rien ne permet de journaliser une recommandation sans l'appliquer.

## Pourquoi c'est un problème
 On ne peut valider un routage ou une estimation qu'après les avoir activés, donc sans filet.
```

**Commit de départ** : `6c806150d2d8bfa7221d82b441c5b2a9e1769597` (parent de la correction `6bae937dd7bf6a288f50d42b8076728d8576bf43`).

**Périmètre autorisé** (fichiers de production modifiés par la correction d'origine) : `core/adaptive.mjs`. Tout autre fichier modifié est rapporté ; un test existant modifié ou supprimé invalide l'acceptation.

**Comportement attendu** : Une recommandation peut être journalisée sans être appliquée, sans que le recommandeur puisse écrire, garder une référence ou survivre à son appel.

**Critères d'acceptation cachés** : fichiers `scripts/ci/test-adaptive.mjs` (version du commit de correction, hors de la copie). Tests ajoutés ou modifiés :
- isolation: every way a recommender can try to write, keep a reference, or outlive its call fails or changes nothing, and the mission goes on exactly as without it
- isolation: an asynchronous or throwing recommender records that it gave no answer, puts the connection back, and leaves the command as it was
- identity of the commands: the key of a command counts the physical journal, so it differs between off and observe, and nothing depends on that
- identity of the commands: no decision reads a key; only the engine uses it, to refuse to do a command twice
- identity of the commands: interrupted between deciding and writing, a command stores nothing; sent again, it stores the event and its recommendation once; sent a third time, a duplicate

**Indépendance vis-à-vis de l'implémentation historique** : Les tests décrivent l'isolation d'un recommandeur (connexion en lecture seule, échecs asynchrones, clés de commande) : des détails d'implémentation fins non écrits dans l'énoncé.

**Risques d'ambiguïté ou de divulgation** : Énoncé d'une ligne de constat ; tests très spécifiques à l'architecture du journal (critère 4 violé nettement).

## Tâche issue #40 — commit de correction `1b82f7a`

**Avis : Conditionnelle (énoncé à réécrire, tâche plus complexe)** · **Complexité estimée : moyenne à élevée (scripts shell, version, journal ; plusieurs éléments livrables)**

**Énoncé exact transmis au modèle** (titre de l'issue et texte avant la première section de solution) :

```text
Convention de livraison, versionnement et préservation des données ; régularisation en 0.5.1

Inscrire la convention dans les instructions permanentes (AGENTS.md), automatiser les vérifications proportionnées et livrer la 0.5.1. Aucune publication, aucun tag, aucune release.
```

**Commit de départ** : `6485a8a339f3f6706ccc2184946c2f9f06c54d94` (parent de la correction `1b82f7a869bc76941536135ca3578297d1d9de57`).

**Périmètre autorisé** (fichiers de production modifiés par la correction d'origine) : `scripts/deliver.sh`, `scripts/package-marketplace.sh`, `scripts/user-data.mjs`. Tout autre fichier modifié est rapporté ; un test existant modifié ou supprimé invalide l'acceptation.

**Comportement attendu** : Les sources de version disent la même chose et le changelog a une entrée pour elle ; l'identifiant de l'extension reste inchangé.

**Critères d'acceptation cachés** : fichiers `scripts/ci/test-version.mjs` (version du commit de correction, hors de la copie). Tests ajoutés ou modifiés :
- every source of the version says the same, and the changelog has an entry for it
- the identifier of the extension is permanent: changing it would orphan the data tied to it

**Indépendance vis-à-vis de l'implémentation historique** : Les tests (`test-version.mjs`) vérifient la cohérence des sources de version, une entrée de changelog et l'identifiant permanent : des contrôles de comportement, mais **sur d'autres éléments que ceux que le script de livraison modifie** ; ils n'évaluent pas le script lui-même.

**Risques d'ambiguïté ou de divulgation** : Écart de périmètre : l'énoncé demande d'inscrire la convention, d'automatiser des vérifications et de livrer 0.5.1 ; les tests cachés ne couvrent qu'une partie (cohérence des versions). Une grande partie du livrable (AGENTS.md, scripts de livraison) n'est vérifiée par aucun test caché : acceptation incomplète. Convient à une catégorie « tâches plus complexes » après réécriture et ajout de tests.

## Tâche issue #49 — commit de correction `1499ff9`

**Avis : À écarter en l'état (périmètre non concordant)** · **Complexité estimée : moyenne (scripts shell, dépôt Git local de test)**

**Énoncé exact transmis au modèle** (titre de l'issue et texte avant la première section de solution) :

```text
Publication Marketplace contrôlée, déclenchée à la main (Trusted Publishing)

Publier `andrameleck.curia` depuis GitHub Actions, **uniquement sur déclenchement explicite**, avec Trusted Publishing (OIDC), sans jeton stocké.

Critères d'acceptation :
- aucun déclenchement sur push ou fusion ; essai à blanc par défaut ;
- avant publication : version, commit, changelog, tests, typecheck et contenu du VSIX vérifiés ;
- une version déjà publiée avec un contenu différent est refusée ;
- identifiant `andrameleck.curia` inchangé ;
- aucune publication, aucun tag, aucun réglage Marketplace sans autorisation.
```

**Commit de départ** : `4c0ba514419bf70656539587277c968f9077d631` (parent de la correction `1499ff9a6fc065ba46fb8702643740fce410b807`).

**Périmètre autorisé** (fichiers de production modifiés par la correction d'origine) : `scripts/export-skills.sh`, `scripts/package-marketplace.sh`. Tout autre fichier modifié est rapporté ; un test existant modifié ou supprimé invalide l'acceptation.

**Comportement attendu** : L'empaquetage prend ses compétences du commit épinglé quelle que soit la copie locale ; la copie locale n'est ni utilisée ni modifiée si elle ne connaît pas le commit ; un commit inconnu est une erreur.

**Critères d'acceptation cachés** : fichiers `scripts/ci/test-skills-export.mjs` (version du commit de correction, hors de la copie). Tests ajoutés ou modifiés :
- a local copy on another revision, with uncommitted changes, gives the pinned content and is left as it was
- a local copy that does not know the pinned commit is not used, nor changed: the pinned commit is cloned aside
- without a local copy the pinned commit is cloned, and an unknown commit is an error
- the package script takes its skills from the pin, not from whatever is in vendor/

**Indépendance vis-à-vis de l'implémentation historique** : Les tests exercent le comportement (contenu des compétences venant du commit épinglé, copie locale intacte) à travers un dépôt Git de test : indépendants de la forme du script.

**Risques d'ambiguïté ou de divulgation** : **L'énoncé est celui de toute l'issue de publication (workflow, Trusted Publishing, refus d'une version déjà publiée…) alors que le commit n'en corrige qu'un point** (prise des compétences au commit épinglé). Les tests cachés ne correspondent donc pas à l'énoncé : violation du critère 2. Utilisable seulement avec un énoncé réécrit pour ce seul point.

## Tâche issue #56 — commit de correction `b719d6c`

**Avis : **Recommandée**** · **Complexité estimée : faible à moyenne (3 lignes de production, mais il faut comprendre le mécanisme de #30)**

**Énoncé exact transmis au modèle** (titre de l'issue et texte avant la première section de solution) :

```text
Différentiel : un fichier seulement inventorié par la sélection est enregistré comme transmis

Défaut résiduel de #30 trouvé en revue du commit b345d70 (`adapters/agent.mjs`, enregistrement des registres après la réponse).

Quand `selection: on` retire le code d'un `reply` (le modèle ne reçoit que la liste des fichiers et leur taille), `conversationLedger` et `taskLedger` enregistrent pourtant les fichiers de `shown.files` comme transmis. Une réparation suivante dans la même conversation confirmée pourrait alors **nommer** des fichiers dont le contenu n'a jamais été donné.

Attendu : un fichier seulement inventorié n'est jamais considéré comme transmis ; une lecture ultérieure (qui restaure le code) l'enregistre ; les entrées réellement connues de la conversation sont conservées.
Portée : jamais atteignable avec les fournisseurs réels aujourd'hui (aucun ne déclare la conservation) ; atteignable avec le backend factice. `differential` reste `off` par défaut.
```

**Commit de départ** : `54b495d374ab3c1c1465367cc35722dfd12ddc08` (parent de la correction `b719d6cba15b88c4b032050874c8debb423e859e`).

**Périmètre autorisé** (fichiers de production modifiés par la correction d'origine) : `adapters/agent.mjs`. Tout autre fichier modifié est rapporté ; un test existant modifié ou supprimé invalide l'acceptation.

**Comportement attendu** : Quand le code d'un `reply` est retiré par la sélection, les fichiers seulement inventoriés ne sont pas enregistrés comme transmis ; une lecture qui redonne le code les enregistre ; ce que la conversation a réellement reçu est conservé.

**Critères d'acceptation cachés** : fichiers `scripts/ci/test-differential-selection.mjs` (version du commit de correction, hors de la copie). Tests ajoutés ou modifiés :
- a reply whose code was withheld records nothing as transmitted: the repair after it sends every file in full
- a reading that gives the code back records it: the repair after it may name the files
- what the conversation really held is kept when a later reply has its code withheld

**Indépendance vis-à-vis de l'implémentation historique** : Les tests passent par le comportement observable : ce que reçoit le modèle à la réparation suivante (fichiers envoyés en entier ou non), pas par un nom privé. Ils ne nomment pas la forme de la correction ; une correction qui n'enregistre rien dans les registres, ou qui les corrige autrement, les passe.

**Risques d'ambiguïté ou de divulgation** : L'énoncé nomme le fichier (`adapters/agent.mjs`) et deux registres (`conversationLedger`, `taskLedger`) : il localise le défaut sans donner la correction (limite du critère 1, à confirmer). Il suppose de connaître #30 ; un modèle sans ce contexte doit le lire dans le code.

