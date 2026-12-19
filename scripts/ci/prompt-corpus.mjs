// A small corpus of missions in the four organisations, with a stand-in model that reads a file, fails once and is repaired: what it returns is the prompts it was sent.
// Used to show that measuring the composition of the input does not change the text sent: the prompts of the version before are in fixtures/.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const empty = { read: [], files: [], summary: 'done', lesson: 'a reusable fact', blocked: '', tasks: [] }
/** @param {string} root the folder of a checkout of the repository @returns {Promise<Record<string, string[]>>} */
export async function collect(root) {
  const load = async path => import(pathToFileURL(join(root, path)).href)
  const { runMission } = await load('app/mission.mjs')
  const { authorise } = await import(pathToFileURL(join(root, 'scripts/ci/core/home.mjs')).href)
  const out = {}
  for (const mode of ['agent', 'subagents', 'squad', 'hive']) {
    const dir = mkdtempSync(join(tmpdir(), 'myrmind-corpus-'))
    writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n')
    writeFileSync(join(dir, 'README.md'), 'Adds two numbers.\n')
    authorise(dir)
    const prompts = []
    let delivered = 0
    const answer = ({ schema, prompt }) => {
      // The catalogue of skills depends on what is installed on the machine (a folder that is not in the repository): it is taken out of the comparison, not of the prompt.
      prompts.push(prompt.split(dir).join('<workspace>').replace(/\n\nSkills that may help[\s\S]*?(?=\n\nFiles of the project:)/, '').replace(/after [0-9.]+ s/g, 'after <t> s')) // and the time a check took, which varies with the load
      if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'ok' }
      if (schema.properties.text) return { read: [], text: 'ok' }
      if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }] }
      if (!prompt.includes('The files you asked for') && delivered === 0) return { ...empty, read: ['README.md'] }
      delivered++
      return { ...empty, files: [{ path: 'sum.sh', content: delivered === 1 ? 'echo $(( $1 * $2 ))\n' : 'echo $(( $1 + $2 ))\n' }] }
    }
    await runMission({ workspace: dir, mission: `corpus-${mode}`, mode, objective: 'make sum.sh add', test: '[ "$(sh sum.sh 2 3)" = 5 ]', accesses: [{ id: 'a', backend: 'fake', model: 'none', answer }] })
    out[mode] = prompts
  }
  return out
}
