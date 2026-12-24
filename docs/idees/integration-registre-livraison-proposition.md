# Intégration du registre de livraison à la procédure ordinaire

Statut : **stratégie retenue par le mainteneur (écriture initiale hors dépôt) ; implémentée par la PR « registre local de livraison » (outillage seul, sans version) : `scripts/delivery/registry.mjs`, `scripts/delivery/deliver-record.mjs`, `scripts/user-data-scope.mjs` (périmètre partagé), étapes 3 et 7 de `scripts/deliver.sh`, `scripts/ci/test-delivery-registry.mjs`, `scripts/ci/test-deliver-procedure.mjs` (procédure exécutée avec des commandes factices). Tentatives (`attempt`) distinguées de l'historique : voir la page technique.** **Aucune livraison réelle n'a encore exercé cette procédure** : elle l'a été seulement par ces tests. Aucun workflow de publication n'est créé ni activé. Il suppose le registre public `deliveries/` et le registre local décrits dans `docs/technical/delivery-records.md`.

## 1. Décision
1. **Après une construction réussie et vérifiée** : créer l'enregistrement de construction dans le **registre local**. L'arbre Git n'est **pas** modifié. Aucun commit automatique.
2. **Après une installation effectivement vérifiée** : créer l'enregistrement d'installation dans le **registre local**, en référençant l'empreinte exacte de l'archive installée, et en distinguant les contrôles réellement effectués des informations déclaratives.
3. **L'ajout d'un enregistrement au registre public est une opération distincte**, soumise à relecture et validation (PR dédiée, sans version). Elle n'est jamais faite par la livraison.
4. **Une publication et une vérification d'artefact public sont deux événements différents.** Une publication constatée ne produit pas automatiquement un événement `verify`. Un événement `verify` n'est produit qu'après une **comparaison effectivement réalisée**, avec sa méthode et son résultat.
5. Aucun commit, envoi ni publication automatiques. Les registres ne vont **jamais** dans le VSIX. Aucune dépendance obligatoire au réseau ou au registre public pour valider le registre local.

La livraison produit des enregistrements ; elle ne doit pas en dépendre pour fonctionner à l'identique, mais l'écriture ne doit jamais masquer un échec ni se transformer en échec silencieux.

## 2. Étapes distinguées
Chaque étape a son propre état dans le rapport de livraison ; aucune n'est déduite d'une autre.

| # | Étape | Établie par |
|---|---|---|
| 1 | Construction réussie | `package-marketplace.sh` terminé, VSIX présent |
| 2 | Contenu vérifié | `test-package`, version, commit (existant) |
| 3 | **Enregistrement de construction réussi** | fichier écrit dans le registre local, relu et validé (`check`) |
| 4 | Installation réussie | `code --install-extension` terminé |
| 5 | Installation vérifiée | version installée relevée |
| 6 | Données vérifiées | empreintes avant/après identiques |
| 7 | **Enregistrement de l'installation réussi** | idem 3 |
| 8 | **Livraison complète** | 1 à 7 tous établis |

Ordre d'exécution : 3 s'insère entre 2 et le relevé des données « avant » ; 7 vient après 6. Le tableau ne décrit **pas** un second point d'écriture dans `deliveries/` : toute écriture de la livraison va au registre local.

## 3. Échecs et reprise
- **Échec de l'étape 3** (enregistrement de construction) : arrêt **avant** l'installation ; rien n'a été modifié chez l'utilisateur.
- **Échec de l'étape 7** après installation réussie et vérifiée : **ne pas désinstaller**. Le rapport dit « livraison incomplète : enregistrement de l'installation non fait ». La livraison n'est pas déclarée terminée au sens de AGENTS.md tant que l'événement n'est pas enregistré ou écarté explicitement par le mainteneur.
- **Régularisation** : une commande dédiée (hors construction, hors installation) enregistre l'événement d'installation d'un artefact déjà vérifié, à partir de l'archive et du relevé de la version installée. Elle ne reconstruit ni ne réinstalle. Elle ne produit pas d'événement pour une installation qu'elle n'a pas constatée.
- **Idempotence** : écrire un enregistrement **strictement identique** (mêmes octets, donc même identifiant) à un enregistrement déjà présent n'est pas une anomalie de contenu : le résultat est « déjà présent ». Un fichier de même nom au contenu différent, ou un fichier illisible/corrompu, est une anomalie qui arrête. Jamais de réécriture d'un enregistrement existant. Un événement dont la date diffère produit un autre enregistrement (autre identifiant) : la reprise réutilise donc l'enregistrement préparé plutôt que d'en régénérer un.
- **Reprise après interruption** : l'état se déduit du contenu du registre local (quels enregistrements existent pour cette archive) et non d'un indicateur séparé.

## 4. Ce que l'implémentation contiendra (PR distincte)
Limitée à l'outillage de livraison, sans changement du contenu distribué ni de la version : écriture locale, résolution de l'emplacement (voir la page technique), écriture idempotente, régularisation, rapport par étapes. Tests déterministes avec HOME et registres factices ; construction, installation et vérification simulées ; échecs de construction, d'écriture, d'installation et de vérification ; reprise après interruption ; arbre Git inchangé ; registres absents du VSIX ; aucun commit, envoi ni publication ; contenu de l'extension inchangé. Les workflows de publication ne sont pas modifiés.

## 5. Questions résolues et restantes
- **Arbre propre** : résolu par l'écriture hors dépôt (l'arbre reste propre pour la livraison suivante).
- **Version** : ni l'enregistrement ni la modification de `deliver.sh` ne changent le VSIX : pas de nouvelle version.
- **Lien avec les PR** : la PR fonctionnelle ne contient pas l'enregistrement de sa propre construction ; l'enregistrement public d'une version vient **après** fusion, par une PR d'enregistrement distincte, relue.
- **Contenu déclaré** : tests et typecheck ne sont déclarés « réussis » que si le script vient de les exécuter avec succès ; cela n'établit rien de plus qu'un statut du script.
- **Restant** : chemins macOS et Windows non exercés par une livraison réelle ; politique de rétention du registre local (aucun enregistrement n'est supprimé automatiquement).

## 6. Ce que cela ne résout pas
Le registre n'atteste rien cryptographiquement ; un enregistrement valide n'établit pas que l'événement a eu lieu ; la contradiction historique sur la publication de la 0.6.0 reste consignée sans attribution.
