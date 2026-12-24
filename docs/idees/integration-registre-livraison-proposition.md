# Intégration du registre de livraison à la procédure ordinaire — proposition

Statut : **proposition, à valider. `scripts/deliver.sh` n'est pas modifié, aucun workflow de publication n'est créé ni activé.** Elle suppose le registre public `deliveries/` et le registre local décrits dans `docs/technical/delivery-records.md`.

## 1. Principe
La livraison produit des **enregistrements**, elle n'en dépend pas pour fonctionner à l'identique : l'écriture du registre ne doit ni masquer un échec de livraison, ni transformer un échec d'écriture en échec silencieux. Aucun commit, aucun envoi, aucune publication automatiques. Les registres locaux ne vont **jamais** dans le VSIX.

## 2. Points d'insertion envisagés dans `deliver.sh`
| Moment | Action proposée | Écriture |
|---|---|---|
| Après construction réussie et vérification du contenu (`test-package`, version, commit) | `record.mjs build` sur le VSIX, avec `declared` = tests et typecheck **effectivement exécutés par le script** (jamais déclarés à la main) | **fichier produit dans `deliveries/` de l'arbre de travail**, non commité ; l'arbre devient « sale », ce qu'il faut gérer (voir §4) |
| Après installation **et** vérification de la version installée **et** des données inchangées | `record.mjs event install` | registre **local** (`~/.local/share/myrmind-deliveries/`), hors dépôt |
| Avant toute publication (hors de `deliver.sh`) | contrôle : un enregistrement `build` sain existe pour l'archive, non `dirty`, `verify-artifact` concordant, commit accessible depuis `origin/dev`, autorisation citée par une référence publique | lecture seule |
| Après une publication **effectivement constatée** (relecture de la source publique, par une personne) | `record.mjs event publish` puis `event verify` | `deliveries/`, commité par une personne après relecture |

## 3. Échec d'écriture
- Écriture du registre **local** (installation) : l'échec est **signalé clairement** et le rapport de livraison écrit « enregistrement non fait » ; il n'annule pas une installation déjà vérifiée (on ne désinstalle pas pour un journal), mais la livraison n'est **pas déclarée terminée au sens de AGENTS.md** tant que l'événement n'est pas enregistré ou que le mainteneur ne l'a pas écarté explicitement.
- Écriture du registre **public** (construction) : l'échec arrête avant l'installation (rien n'a été modifié chez l'utilisateur à ce stade).
- Jamais de réécriture d'un enregistrement existant (`wx`) ; une collision d'identifiant est une anomalie qui arrête.

## 4. Questions à trancher
1. **Arbre propre** : `deliver.sh` exige un arbre propre *avant* la construction. Un enregistrement de construction écrit dans `deliveries/` rendrait l'arbre sale pour la livraison suivante. Options : (a) écrire d'abord hors dépôt (registre local) et ne **proposer** l'ajout au registre public qu'à la demande ; (b) créer le fichier dans `deliveries/` et le laisser en attente de commit par une personne, `deliver.sh` ignorant `deliveries/` dans son contrôle de propreté. Recommandation : **(a)**, plus sûre : le commit dans `deliveries/` reste un acte délibéré.
2. **Version** : ajouter un enregistrement n'est pas un changement fonctionnel ; il ne justifie pas de version (AGENTS.md). Modifier `deliver.sh` est un changement d'outillage sans effet sur le VSIX : pas de version non plus.
3. **Lien avec les PR** : la PR fonctionnelle ne contient pas l'enregistrement de sa propre construction (le commit de construction n'existe qu'avec la PR) ; l'enregistrement public d'une version vient **après** fusion, dans une PR d'enregistrement sans version.
4. **Contenu déclaré** : tests et typecheck sont déclarés par le script, qui n'écrit « réussi » que s'il vient de réussir ; ils ne prouvent rien de plus qu'un statut du script.

## 5. Ce que cela ne résout pas
Le registre n'atteste rien cryptographiquement ; un enregistrement valide n'établit pas que l'événement a eu lieu ; la contradiction historique sur la publication de la 0.6.0 reste consignée sans attribution.

## 6. Tests prévus avant implémentation
Simulation de `deliver.sh` avec un VSIX de test et un `HOME` factice : écriture locale réussie ; écriture refusée (dossier en lecture seule) : message et statut de livraison « non terminée » ; collision d'identifiant ; absence du registre local dans le contenu du VSIX ; aucun commit ni envoi ; arbre inchangé si l'option (a) est retenue.
