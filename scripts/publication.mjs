// What must hold before a VSIX goes to the Marketplace (.github/workflows/publish.yml). Sends nothing.
//   node scripts/publication.mjs <folder of the VSIX> <version> <commit> <acceptance reports> [--not-introduced]
// --not-introduced: the commit does not change the version. The package is checked, nothing is compared nor to be sent.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const IDENTIFIER = 'andrameleck.curia'
const GALLERY = 'https://marketplace.visualstudio.com/_apis/public/gallery'
const root = fileURLToPath(new URL('..', import.meta.url))

const files = dir => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => !e.isDirectory())
  .map(e => relative(dir, join(e.parentPath, e.name)).replaceAll('\\', '/')).sort()
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex')

export const ACCEPTANCE_PLATFORMS = Object.freeze(['linux', 'win32', 'darwin'])
export const ACCEPTANCE_CHECKS = Object.freeze([
  'installation', 'activation', 'panel', 'embeddedEngine', 'managedMission', 'confirmationDialog',
  'result', 'historyAfterReload', 'settingsAfterReload', 'confinement'
])

/** Fail closed: only three complete recipes of this exact candidate authorize the next decision. */
export function validateAcceptance(reports, { version, commit, sha256 }) {
  if (!Array.isArray(reports) || reports.length !== ACCEPTANCE_PLATFORMS.length)
    throw new Error('acceptance requires exactly three reports: linux, win32, darwin')
  const seen = new Set()
  for (const report of reports) {
    if (!report || !ACCEPTANCE_PLATFORMS.includes(report.platform)) throw new Error('unknown acceptance platform')
    const { platform } = report
    if (seen.has(platform)) throw new Error(`duplicate acceptance report: ${platform}`)
    seen.add(platform)
    if (report.status !== 'passed') throw new Error(`acceptance did not pass: ${platform}`)
    for (const [field, expected] of Object.entries({ version, commit, sha256 }))
      if (typeof expected !== 'string' || !expected || report[field] !== expected)
        throw new Error(`acceptance ${platform}: ${field} does not match the candidate`)
    for (const check of ACCEPTANCE_CHECKS)
      if (report.checks?.[check] !== true) throw new Error(`acceptance ${platform}: required check ${check} did not pass`)
  }
}

/** Artifact directories may be nested by download-artifact; every file must be a report. */
export function readAcceptance(folder, candidate) {
  if (!folder) throw new Error('an acceptance reports directory is required')
  const reports = files(folder).map(path => {
    if (!path.endsWith('.json')) throw new Error(`unexpected acceptance file: ${path}`)
    return JSON.parse(readFileSync(join(folder, path), 'utf8'))
  })
  validateAcceptance(reports, candidate)
  return reports
}

/** Problems of an unzipped package, against what was asked for. */
export function inspect(dir, { version, commit, skills, changelog }) {
  const problems = []
  const read = path => JSON.parse(readFileSync(join(dir, path), 'utf8'))
  const manifest = read('extension/package.json'), build = read('extension/engine/build.json')
  if (`${manifest.publisher}.${manifest.name}`.toLowerCase() !== IDENTIFIER) problems.push(`identifier ${manifest.publisher}.${manifest.name}, not ${IDENTIFIER}`)
  if (manifest.version !== version) problems.push(`the package is ${manifest.version}, not ${version}`)
  if (build.version !== version) problems.push(`built as ${build.version}, not ${version}`)
  if (build.commit !== commit) problems.push(`built from ${build.commit}, not ${commit}`)
  if (build.dirty) problems.push('built from a tree with uncommitted changes')
  if (build.skills !== skills) problems.push(`skills at ${build.skills}, not the pinned ${skills}`)
  if (changelog.match(/^## (\d+\.\d+\.\d+)$/m)?.[1] !== version) problems.push(`the latest changelog entry is not ${version}`)
  const own = files(dir).filter(f => !f.startsWith('extension/engine/vendor/'))
  for (const f of own) if (/(^|\/)(\.env[^/]*|keys\.env|\.myrmind|projects\.json|conversations\.json|[^/]*\.(sqlite|db)(-wal|-shm)?|[^/]*\.(pem|key))(\/|$)/i.test(f)) problems.push(`must not be shipped: ${f}`)
  return problems
}

/** Names of the files that differ between two unzipped packages. */
export function differences(a, b) {
  const all = new Set([...files(a), ...files(b)])
  return [...all].filter(f => !existsSync(join(a, f)) || !existsSync(join(b, f)) || digest(join(a, f)) !== digest(join(b, f))).sort()
}

const parts = v => v.split('.').map(Number)
export const newer = (a, b) => { const x = parts(a), y = parts(b); const i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] > y[i] }

/** 'new': may be published. 'published': the Marketplace already has this very content. Throws otherwise. */
export function decide(version, published, differing) {
  if (published.includes(version)) {
    const d = differing()
    if (d.length) throw new Error(`${version} is already published with another content (${d.length} files, such as ${d.slice(0, 5).join(', ')}): choose a new version`)
    return 'published'
  }
  const later = published.filter(v => newer(v, version))
  if (later.length) throw new Error(`${version} is older than the published ${later[0]}`)
  return 'new'
}

function unzip(vsix) {
  const dir = mkdtempSync(join(tmpdir(), 'vsix-'))
  if (spawnSync('unzip', ['-q', vsix, '-d', dir]).status !== 0) throw new Error(`cannot unzip ${vsix}`)
  return dir
}

// Any doubt about what is published stops here: an unanswered question is not "nothing is published".
async function publishedVersions() {
  const [publisher, name] = IDENTIFIER.split('.')
  const r = await fetch(`${GALLERY}/extensionquery`, {
    method: 'POST', headers: { Accept: 'application/json;api-version=3.0-preview.1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ filters: [{ criteria: [{ filterType: 7, value: `${publisher}.${name}` }] }], flags: 1 })
  })
  const versions = r.ok ? (await r.json()).results?.[0]?.extensions?.[0]?.versions?.map(v => v.version) : undefined
  if (!versions?.length) throw new Error(`cannot read the published versions (HTTP ${r.status})`)
  return [...new Set(versions)]
}

async function download(version) {
  const [publisher, name] = IDENTIFIER.split('.')
  const r = await fetch(`${GALLERY}/publishers/${publisher}/vsextensions/${name}/${version}/vspackage`)
  if (!r.ok) throw new Error(`cannot download the published ${version} (HTTP ${r.status})`)
  const path = join(mkdtempSync(join(tmpdir(), 'published-')), 'published.vsix')
  writeFileSync(path, Buffer.from(await r.arrayBuffer()))
  return path
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder, version, commit, reports, flag] = process.argv.slice(2)
  if (!folder || !version || !commit || !reports || (flag !== undefined && flag !== '--not-introduced'))
    throw new Error('usage: node scripts/publication.mjs <VSIX folder> <version> <commit> <acceptance reports> [--not-introduced]')
  const vsix = join(folder, `curia-${version}.vsix`)
  const sha256 = digest(vsix)
  readAcceptance(reports, { version, commit, sha256 })
  const dir = unzip(vsix)
  const problems = inspect(dir, {
    version, commit, skills: readFileSync(join(root, 'scripts/skills.commit'), 'utf8').trim(),
    changelog: readFileSync(join(root, 'CHANGELOG.md'), 'utf8')
  })
  if (problems.length) throw new Error(`not publishable:\n- ${problems.join('\n- ')}`)
  const published = await publishedVersions()
  // A later commit under a published version differs from it (engine/build.json names the commit): that is no conflict.
  const before = !flag && published.includes(version) ? unzip(await download(version)) : null
  const state = flag ? 'unchanged' : decide(version, published, () => differences(dir, before))
  const said = { new: 'may be published', published: 'already published with the same content, nothing to do',
    unchanged: `not a new version of this commit, checks only (${published.includes(version) ? 'already' : 'not'} on the Marketplace)` }
  console.log(`${version} from ${commit}: ${said[state]} (sha256 ${sha256}; published: ${published.join(', ')})`)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `state=${state}\nsha256=${sha256}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
    '### Marketplace candidate verification', '',
    `- Version: \`${version}\``, `- Tested commit: \`${commit}\``, `- VSIX SHA-256: \`${sha256}\``,
    `- Mandatory VS Code recipes: ${ACCEPTANCE_PLATFORMS.join(', ')} — passed`,
    `- Decision: \`${state}\` (verification sends nothing)`, ''
  ].join('\n'))
}
