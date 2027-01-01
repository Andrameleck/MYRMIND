// Which commit may be published, and whether anything may be sent (#143, docs/publication.md). Sends nothing.
//   node scripts/publication-plan.mjs        from the root of a checkout holding the previous commit of the branch
// Reads GITHUB_EVENT_NAME, GITHUB_REF, PUSH_BEFORE (the branch before a push), PUBLISH_INPUT (the box of a manual run).
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { newer } from './publication.mjs'

const VERSION = /^\d+\.\d+\.\d+$/

/** `.github/publication.json`. Anything unexpected is an error: a setting that can not be read never allows a sending. */
export function readSettings(text) {
  const s = JSON.parse(text)
  if (Object.keys(s ?? {}).sort().join() !== 'enabled,firstVersion') throw new Error('publication settings: exactly "enabled" and "firstVersion"')
  if (typeof s.enabled !== 'boolean') throw new Error('publication settings: "enabled" is true or false')
  if (s.firstVersion !== null && !VERSION.test(String(s.firstVersion))) throw new Error('publication settings: "firstVersion" is null or X.Y.Z')
  return s
}

/** `introduced`: this commit carries another version than the branch had. `candidate`: its package goes to the Marketplace
 *  verification. `send`: it may then be sent. `reason`: why not, or why so.
 *  @param {{event: string, ref: string, version: string, previous: string, settings: {enabled: boolean, firstVersion: string | null}, publishInput?: boolean}} o */
export function plan({ event, ref, version, previous, settings, publishInput = false }) {
  for (const v of [version, previous]) if (!VERSION.test(String(v))) throw new Error(`not a version: ${v}`)
  const introduced = version !== previous
  const no = reason => ({ introduced, candidate: false, send: false, reason })
  const branch = { 'refs/heads/dev': 'dev', 'refs/heads/main': 'main' }[ref]
  if (!branch || !['push', 'workflow_dispatch'].includes(event)) return no('only dev and main are published: checks only')
  // A run by hand names its version and commit: the automatic rules do not apply, the switch does.
  if (event === 'workflow_dispatch')
    return { introduced, candidate: true, send: settings.enabled && publishInput, reason: !publishInput ? 'rehearsal asked' : settings.enabled ? 'publication asked' : 'publication is disabled' }
  if (!newer(version, previous)) return no('no new version: checks only')
  const milestone = version.endsWith('.0')
  if (branch === 'dev' && milestone) return no('a milestone version is published from main')
  if (branch === 'main' && !milestone) return no('main publishes milestone versions only')
  if (!settings.firstVersion) return no('no first eligible version is chosen')
  if (newer(settings.firstVersion, version)) return no(`older than the first eligible version ${settings.firstVersion}`)
  return { introduced, candidate: true, send: settings.enabled, reason: settings.enabled ? 'new eligible version' : 'publication is disabled' }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { GITHUB_EVENT_NAME: event, GITHUB_REF: ref, PUSH_BEFORE, PUBLISH_INPUT, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env
  const versionOf = text => JSON.parse(text).version
  // A push may bring several commits: the comparison is with the branch as it was. A pull request is tested as a merge
  // commit, whose first parent is its base.
  const base = event === 'push' ? PUSH_BEFORE : 'HEAD^1'
  if (!base || /^0+$/.test(base)) throw new Error('the previous state of the branch is unknown: nothing is decided')
  const version = versionOf(readFileSync('vscode/package.json', 'utf8'))
  const previous = versionOf(execFileSync('git', ['show', `${base}:vscode/package.json`], { encoding: 'utf8' }))
  const out = plan({ event: String(event), ref: String(ref), version, previous, settings: readSettings(readFileSync('.github/publication.json', 'utf8')), publishInput: PUBLISH_INPUT === 'true' })
  const line = `${previous} -> ${version}: ${out.reason}`
  console.log(line)
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `version=${version}\nintroduced=${out.introduced}\ncandidate=${out.candidate}\nsend=${out.send}\n`)
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `### Publication plan\n\n${line}\n`)
}
