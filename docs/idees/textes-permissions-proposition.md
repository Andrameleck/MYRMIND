# #82 — Proposition de correction des textes des niveaux d'autorisation et du consentement

Statut : **proposition pour validation**. Aucun texte embarqué n'est modifié ; aucune permission du moteur n'est élargie. Issue : #82 (milestone 0.7.0). Fondement : investigation sur `full` (PR #79) et décision du mainteneur : `project`, `auto`, `full` déterminent les **modalités d'exécution autorisées** ; ils ne suppriment pas les protections fondamentales ; le comportement actuel est conservé.

## 1. Ce que fait le code (rappel)

| Niveau | managed | hybrid | native |
|---|---|---|---|
| `project` | oui | non | non |
| `auto` | oui | oui | non |
| `full` | oui | oui | oui |

`hybrid` : un client (Claude Code, Codex) utilise ses outils dans une **copie privée en lecture seule**. `native` : idem dans une **copie privée écrivable**, dont les changements sont comparés à l'original avant application. Dans les deux cas le client tourne dans l'enceinte bubblewrap de MYRMIND (Linux), sans accès direct au réseau externe, avec ses propres approbations et son propre confinement désactivés au profit de l'enceinte. Les accès par API n'ont pas d'outils. Limites connues : #61 (identifiants), #18.

## 2. Noms affichés (décision du mainteneur)

| Identifiant technique (inchangé) | Nom affiché actuel | Nom affiché proposé |
|---|---|---|
| `project` | Project only | **Managed access** |
| `auto` | Approve for me | **Hybrid access allowed** |
| `full` | Full access | **Native access allowed** |

Les identifiants, les valeurs enregistrées dans `config.json` et les comportements associés ne changent pas ; aucune migration. Les niveaux représentent les **modalités d'exécution admissibles**, non l'obligation d'utiliser la plus permissive. Dans les textes, « access » est toujours qualifié : *execution modality* (managed, hybrid, native) lorsqu'il s'agit de la manière d'agir sur le projet, *access method* lorsqu'il s'agit du moyen d'atteindre un modèle (abonnement ou API). La lisibilité des noms dans l'interface réelle est à vérifier à l'implémentation (largeur du sélecteur, infobulle, consentement).

## 3. Textes actuels et propositions

Principes : (1) les contrôles de MYRMIND sont distingués : *contrôles d'application* (comparaison avec l'original, périmètre d'écriture), *vérifications fonctionnelles* (tests du projet) et *contrôles de sécurité* ; aucun n'est présenté comme une validation générale de la sûreté ou de la qualité d'une modification ; (2) approbations du client (désactivées dans l'enceinte) et approbations de MYRMIND (`myrmind.approval`) sont distinguées ; (3) la copie privée n'est pas une isolation complète de tout ce que le client peut atteindre ; (4) l'absence d'accès direct au réseau externe n'exclut pas la transmission par le canal autorisé vers le fournisseur ; (5) les capacités diffèrent selon le client et le moyen d'accès ; (6) la limite #61 est signalée dès que des outils de client sont admissibles, donc pour `auto` **et** `full`, sans présenter une fuite réelle constatée.

Phrase de limite commune (« Known limit »), à placer pour `auto` et `full` : « In tests with a stand-in client, tools running in the client's sandbox could reach the login the client uses; how this plays out in a real signed-in session has not been evaluated, and the separation prototypes are not part of MYRMIND (see issue #61). No leak of real credentials has been observed. »

| Emplacement | Texte actuel | Problème | Proposition (anglais) |
|---|---|---|---|
| `vscode/media/main.js` l. 441, `project` | « Project only » : « Changes files in the open project and in the folders you allow, nowhere else. Claude agents edit files but do not run commands. » | décrit l'ancienne architecture | **Managed access.** « Models answer and MYRMIND carries out every step, changing only the open project and the folders you allow. Clients such as Claude Code or Codex get no tools of their own. This is the most restrictive choice of execution modality, not a general guarantee of safety. » |
| id., `auto` | « Approve for me » : « Same limits. Claude and Codex agents also get their risky actions reviewed automatically, so they can run commands without asking you. » | décrit une revue automatique inexistante dans ce sens ; ne dit pas « copie en lecture seule » | **Hybrid access allowed.** « Also allows the hybrid execution modality: a Claude or Codex client may read, search and run commands with its own tools in a private, read-only copy of the project. It cannot change your project; MYRMIND applies changes through its own application checks. The client's own approval prompts are off inside MYRMIND's sandbox (MYRMIND's approval setting is separate). The copy is not a full isolation: the client keeps its authorised channel to its provider. Known limit: …» |
| id., `full` | « Full access » : « No sandbox, no approval: any command, any file of this computer, and the internet. » | **faux** | **Native access allowed.** « Also allows the native execution modality: a client may change files, with its own tools, in a private, writable copy of the project. MYRMIND compares the changes with the original and applies them within its write limits; this is not a check that they are correct or safe, which your project's tests may or may not cover. Clients stay inside MYRMIND's sandbox, with their own approvals off; they have no direct access to the external network, but data can still travel through the authorised channel to the provider. A level allows modalities; it does not oblige their use. Known limit: …» |
| `vscode/panel.js` l. 233, consentement `full` | « Let the clients of your subscriptions act with their own tools in a private copy of the project? This is the widest level. » | incomplet | « Allow the native execution modality? Clients of your subscriptions could then change files with their own tools in a private, writable copy of the project. MYRMIND compares and applies the changes within its write limits (this is not a check of their quality or safety). Clients stay in MYRMIND's sandbox with their own approvals off, and keep their authorised channel to the provider. Known limit: … You can lower this level at any time. » |
| id., consentement `auto` | « Let the clients of your subscriptions read the project with their own tools in a private copy? » | « read » trop restrictif ; limite absente | « Allow the hybrid execution modality? Clients of your subscriptions could then read, search and run commands with their own tools in a private, read-only copy of the project. Changes still go through MYRMIND's application checks. Known limit: … You can lower this level at any time. » |
| `vscode/README.md` l. 40–41 | « **Approve for me**: … **Full access**: … » | noms et contenu | reprendre les trois descriptions ci-dessus avec les nouveaux noms, plus : « These levels choose which execution modalities are allowed; none of them switches the sandbox off. Which capabilities a modality gives depends on the access method: API accesses have no tools. » |
| `main.js` l. 958, modalités | « Hybrid: a client may read the project » ; « Native: a client acts with its own tools » | incomplet | « Hybrid: a client uses its own tools in a read-only copy » ; « Native: a client uses its own tools in a writable copy » ; « Managed: MYRMIND carries out every step » |
| `package.json` `myrmind.permissions`/`myrmind.modality` | à relire à l'implémentation | — | harmoniser les noms et ajouter « read-only copy » / « writable copy » |
| `docs/configuration.md` § Permissions | table `full` | incomplet | nouveaux noms, distinction lecture seule / écrivable, renvoi aux limites |
| `docs/capacites.md` | « Accès réseau : jamais offert » | absolu | « pas d'accès direct au réseau externe depuis l'enceinte ; un canal autorisé vers le fournisseur de l'abonnement » |

## 4. Justification

Chaque phrase proposée correspond à une ligne vérifiée du code (`app/userconfig.mjs`, `adapters/sandbox.mjs`, `adapters/agent.mjs`, `adapters/backends/claude.mjs` et `codex.mjs`). Aucune ne présente les identifiants comme déjà protégés : F0 a observé des voies ouvertes dans l'architecture actuelle avec un client de substitution ; S2b (F1) est un prototype non intégré.

## 5. Fichiers concernés

`vscode/media/main.js`, `vscode/panel.js`, `vscode/README.md` (distribué dans le VSIX), éventuellement `vscode/package.json`, `docs/configuration.md`, `docs/capacites.md`, et le README racine si l'on y reprend les niveaux.

## 6. Tests nécessaires

Les tests doivent vérifier le **comportement et la cohérence des informations affichées**, pas seulement l'absence de quelques chaînes :
1. une table unique (niveau → modalités admissibles → nom affiché → description) dont l'interface, le consentement, le README de l'extension et la documentation tirent leurs libellés, et un test qui la compare à `MODALITIES` de `app/userconfig.mjs` ;
2. les identifiants enregistrés restent `project|auto|full` : une configuration existante se charge, s'affiche avec le nouveau nom et s'enregistre sans changement de valeur ;
3. chaque niveau expose exactement les modalités attendues (comportement du moteur inchangé) ;
4. le consentement s'ouvre pour toute **élévation** vers `auto` et vers `full`, jamais lors d'une baisse, et contient la limite #61 dans les deux cas ;
5. aucune description n'affirme un comportement que le code contredit (réseau, sandbox, approbation) : contrôle par propriétés (mentions obligatoires, formulations absolues interdites) ;
6. lisibilité : longueur des libellés compatible avec le sélecteur de l'interface (vérifiée contre le substitut de VS Code).

## 7. Stratégie de livraison

Modification de fichiers distribués dans le VSIX et de textes de l'application : **livraison fonctionnelle** (nouvelle version `X.Y.n`, entrée de changelog, `scripts/deliver.sh`, vérification que les données utilisateur sont inchangées). Rattachée à #82 dans le milestone 0.7.0. Le moteur et ses permissions ne changent pas. Rien n'est implémenté ni livré avant validation.
