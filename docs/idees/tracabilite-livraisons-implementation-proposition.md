# Traçabilité des livraisons : proposition d'implémentation

Statut : **proposition** (la stratégie D+A de `strategie-documentation-versionnee-et-publication.md` est validée dans son principe). Rien n'est implémenté dans le moteur ni dans les scripts ; aucun artefact historique n'est modifié.

## 1. Registre des artefacts
Un fichier versionné `docs/livraisons/registre.json` (ou un dossier d'enregistrements, un fichier par version, immuables une fois écrits), ajouté **après** la livraison, jamais réécrit. Champs par enregistrement : version, commit de construction, `dirty`, date de construction, empreinte SHA-256 du VSIX (gardée dans le registre, le VSIX restant hors Git), empreinte du **contenu distribué** (méthode définie : liste triée des chemins et SHA-256 des fichiers de l'archive, hors `engine/build.json` qui varie à chaque construction ; la méthode est écrite dans l'enregistrement), résultats de tests (nombre réussi/échoué, typecheck), état d'installation (version installée, données inchangées), état de publication (jamais / publié le … par la procédure …), vérification facultative de l'artefact téléchargé de la galerie. Aucune donnée personnelle, aucun identifiant, aucun chemin privé.

## 2. Vérifications automatisables (`scripts/ci/test-registry-*.mjs`, puis `deliver.sh`)
Compatibilité documentaire (la version décrite par la documentation embarquée correspond à `package.json`), accessibilité distante du commit référencé avant toute publication, distinction construction propre/`dirty` (une construction `dirty` ne se publie pas), absence de modification rétroactive d'un enregistrement (comparaison avec l'historique Git).

## 3. Documentation embarquée
Limitée à : démarrage, capacités, limites, permissions, sécurité, FAQ essentielle, lexique minimal, liens. **Générée ou copiée** depuis les sources de référence (`docs/`) lors de la construction, avec le commit source inscrit ; liens **immuables** (au commit ou au tag de la version) plutôt que vers `dev`.

## 4. Procédure de publication
Celle de `docs/publication.md` et de `publish.yml` (autorisation explicite, déclenchement manuel). La procédure suivie pour les versions 0.5.x–0.6.0 est **inconnue** et n'est pas reconstituée ici. Une note factuelle distingue la mention dans le CHANGELOG de la présence dans la galerie, sans réécriture rétroactive.

## 5. Première entrée, enregistrée manuellement : livraison locale 0.6.1
| Champ | Valeur |
|---|---|
| Version | 0.6.1 (version précédente : 0.6.0) |
| Commit de construction | `e9d1c1f8382a0cbd40da6c4949bb538cd1309ff1` (fusion de la PR #87), `dirty: false` |
| Date de construction | 23 décembre 2026 |
| VSIX | `dist/curia-0.6.1.vsix`, SHA-256 `70472a6e83ae53164200eaf65446598dc7817af1546faecf748d796b9c744926`, 233 fichiers |
| Empreinte du contenu distribué | non calculée (méthode du §1 non encore implémentée) |
| Tests | 497 réussis, 0 échec ; typecheck réussi (exécutés par `deliver.sh` sur l'état intégré) |
| Installation | `andrameleck.curia@0.6.1` ; `permission-levels.json` chargé depuis le dossier installé ; données utilisateur inchangées (6 fichiers) |
| Publication | **aucune** |
| Vérifié / à vérifier | rendu réel de l'interface après rechargement : à vérifier |
Les VSIX précédents (`curia-0.6.0.vsix` SHA-256 `01bf5c35…3129`, `curia-0.6.0-before-20261222224215.vsix` SHA-256 `b1260d2a…0b66f`, publié) sont conservés.

## 6. Étapes proposées (hors de ce document)
1. Écrire le schéma d'enregistrement et un test de validation ; 2. étendre `deliver.sh` pour produire l'enregistrement (sans l'ajouter automatiquement au dépôt) ; 3. générer la documentation embarquée ; 4. vérification de l'artefact de la galerie après toute publication autorisée.
