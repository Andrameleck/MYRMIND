# Traçabilité des livraisons : proposition d'implémentation

Statut : **proposition** ; la stratégie D+A est validée dans son principe, ainsi que l'implémentation d'une première partie (§6) dans une PR distincte. Aucun artefact historique n'est modifié ; aucune publication, aucun commit ni push automatique.

## 1. Enregistrements individuels et immuables
Un **fichier par enregistrement**, jamais réécrit ; un nouvel événement produit un **nouvel enregistrement** lié à l'artefact par son empreinte. Les notions sont distinguées :

| Objet | Contenu | Identifiant |
|---|---|---|
| **Version logicielle** | numéro `X.Y.n`, entrée de changelog | la version |
| **Construction** (`build`) | une archive VSIX produite à partir d'un commit : version, commit, `dirty`, date, empreinte SHA-256 de l'archive complète, empreinte canonique du contenu, empreinte et contenu de `engine/build.json`, nombre de fichiers, tests et typecheck exécutés | SHA-256 de l'archive |
| **Installation** (`install`) | empreinte de l'archive, version lue chez le client, résultat de la vérification des données utilisateur (empreinte du périmètre avant/après), date | id d'événement ; référence l'empreinte |
| **Publication** (`publish`) | empreinte, canal, date, procédure suivie, autorisation, identifiant de publication si connu | idem |
| **Vérification ultérieure** (`verify`) | empreinte de l'artefact récupéré, comparaison avec la construction, date, méthode | idem |

Une même version peut avoir plusieurs constructions ; une publication peut suivre une construction et une installation de plusieurs jours : aucun enregistrement n'est modifié, on en ajoute. Aucune donnée personnelle, aucun identifiant, aucun chemin privé.

## 2. Deux empreintes, à ne pas confondre
1. **Empreinte de l'archive** : SHA-256 du fichier VSIX complet. C'est l'identité d'un artefact ; elle change à chaque construction (horodatages, `build.json`).
2. **Empreinte canonique du contenu distribué** (`content-v1`), comparable d'une construction à l'autre :
   - entrées : chaque fichier de l'archive (les répertoires sont ignorés) ;
   - chemin : nom de l'entrée tel qu'écrit dans l'archive, normalisé en UTF-8 NFC, séparateur `/`, sans préfixe `./` ; un chemin dupliqué ou invalide (absolu, `..`) **fait échouer** le calcul ;
   - ordre : tri par octets UTF-8 du chemin ;
   - ligne de l'empreinte : `<SHA-256 hexadécimal du contenu décompressé>␠␠<chemin>\n` ; l'empreinte est le SHA-256 du texte obtenu (UTF-8) ;
   - exclusions : **aucune** par défaut. Une variante `content-v1-without-build-json` exclut `extension/engine/build.json` et est **toujours nommée ainsi** : elle ne s'appelle jamais « empreinte du contenu » tout court. L'empreinte (SHA-256) et le contenu de `build.json` sont consignés **séparément** dans l'enregistrement ;
   - version de l'algorithme inscrite dans l'enregistrement (`content-v1`) ; tout changement de méthode crée un nouveau nom.

## 3. Règles de vérification (tests déterministes)
- Une construction `dirty` n'est **pas publiable** : l'enregistrement de publication est refusé si `dirty` est vrai.
- Le commit de construction doit être **accessible** (présent dans `origin` avant publication) et identifiable (SHA complet).
- `build.json` de l'archive doit correspondre à l'enregistrement (version, commit).
- Aucun enregistrement existant n'est modifié (comparaison avec l'historique Git dans la CI).
- Compatibilité documentaire : la version décrite par la documentation embarquée correspond à `package.json`.

## 4. Cohérence des artefacts historiques 0.6.0 (vérifiée le 23 décembre 2026)
| Fichier | SHA-256 (début…fin) | Commit lu dans `engine/build.json` |
|---|---|---|
| `dist/curia-0.6.0-before-20261222224215.vsix` | `b1260d2a…0b66f` | `ed83389f8661…` |
| `dist/curia-0.6.0.vsix` | `01bf5c35…3129` | `0b6ebfbb1c8b…` |
| archive **récupérée de la galerie** (le 23 décembre 2026, requête publique sans compte) | `b1260d2a…0b66f` | — |

L'archive de la galerie et le premier fichier ont la **même empreinte** : c'est sur cette égalité d'empreintes, et non sur le nom de fichier, que la publication est rapportée au commit `ed83389`. Le second fichier (`0b6ebfb`) a été construit plus tard ; il ne diffère du premier que par `engine/build.json` (232 fichiers de contenu identique par ailleurs) et **n'a pas été observé dans la galerie**. Les commits `ed83389` et `0b6ebfb` sont accessibles depuis `origin/dev` à la date de la vérification. La procédure par laquelle la 0.6.0 a été publiée reste **inconnue** ; le CHANGELOG de la 0.6.0 dit que la publication n'était pas autorisée par cette version, ce qui contredit la présence en galerie : contradiction **non résolue**, consignée telle quelle.

## 5. Première entrée manuelle : livraison locale 0.6.1
| Champ | Valeur |
|---|---|
| Construction | version 0.6.1 ; commit `e9d1c1f8382a0cbd40da6c4949bb538cd1309ff1` (fusion de #87), accessible depuis `origin/dev`, `dirty: false` ; construit le 23 décembre 2026 |
| Archive | `dist/curia-0.6.1.vsix`, SHA-256 `70472a6e83ae53164200eaf65446598dc7817af1546faecf748d796b9c744926`, 233 fichiers |
| Empreinte canonique du contenu | non calculée à ce jour (méthode `content-v1` à implémenter) |
| Tests | 497 réussis, 0 échec ; typecheck réussi |
| Installation | `andrameleck.curia@0.6.1` ; `permission-levels.json` chargé depuis le dossier installé ; données utilisateur inchangées (6 fichiers) ; rechargement de fenêtre requis ; **rendu visuel à vérifier par le mainteneur** |
| Publication | aucune |

## 6. Première implémentation (autorisée, PR distincte)
Schéma des enregistrements (JSON) et validation déterministe ; calcul des deux empreintes ; production **locale** d'un enregistrement de construction à partir d'un VSIX existant (aucune écriture dans le dépôt sans demande, aucun commit, aucun push, aucune publication) ; tests ; documentation de la procédure. Ne déclenche aucune livraison. **Exclus** : documentation embarquée (modifie le contenu distribué : traitée séparément), modification de `deliver.sh` (à proposer ensuite).

**Statut de l'implémentation :** la première partie ci-dessus est réalisée dans `scripts/delivery/` (voir [docs/technical/delivery-records.md](../technical/delivery-records.md)), testée sur des archives de test et vérifiée sur les trois VSIX existants ; l'égalité de l'empreinte `content-v1-without-build-json` des deux archives 0.6.0 y est établie. Aucune modification de `deliver.sh`, aucun enregistrement committé.
