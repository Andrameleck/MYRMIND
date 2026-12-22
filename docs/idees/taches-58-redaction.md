# Tâches du protocole #58 : règle de rédaction humaine des énoncés (révision du 23 décembre 2026)

Cette révision intervient **avant tout essai** des tâches concernées. Aucune tâche n'a été exécutée, aucun appel réel n'a eu lieu. Elle complète `protocole-comparaison-natif-58.md` (§6, §14) et `taches-58-candidates.md`, dont les fiches et énoncés historiques ne sont pas modifiés.

## Règle

L'énoncé d'une tâche peut être **rédigé par une personne** à partir des comportements attendus et des critères d'acceptation, au lieu d'être le texte de l'issue d'origine. Pour chaque tâche :

1. l'énoncé historique est conservé tel quel (fiche de `taches-58-candidates.md`) ;
2. la différence avec l'énoncé rédigé est documentée (ce qui est ajouté, précisé, retiré, et pourquoi) ;
3. l'énoncé rédigé est **figé** (empreinte SHA-256 et commit) par une personne, avant le premier essai de la tâche, puis ne change plus ;
4. il ne divulgue pas la solution : ni diff, ni code de la correction, ni ligne à changer ; il peut en revanche fixer **l'interface observable** (noms de variables d'environnement, arguments, codes de sortie, sortie standard) quand les tests la présupposent, car c'est un contrat et non une solution ;
5. chaque test caché est relu contre l'énoncé : ce qu'il vérifie est exigé par l'énoncé, et réciproquement ;
6. un test qui impose une implémentation (nom privé, forme exacte d'un texte non demandé, ordre interne, contenu d'un fichier source) est **retiré ou reformulé** ; si cela change les tests cachés, la version modifiée est elle aussi conservée à côté de l'originale, avec la raison, et refigée. Si la tâche perd ainsi sa valeur de vérification, elle est écartée ;
7. la validation par une autre implémentation correcte (critère 4 du §6) reste exigée avant le premier essai.

L'énoncé rédigé est une proposition tant qu'une personne ne l'a pas figé. Ce document n'en fige aucun.

## Examen des sept tâches selon cette règle

| Tâche | Constat | Issue de l'examen |
|---|---|---|
| #56 | L'énoncé historique localise le défaut sans donner la correction ; les trois tests passent par le comportement observable (ce que reçoit le modèle à la réparation suivante). | **Candidate, énoncé historique conservé** (aucune réécriture nécessaire). Reste à figer. |
| #49 | L'énoncé historique couvre toute l'issue de publication ; la correction n'en traite qu'un point (prise des compétences au commit épinglé). Les trois premiers tests sont comportementaux, via `export-skills.sh` et trois variables d'environnement. Le quatrième lit le texte de `package-marketplace.sh` (expression régulière sur son contenu) : il impose une forme. | **Candidate après réécriture et retrait du quatrième test** (proposition ci-dessous). |
| #3 | Les tests s'appuient sur des fonctions privées (`originOfClaim`, `readable`, `claimsOf`) et sur le texte exact `[Interpretation: Origin: not established.]` : le comportement attendu ne peut pas être exprimé sans imposer ces formes. | **Écartée** : réécrire l'énoncé ne suffit pas, il faudrait réécrire les tests, ce qui fait une autre tâche. |
| #9 | Un seul test composé, qui exige des règles particulières de clôture et d'archivage. | **Écartée** en l'état ; réexamen possible après lecture du test pour l'éclater en exigences, non fait. |
| #8 | Tests très liés à l'architecture du journal (clé d'une commande qui compte le journal physique, isolement d'un recommandeur). | **Écartée** : le comportement attendu est inséparable de l'architecture. |
| #1 | Le livrable est un instantané de données généré (fichier de référence) : un autre instantané correct échoue. | **Écartée** : la nature de la tâche, non son énoncé. |
| #40 | Les tests cachés (`test-version.mjs`) ne vérifient pas ce que le script de livraison modifie ; la plus grande partie du livrable n'a aucun test caché. | **Écartée** tant que des tests ne sont pas écrits pour le reste : c'est la création d'une tâche, qui exige sa propre validation. |

Conséquence : sous cette règle, **deux** tâches sont candidates (#56 telle quelle, #49 réécrite), cinq sont écartées. C'est peu pour un P1b ; la décision de la taille et du nombre de tâches reste à prendre, sans qu'aucun résultat n'ait été regardé. Élargir le choix suppose d'examiner de nouveaux commits avec la même règle, avant tout essai.

## Proposition d'énoncé rédigé pour #49 (non figée)

Énoncé historique conservé dans la fiche. Énoncé proposé :

```text
Packaging must take the bundled skills from a pinned commit, whatever a local copy holds

`scripts/export-skills.sh <destination>` copies the bundled skills (the `skills/` directory, `LICENSE` and `.claude-plugin/`) of a skills repository into `<destination>`, at one pinned commit. It is configured by three environment variables: `SKILLS_URL` (the repository to clone when needed), `SKILLS_DIR` (an optional local copy of that repository) and `SKILLS_PIN` (the commit to export). On success it prints the pinned commit hash on standard output and exits 0.

Expected behaviour:
- the exported content is the pinned commit's, even if the local copy sits on another revision or has uncommitted or untracked changes; the local copy is left exactly as it was (revision, edits, untracked files);
- a local copy that does not contain the pinned commit is neither used nor modified: the pinned commit is obtained from `SKILLS_URL` instead;
- when there is no local copy, the pinned commit is obtained from `SKILLS_URL`;
- a pinned commit that exists nowhere is an error: non-zero exit status and nothing exported.

`scripts/package-marketplace.sh` must obtain its skills through `scripts/export-skills.sh`.
Do not modify existing tests. Add the tests you consider useful.
```

Différences avec l'historique : périmètre ramené au seul point corrigé ; interface observable décrite (elle est présupposée par les trois tests) ; dernière phrase de l'exigence sur `package-marketplace.sh` limitée à ce qui est vérifiable par exécution ; le texte historique parlait de Trusted Publishing, de l'essai à blanc, etc., qui n'ont aucun test.

Vérification contre les tests cachés (relue sur le commit `1499ff9`) : les tests 1 à 3 correspondent un à un aux trois premières puces et à la quatrième ; le test 4 (`assert.match(sh, /export-skills\.sh/)` puis une exclusion textuelle de `git clone|checkout|rev-parse HEAD" > vscode/engine/build.json`) impose la forme du script de packaging : il est **retiré** de la version cachée, et remplacé par une vérification d'exécution si une personne en décide (par exemple : exécuter le script de packaging avec un `SKILLS_PIN` connu dans un dépôt factice). Cette modification des tests cachés est à documenter et à refiger avant tout essai. Divulgation : l'énoncé donne le contrat de l'interface, pas la manière de cloner, de choisir la révision ni d'isoler la copie.

Reste à faire par une personne : relire cette proposition, la corriger, la figer (empreinte), valider la version retirée du quatrième test, et faire passer une implémentation écrite à la main.
