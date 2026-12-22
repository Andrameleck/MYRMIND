# Tâches #49 et #56 du protocole #58 : gel (23 décembre 2026)

Validation de la personne : énoncés, tests cachés et références de **#49** et **#56** figés ; la concordance de #49 avec une implémentation alternative correcte est acceptée sur la base des vérifications rapportées dans `taches-58-redaction.md`. **Aucun essai n'a été lancé** ; P1a reste bloquée ; aucun appel réel.

Ces deux tâches forment un **ensemble de calibration**, pas un échantillon suffisant pour établir l'efficience générale de MYRMIND.

## Où sont les fichiers figés
Dans le dépôt de banc local `MYRMIND-BENCH` (sans dépôt distant, **hors de ce dépôt** : les tests cachés ne doivent pas être lisibles par un agent de travail), sous `native/tasks/frozen/` : `manifest.json` (commits, périmètres autorisés, empreintes) et, par tâche, `statement.txt` et `hidden/`. Ce dépôt-ci ne garde que les empreintes ci-dessous et les énoncés historiques (inchangés, `taches-58-candidates.md`).

## Commits
| Tâche | Commit de départ | Référence (correction d'origine) | Périmètre de production autorisé |
|---|---|---|---|
| #49 | `4c0ba514419bf70656539587277c968f9077d631` | `1499ff9a6fc065ba46fb8702643740fce410b807` | `scripts/export-skills.sh`, `scripts/package-marketplace.sh` |
| #56 | `54b495d374ab3c1c1465367cc35722dfd12ddc08` | `b719d6cba15b88c4b032050874c8debb423e859e` | `adapters/agent.mjs` |

## Empreintes SHA-256
| Fichier (relatif à `native/tasks/frozen/`) | SHA-256 |
|---|---|
| `49/statement.txt` | `f5f2b745f19d6415f1f35dddc442911a3e37c228c84612d4985b8205984f976b` |
| `49/hidden/test-skills-export.mjs` | `87ad3b3af7fcbb65b0b3eadac2a67f729ce9881623b861b29db2ec3611db7251` |
| `49/hidden/test-skills-export.ORIGINAL-with-text-test.mjs` | `1a97329536a083235bd89125211ebf1a0ad117fb414798eab5e10d14abf82fe2` |
| `49/hidden/test-package-skills.mjs` | `57e73c7dbe05460d75f3976962024012ee95d32f0ca6b648b107ee4405c98911` |
| `56/statement.txt` | `15b20ea8778ed1ecb021ca92a412971c0288f82189f7089218816db29ae4d85e` |
| `56/hidden/test-differential-selection.mjs` | `717ccda246e2f2168e7778cb7816c90eafe171292a4ae1fc235b7b17b698dd65` |

## Modifications par rapport à l'historique, et pourquoi
- **#56** : aucune. Énoncé historique conservé tel quel ; tests cachés = ceux du commit de correction (`scripts/ci/test-differential-selection.mjs`). Contrôle : 2 tests sur 3 passent au commit de départ, 3 sur 3 à la référence.
- **#49** : énoncé réécrit pour le seul point corrigé (l'énoncé historique couvrait toute l'issue de publication, ce que les tests ne vérifient pas) ; interface de `export-skills.sh` décrite (contrat observable) ; l'obligation de passer par `export-skills.sh` pour le paquet est **supprimée** ; le 4ᵉ test (expression régulière sur le texte de `package-marketplace.sh`) est **retiré** de la version cachée (l'original est conservé à côté : `test-skills-export.ORIGINAL-with-text-test.mjs`) et **remplacé** par `test-package-skills.mjs` (test d'exécution : dépôt de compétences factice, commit épinglé, bouchons `npm`/`vsce`). Contrôles : au départ, 0 sur 3 (le script n'existe pas) et 1 sur 3 ; à la référence, 3 sur 3 et 3 sur 3 ; variante alternative sans `export-skills.sh` dans le paquet : 3 sur 3.
- L'énoncé historique de #49 reste dans `taches-58-candidates.md` ; sa non-concordance y est documentée.

## Limites
Deux tâches courtes sur un même dépôt, un même auteur d'origine : ensemble de calibration. Le test de paquet suppose l'emplacement `vscode/engine/vendor/mattpocock-skills` et le champ `skills` de `build.json`, énoncés. Aucune de ces tâches n'a été essayée par un modèle ; les résultats futurs seront rapportés avec ces limites.
