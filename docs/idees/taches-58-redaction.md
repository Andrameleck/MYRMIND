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
| #49 | L'énoncé historique couvre toute l'issue de publication ; la correction n'en traite qu'un point (prise des compétences au commit épinglé). Les trois premiers tests sont comportementaux, via `export-skills.sh` et trois variables d'environnement. Le quatrième lit le texte de `package-marketplace.sh` (expression régulière sur son contenu) : il impose une forme. | **Candidate après réécriture, retrait du quatrième test et remplacement par un test d'exécution (annexe)** (proposition ci-dessous). |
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

Add `scripts/export-skills.sh <destination>`: it copies the bundled skills (the `skills/` directory, `LICENSE` and `.claude-plugin/` of a skills repository) into `<destination>`, at one pinned commit. It is configured by three environment variables: `SKILLS_URL` (the repository to clone when needed), `SKILLS_DIR` (an optional local copy of that repository, by default `vendor/mattpocock-skills`) and `SKILLS_PIN` (the commit to export, by default the one in `scripts/skills.commit`). On success it prints the pinned commit hash on standard output and exits 0.

Expected behaviour of `export-skills.sh`:
- the exported content is the pinned commit's, even if the local copy sits on another revision or has uncommitted or untracked changes; the local copy is left exactly as it was (revision, edits, untracked files);
- a local copy that does not contain the pinned commit is neither used nor modified: the pinned commit is obtained from `SKILLS_URL` instead;
- when there is no local copy, the pinned commit is obtained from `SKILLS_URL`;
- a pinned commit that exists nowhere is an error: non-zero exit status and nothing exported.

`scripts/package-marketplace.sh` must bundle the skills under the same rules and the same three variables, whatever the local copy holds: the package gets them under `engine/vendor/mattpocock-skills/`, and `engine/build.json` records the pinned commit in its `skills` field. An unknown pinned commit makes the packaging fail. How it does so (calling the new script or not) is free.
Do not modify existing tests. Add the tests you consider useful.
```

Différences avec l'historique : périmètre ramené au seul point corrigé ; interface observable décrite (elle est présupposée par les trois tests) ; l'exigence sur `package-marketplace.sh` est un comportement (même règle, mêmes variables, emplacement dans le paquet, champ `skills` de `build.json`) ; l'obligation de passer par `export-skills.sh` pour le paquet est supprimée (incohérence relevée en revue : elle n'avait plus de test) ; le texte historique parlait de Trusted Publishing, de l'essai à blanc, etc., qui n'ont aucun test.

Concordance énoncé, tests cachés, implémentation alternative (vérifiée le 2026-12-22, aucun modèle appelé) :
- tests 1 à 3 inchangés (commit `1499ff9`), ils appellent `export-skills.sh` : l'énoncé le demande explicitement (« Add `scripts/export-skills.sh` ») et en décrit les variables, les valeurs par défaut et les quatre comportements ;
- le test 4 (lecture textuelle de `package-marketplace.sh`) est **retiré** : il imposait une forme (expression régulière sur le contenu du script) ;
- il est remplacé par un test d'exécution (annexe) : copie du dépôt sous test dans une racine factice, dépôt de compétences factice (deux révisions A épinglée et B), `npm` et `vsce` remplacés par des bouchons (ni réseau ni dépendance), exécution de `package-marketplace.sh` avec `SKILLS_URL`, `SKILLS_DIR`, `SKILLS_PIN` ; vérifie le contenu du paquet, le champ `skills` de `build.json`, l'intégrité de la copie locale et l'échec sur un commit inconnu ;
- sur l'état d'avant la correction (`1499ff9^`) : 2 des 3 cas échouent (copie locale sur B avec modifications : contenu non épinglé ; absence de copie locale : clone d'une révision non épinglée), le troisième (commit inconnu) passe par hasard ; sur la solution historique : 3/3 ; sur une variante écrite à la main qui n'utilise pas `export-skills.sh` (logique en ligne dans le script de packaging, mêmes variables) : 3/3. Le test ne contraint donc pas la forme ;
- limites : le test suppose l'emplacement `vscode/engine/vendor/mattpocock-skills` et le champ `skills` de `build.json`, énoncés ; il ne vérifie ni le contenu réel du `.vsix` ni `npm ci` ; un cas où `SKILLS_DIR` pointe un dépôt qui connaît le commit mais sur une autre branche est couvert par le premier cas (copie sur B). Divulgation : l'énoncé donne le contrat de l'interface, pas la manière de cloner, de choisir la révision ni d'isoler la copie.

Reste à faire par une personne : relire cette proposition, la corriger, la figer (empreinte). La tâche **n'est pas figée** tant que cette relecture n'est pas faite ; deux tâches suffisent à calibrer le protocole, pas à conclure sur l'efficience de MYRMIND. Aucun essai n'est lancé.

## Annexe : test caché proposé pour #49 (remplace le quatrième test)

Vérifié sur trois états (avant correction, solution historique, variante en ligne), voir ci-dessus. Non figé.

```js
// Hidden test (#49, replaces the textual test 4): running the packaging script with a fictitious skills repository
// bundles the pinned commit, leaves a local copy untouched, and records that commit in build.json.
// No network, no real vsce: the repository under test is copied to a fake root where npm and vsce are stubs.
// Run: REPO=<repo under test> node --test test-package-skills.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = process.env.REPO ?? process.cwd()
const git = (cwd, ...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim() }
const put = (dir, p, t) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), t) }

const upstream = mkdtempSync(join(tmpdir(), 'pk-up-'))
git(upstream, 'init', '-q')
for (const [rev, text] of [['A', 'skill as pinned'], ['B', 'skill as changed later']]) {
  put(upstream, 'LICENSE', 'MIT'); put(upstream, '.claude-plugin/plugin.json', '{}'); put(upstream, 'skills/one/SKILL.md', text)
  git(upstream, 'add', '-A'); git(upstream, 'commit', '-qm', rev)
  if (rev === 'A') var A = git(upstream, 'rev-parse', 'HEAD')
}

// A fake root: the scripts under test, a tracked file set, a stub npm and a stub vsce that keeps the tree it was asked to package.
function fakeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'pk-root-'))
  mkdirSync(join(root, 'scripts'), { recursive: true })
  for (const f of ['package-marketplace.sh', 'export-skills.sh']) if (existsSync(join(REPO, 'scripts', f))) cpSync(join(REPO, 'scripts', f), join(root, 'scripts', f))
  put(root, 'scripts/skills.commit', A + '\n')
  put(root, 'package.json', '{"name":"x","version":"1.0.0"}'); put(root, 'LICENSE', 'MIT'); put(root, 'CHANGELOG.md', '# c')
  put(root, 'vscode/package.json', '{"version":"9.9.9"}')
  for (const d of ['core', 'strategies', 'adapters', 'app']) put(root, `${d}/index.mjs`, '')
  put(root, 'tools/vsce/package.json', '{}')
  put(root, 'tools/vsce/node_modules/.bin/vsce', '#!/usr/bin/env bash\nwhile [[ $# -gt 0 ]]; do [[ $1 == -o ]] && OUT=$2; shift; done\ncp -r "$PWD" "$OUT.tree"\n')
  chmodSync(join(root, 'tools/vsce/node_modules/.bin/vsce'), 0o755)
  const bin = mkdtempSync(join(tmpdir(), 'pk-bin-')); put(bin, 'npm', '#!/usr/bin/env bash\nexit 0\n'); chmodSync(join(bin, 'npm'), 0o755)
  git(root, 'init', '-q'); git(root, 'add', '-A'); git(root, 'commit', '-qm', 'root')
  return { root, bin }
}
function pack(env, { vendor } = {}) {
  const { root, bin } = fakeRoot()
  if (vendor) vendor(root)
  const out = mkdtempSync(join(tmpdir(), 'pk-out-'))
  const r = spawnSync('bash', [join(root, 'scripts/package-marketplace.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MYRMIND_OUT: out, SKILLS_URL: upstream, ...env } })
  const tree = join(out, 'curia-9.9.9.vsix.tree')
  const skill = join(tree, 'engine/vendor/mattpocock-skills/skills/one/SKILL.md')
  return { ...r, skill: existsSync(skill) ? readFileSync(skill, 'utf8') : null, build: existsSync(join(tree, 'engine/build.json')) ? JSON.parse(readFileSync(join(tree, 'engine/build.json'), 'utf8')) : null }
}

test('a local copy on another revision with uncommitted edits: the package holds the pinned skills, the copy is left as it was', () => {
  const local = mkdtempSync(join(tmpdir(), 'pk-local-'))
  git(tmpdir(), 'clone', '-q', upstream, local)
  put(local, 'skills/one/SKILL.md', 'edited here, not committed'); put(local, 'untracked.txt', 'mine')
  const head = git(local, 'rev-parse', 'HEAD')
  const r = pack({ SKILLS_DIR: local })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.skill, 'skill as pinned')
  assert.equal(r.build.skills, A)
  assert.equal(git(local, 'rev-parse', 'HEAD'), head)
  assert.equal(readFileSync(join(local, 'skills/one/SKILL.md'), 'utf8'), 'edited here, not committed')
  assert.equal(readFileSync(join(local, 'untracked.txt'), 'utf8'), 'mine')
})

test('no local copy: the pinned commit is obtained from SKILLS_URL', () => {
  const r = pack({ SKILLS_DIR: join(tmpdir(), 'pk-absent-none') })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.skill, 'skill as pinned')
  assert.equal(r.build.skills, A)
})

test('a pinned commit that exists nowhere makes the packaging fail without a package', () => {
  const r = pack({ SKILLS_DIR: join(tmpdir(), 'pk-absent-none'), SKILLS_PIN: '0'.repeat(40) })
  assert.notEqual(r.status, 0)
  assert.equal(r.skill, null)
})
```
