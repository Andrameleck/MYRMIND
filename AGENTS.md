# MYRMIND — règles permanentes du dépôt

Ces règles valent pour **tout agent et tout contributeur**, quel que soit le modèle ou le fournisseur. Elles priment sur les habitudes par défaut d'un outil. En cas de doute entre aller vite et préserver les données de l'utilisateur, préserver les données.

## Git et GitHub
- Branches par issue (`<numéro>-<sujet>`, créées depuis `dev`), commits qui décrivent la modification, PR vers `dev` liées à l'issue, revue et validation avant fusion. `main` n'est modifiée qu'à la demande explicite.
- Jalons GitHub = versions cibles.
- **Pas de numéro de version intermédiaire** dans les noms de branches, messages de commit ou titres de PR ; **pas de tag ni de release** par version intermédiaire.
- Publication Marketplace : uniquement par `.github/workflows/publish.yml` (`docs/publication.md`). **Tant que `.github/publication.json` porte `"enabled": false`, rien n'est envoyé.** Passer à `true` et choisir `firstVersion` exigent l'autorisation explicite du propriétaire.
- Une fois cette activation approuvée, intégrer une nouvelle version éligible (`dev` : `X.Y.n`, `n > 0` ; `main` : jalon `X.Y.0` terminé et validé ; au moins `firstVersion`) **vaut autorisation de la publier**, après réussite de tous les contrôles du commit fusionné : une telle fusion se décide comme une publication. Version inchangée : aucun envoi.
- Un tag `vX.Y.0` désigne un jalon terminé et validé. Releases publiques : **seulement sur autorisation explicite**. Marketplace : règle ci-dessus.
- Aucune mention d'assistant (`Co-Authored-By`, « Generated with … ») dans les commits et les PR.

## Version
- `X.Y.0` : jalon `X.Y.0` terminé (toutes ses issues closes, critères d'acceptation satisfaits). Ne jamais y passer avant.
- `X.Y.1`, `X.Y.2`… : chaque mise à jour fonctionnelle pendant le développement du jalon suivant, **nouvelles fonctionnalités comprises**. Pas de suffixe alpha/beta/rc.
- Documentation seule ou tests sans changement fonctionnel : pas de nouvelle version. La clôture d'un jalon produit toujours sa version finale.
- Sources synchronisées : `vscode/package.json`, `package.json`, `package-lock.json`, `CHANGELOG.md` (contrôle : `scripts/ci/test-version.mjs`).

## Livraison (systématique, sans qu'on la demande)
1. La PR fonctionnelle porte, avant sa fusion, la nouvelle version et l'entrée du changelog.
2. **Chaque mise à jour fonctionnelle est installée dans VS Code dès qu'elle est prête**, sans attendre la fusion, puis de nouveau après fusion dans `dev` si le contenu a changé : `bash scripts/deliver.sh` depuis un arbre propre. Une consigne de l'utilisateur qui suspend une livraison prime. Il lance suite complète et typecheck, construit le VSIX autonome, vérifie contenu et version, relève l'empreinte des données utilisateur, installe, vérifie la version installée et que les données n'ont pas changé.
3. Une étape en échec = mise à jour **non terminée**.
- Périmètre du contrôle des données : celui qu'affiche `scripts/user-data.mjs` ; l'état propre à VS Code (workspaceState, globalState, secrets) n'en fait pas partie.
- Outil de packaging verrouillé dans `tools/vsce/package-lock.json`.
- VSIX : `dist/curia-<version>.vsix`, jamais dans Git, ne jamais supprimer les anciens sans politique explicite.
- `scripts/install-extension.sh` installe une version liée au dépôt : pour le développement seulement, pas pour une livraison.
- Ne pas installer pendant une mission active (attendre ou suspendre).

## Maintenance du dépôt
- **Branches de travail** : les supprimer, en local et sur le dépôt distant, après fusion **et** vérification que leur commit de tête est accessible depuis `dev` (`git merge-base --is-ancestor <branche> origin/dev`). Jamais de suppression forcée pour contourner une vérification d'intégration échouée ; une branche dont le commit n'est pas accessible est archivée par un tag `archive/<nom>` avant toute suppression.
- **Archivage ≠ autorisation** : archiver une branche non intégrée (tag `archive/<nom>`) ne vaut pas autorisation de la supprimer. Supprimer une branche contenant du travail absent de `dev` exige une décision explicite de l'utilisateur et sa justification, consignée.
- **Tags distants** : créer ou publier un tag sur le dépôt distant exige une autorisation explicite (les tags de jalon `vX.Y.0` suivent en plus la règle des releases). Les tags `archive/*` et `restore/*` ne sont jamais déplacés ni supprimés.
- **Sauvegardes d'historique** (bundles, miroirs, branches `backup-*`) : **locales**, jamais publiées automatiquement ; leur publication exige une autorisation explicite.
- **Conserver** : `main`, `dev`, toute branche contenant du travail non intégré, toute branche d'une PR active, toute référence dont la suppression compromettrait une expérience ou une livraison (tags de jalon, `restore/*`, `archive/*`, sauvegardes d'historique).
- **Avant toute suppression de référence** : sauvegarde Git locale vérifiable (`git bundle --all` et sa vérification, liste des références et empreintes), **hors du dépôt**, jamais publiée.
- **Issues** : une issue résolue est close avec ses références (PR, commit) et ses résultats ; une issue close sans travail terminé documente la décision. Ne jamais fermer une issue pour réduire le nombre de tickets ouverts, ni supprimer une issue historique. Un report d'issue est documenté par un commentaire (de quel jalon, vers quel jalon, pourquoi) sans effacer l'historique.
- **Clôture d'un jalon** : vérifier les issues qui lui restent, les clore ou les reporter explicitement.
- **Historique** : jamais de réécriture ni de suppression des commits, des PR, des tags ni des références expérimentales.
- **Audit de maintenance** (branches, issues, milestones, labels, worktrees, stashes, tags, dépôt de banc) à chaque version majeure de développement (`X.Y.0`) et avant toute nouvelle phase de sécurité. Une maintenance sans changement fonctionnel ne justifie pas de nouvelle version.

## Documentation et fonctionnel (même PR)
Toute modification fonctionnelle qui touche un mécanisme documenté vérifie et met à jour **dans la même PR**, proportionnellement à l'ampleur du changement : la page canonique de la composante (`docs/science/documentation-status.md`), la matrice des capacités (`docs/capacites.md`), l'inventaire des paramètres et formalismes s'il est concerné, les limites et garanties affectées, et les figures si le mécanisme représenté change. Une modification mineure n'appelle aucune procédure supplémentaire ; une source lue seulement dans ses métadonnées n'est jamais citée comme établissant une propriété de MYRMIND.

## Labels
Une issue porte normalement **une nature**, **une ou plusieurs composantes**, éventuellement **une priorité** et le drapeau `bloqué` (cause indiquée dans l'issue).
- Nature : `type:fonctionnalité`, `type:défaut`, `type:sécurité`, `type:documentation`, `type:expérimentation`, `type:maintenance`, `type:étude`.
- Composante : `composant:core`, `adaptive`, `hive`, `team`, `solo`, `delegation`, `connectivity`, `multimodal`, `interface`, `transverse` (préfixe `composant:`).
- Priorité : `priorité:haute`, `priorité:normale`, `priorité:basse`. Blocage : `bloqué`.
- Les anciennes étiquettes (`phase-1`, `phase-2`, `bug`, `enhancement`, `mode:*`, etc.) restent sur les issues historiques ; ne plus les attribuer. Les labels standards de GitHub sont conservés. Un label n'est supprimé que si aucune issue, PR ni automatisation n'en dépend.

## Identité
L'identifiant `andrameleck.curia` est **permanent** (nom affiché : MYRMIND). Le changer exige une autorisation explicite et une migration.

## Données de l'utilisateur (invariant)
Une mise à jour remplace le logiciel, jamais les données : conversations, projets, configurations, missions (y compris en cours), tâches, agents, connaissances, wikis, preuves et provenance, journaux, statistiques, préférences, consentements, permissions, références aux secrets. Valable pour SOLO, DELEGATION, TEAM, HIVE et tout mécanisme ADAPTIVE.
- Jamais de donnée persistante dans le dossier d'installation. Conserver les emplacements (`.myrmind/` consenti, `~/.local/share/myrmind`, `~/.config/myrmind`, stockages VS Code) ; tout déplacement est une migration contrôlée.
- Jamais de base ou de fichier **recréé vide** parce qu'illisible ou incompatible : mettre de côté, signaler.
- Changement de schéma : version explicite, migration automatique, non destructive, idempotente, transactionnelle, avec sauvegarde préalable, contrôle d'intégrité et récupération. Réinstaller l'ancienne version n'est pas une récupération si elle ne lit pas le nouveau schéma.
- Sauvegardes et données : jamais dans Git ni dans un VSIX, jamais envoyées à l'extérieur sans autorisation.
- Reprise : ne pas répéter une opération déjà exécutée ; distinguer historique local, connaissances, état de mission, session distante et contexte réellement accessible au modèle ; ne jamais prétendre avoir restauré un contexte distant non vérifiable.
- Tests avec des données factices uniquement ; rien de destructif sur les données réelles. Une perte de données est une régression bloquante.
- Une protection essentielle absente : décrire le risque et proposer la correction avant toute mise à jour qui toucherait ces données.

## Expériences
Chaque expérience consigne : version, commit exact, schéma, organisation, modalité, politique de session, configurations, mécanismes ADAPTIVE, modèles et fournisseurs, conditions. Ne jamais réécrire les métadonnées d'expériences passées. Pas d'appel réel de modèle sans accord.

## Rapport de livraison (concis)
Jalon ; issue et PR ; version précédente et nouvelle ; commit ; fonctionnalités ; tests, typecheck, CI ; chemin du VSIX ; installation et version installée ; migrations ; préservation des données ; rechargement de fenêtre nécessaire ; limites restantes. Distinguer ce qui a été vérifié de ce qui reste à vérifier.
