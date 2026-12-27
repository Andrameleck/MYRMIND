// Maintenance rule of the documentation (D8, #127): a change to a file that carries a formalism comes with a change to one of the pages that describe it.
// Deliberately narrow: only the files below; everything else is never concerned. It checks that a page was touched, not that what it says is right.
//   node scripts/doc-rule.mjs <base>        (compares <base>...HEAD)
// A change that leaves the formalism as it was (a refactoring, a message) says so in a commit of the branch, with a line:  Docs-unchanged: <why>
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const INVENTORY = 'docs/science/parametres-et-formalismes.md'
const page = name => `docs/science/${name}.md`

/** [files concerned, pages of which at least one is expected to change] */
export const RULES = [
  [/^strategies\/hive\//, [page('hive'), INVENTORY]],
  [/^strategies\/team\//, [page('team'), INVENTORY]],
  [/^strategies\/delegation\//, [page('delegation'), INVENTORY]],
  [/^core\/loop\.mjs$/, [page('solo'), page('core'), INVENTORY]],
  [/^core\/competency\.mjs$/, [page('team'), INVENTORY]],
  [/^core\/(routing|agents|resources)\.mjs$/, [INVENTORY, page('core'), 'docs/capacites.md']],
  [/^core\/observations\.mjs$/, ['docs/observations-competence.md', INVENTORY]],
  [/^core\/(adaptive|context-order|context-selection|differential)\.mjs$/, [page('adaptive'), INVENTORY]],
  [/^core\/knowledge\.mjs$/, [page('knowledge-engine'), INVENTORY]],
]

/** @returns the files that changed without any of their pages, given the files changed and the messages of the commits */
export function missing(changed, messages = '') {
  if (/^Docs-unchanged:[ \t]*\S/m.test(messages)) return []
  return changed.flatMap(file => RULES.filter(([files, pages]) => files.test(file) && !pages.some(p => changed.includes(p))).map(([, pages]) => ({ file, pages })))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const base = process.argv[2]
  if (!base) { console.error('usage: node scripts/doc-rule.mjs <base>'); process.exit(2) }
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
  // without rename detection a moved mechanism file shows under both names
  const found = missing(git('diff', '--name-only', '--no-renames', `${base}...HEAD`).split('\n').filter(Boolean), git('log', '--format=%B', `${base}..HEAD`))
  for (const { file, pages } of found) console.error(`${file} changed; none of its pages did: ${pages.join(', ')}`)
  if (found.length) console.error('Update the page, or say why not in a commit message of the branch: "Docs-unchanged: <why>".')
  process.exit(found.length ? 1 : 0)
}
