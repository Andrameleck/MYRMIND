# #82 — Proposition de correction des textes des niveaux d'autorisation et du consentement

Statut : **proposition pour validation**. Aucun texte embarqué n'est modifié ; aucune permission du moteur n'est élargie. Issue : #82 (milestone 0.7.0). Fondement : investigation sur `full` (PR #79) et décision du mainteneur : `project`, `auto`, `full` déterminent les **modalités d'exécution autorisées** ; ils ne suppriment pas les protections fondamentales ; le comportement actuel est conservé.

## 1. Ce que fait le code (rappel)

| Niveau | managed | hybrid | native |
|---|---|---|---|
| `project` | oui | non | non |
| `auto` | oui | oui | non |
| `full` | oui | oui | oui |

`hybrid` : un client (Claude Code, Codex) utilise ses outils dans une **copie privée en lecture seule**. `native` : idem dans une **copie privée écrivable**, dont les changements sont comparés à l'original avant application. Dans les deux cas le client tourne dans l'enceinte bubblewrap de MYRMIND (Linux), sans accès direct au réseau externe, avec ses propres approbations et son propre confinement désactivés au profit de l'enceinte. Les accès par API n'ont pas d'outils. Limites connues : #61 (identifiants), #18.

## 2. Textes actuels et propositions

| Emplacement | Texte actuel | Problème | Proposition (anglais) |
|---|---|---|---|
| `vscode/media/main.js` l. 441, `project` | « Changes files in the open project and in the folders you allow, nowhere else. Claude agents edit files but do not run commands. » | décrit l'ancienne architecture ; ne dit pas que les clients n'ont pas d'outils | « The models answer and MYRMIND carries out every step, changing only the open project and the folders you allow. Clients get no tools of their own. » |
| id., `auto` | « Same limits. Claude and Codex agents also get their risky actions reviewed automatically, so they can run commands without asking you. » | parle d'une revue automatique qui n'existe pas dans ce sens ; ne dit pas que la copie est en lecture seule | « Adds hybrid access: a Claude or Codex client may read, search and run commands with its own tools in a private, read-only copy of the project. It cannot change your project; MYRMIND applies changes after its own checks. » |
| id., `full` | « No sandbox, no approval: any command, any file of this computer, and the internet. » | **faux** : le client reste dans l'enceinte, sans accès direct au réseau externe, dans une copie | « Adds native access: a client may also change files in a private, writable copy of the project. Changes reach your project only after MYRMIND compares them with the original and checks them. Clients still run inside MYRMIND's sandbox, with their own approvals and sandbox switched off in its favour. This is a wider choice of access, not a removal of protections; known security limits remain, notably around the login a client runs with (#61). » |
| `vscode/panel.js` l. 233, consentement `full` | « Let the clients of your subscriptions act with their own tools in a private copy of the project? This is the widest level. » + « Changes still go through MYRMIND's checks. You can lower this level at any time. » | correct mais incomplet : ne dit ni la copie écrivable, ni les limites | « Let the clients of your subscriptions change files with their own tools, in a private, writable copy of the project? Changes still go through MYRMIND's checks and the clients stay in its sandbox. Known security limits remain (credentials of the client's login are not yet proven out of its tools' reach). You can lower this level at any time. » |
| id., consentement `auto` | « Let the clients of your subscriptions read the project with their own tools in a private copy? » | « read » est trop restrictif : le client peut aussi lancer des commandes dans la copie | « Let the clients of your subscriptions read, search and run commands with their own tools in a private, read-only copy of the project? Changes still go through MYRMIND's checks. » |
| `vscode/README.md` l. 40–41 | « **Approve for me**: a client may read the project with its own tools in a private copy. **Full access**: a client may act with its own tools in a private copy. » | proche du code mais ne distingue ni lecture seule / écrivable ni limites | reprendre les phrases `auto` et `full` ci-dessus, plus : « These levels choose what kinds of access are allowed; none of them switches the sandbox off. » |
| `main.js` l. 958, modalités | « Hybrid: a client may read the project » ; « Native: a client acts with its own tools » | acceptable ; « read » incomplet | « Hybrid: a client uses its own tools in a read-only copy » ; « Native: a client uses its own tools in a writable copy » |
| `package.json` `myrmind.modality` | « `native`: the client's own tools, in a private copy … `hybrid`: its tools to look around, MYRMIND to change. » | correct | inchangé (ajouter « read-only copy » / « writable copy » facultatif) |
| `docs/configuration.md` § Permissions | table `full` : « a client may act with its own tools in a private copy » | correct, incomplet | ajouter la distinction lecture seule / écrivable et le renvoi aux limites |
| `docs/capacites.md` | « Accès réseau : jamais offert » | absolu | « pas d'accès direct au réseau externe depuis l'enceinte ; un canal vers le fournisseur de l'abonnement » |

Noms des niveaux (« Approve for me », « Full access ») : ils peuvent laisser croire à une approbation ou à un accès sans limite. **Non modifiés ici** : un changement de nom touche l'interface et la documentation ; décision à prendre séparément. Option : « Project only / Read with client tools / Edit with client tools ».

## 3. Justification

Chaque phrase proposée correspond à une ligne vérifiée du code (`app/userconfig.mjs`, `adapters/sandbox.mjs`, `adapters/agent.mjs`, `adapters/backends/claude.mjs` et `codex.mjs`). Aucune ne présente les identifiants comme déjà protégés : F0 a observé des voies ouvertes dans l'architecture actuelle avec un client de substitution ; S2b (F1) est un prototype non intégré.

## 4. Fichiers concernés

`vscode/media/main.js`, `vscode/panel.js`, `vscode/README.md` (distribué dans le VSIX), éventuellement `vscode/package.json`, `docs/configuration.md`, `docs/capacites.md`, et le README racine si l'on y reprend les niveaux.

## 5. Tests nécessaires

Les tests existants de configuration (`test-userconfig.mjs`) et de l'interface contre un substitut de VS Code ne dépendent pas des chaînes ; vérifier par recherche qu'aucun test n'en cite le texte. Ajouter un test déterministe qui compare la table des modalités affichée à `MODALITIES` (pour qu'un futur changement du code fasse échouer un texte devenu faux), et un contrôle d'absence des formules « No sandbox », « any file of this computer » et « and the internet ».

## 6. Stratégie de livraison

Modification de fichiers distribués dans le VSIX et de textes de l'application : **livraison fonctionnelle** (nouvelle version `X.Y.n`, entrée de changelog, `scripts/deliver.sh`, vérification que les données utilisateur sont inchangées). Rattachée à #82 dans le milestone 0.7.0. Le moteur et ses permissions ne changent pas. Rien n'est implémenté ni livré avant validation.
