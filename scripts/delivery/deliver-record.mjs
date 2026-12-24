// The delivery's writes into the local registry, as separate steps (docs/idees/integration-registre-livraison-proposition.md). Each command prints its step and result; none builds, installs, commits, pushes or publishes.
//   node scripts/delivery/deliver-record.mjs where                                      print the resolved registry folder and why
//   node scripts/delivery/deliver-record.mjs build <file.vsix> [--declared '<json>']    step 3: record the build (reuses the existing record of this archive), read it back and validate the registry
//   node scripts/delivery/deliver-record.mjs install <file.vsix> --installed-version X.Y.n --client '<name version>' --user-data unchanged|changed
//                                                                                        step 7 (and regularisation of an installation already verified elsewhere): record the install event
//   node scripts/delivery/deliver-record.mjs status <file.vsix>                          what the registry holds for this archive; exit 1 if the delivery is not complete
// The folder: scripts/delivery/registry.mjs (override variable MYRMIND_DELIVERIES_HOME). It is refused inside the repository or the user-data scope.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRecord, eventRecord, archiveSha256 } from './records.mjs'
import { resolveRegistry, assertOutside, putRecord, stateOf } from './registry.mjs'
import { home } from '../../app/storage.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const [cmd, ...rest] = process.argv.slice(2)
const opt = k => rest.includes(k) ? rest[rest.indexOf(k) + 1] : undefined
const positional = rest.filter((a, i) => !a.startsWith('--') && !(i > 0 && rest[i - 1].startsWith('--')))
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')
const fail = m => { console.error(`deliver-record: ${m}`); process.exit(1) }
const say = (step, text) => console.log(`${step}: ${text}`)

let dir
try {
  dir = resolveRegistry().dir
  assertOutside(dir, [ROOT, home(), join(process.env.HOME ?? '', '.config', 'myrmind')])
} catch (e) { fail(e.message) }

try {
  if (cmd === 'where') console.log(`${dir} (${resolveRegistry().source})`)
  else if (cmd === 'build') {
    const file = positional[0]; if (!file) fail('give the .vsix file')
    const archive = readFileSync(file), sha = archiveSha256(archive)
    const known = stateOf(dir, sha)
    if (known.problems.length) fail(`the registry has problems, nothing written:\n${known.problems.join('\n')}`)
    let record = known.build, result = 'already-present'
    if (!record) {
      record = buildRecord({ archive, file, now: now(), declared: opt('--declared') ? JSON.parse(opt('--declared')) : undefined })
      if (record.dirty) fail('this build is dirty: not recorded (a package is built from a clean commit)')
      result = putRecord(dir, record)
    }
    const after = stateOf(dir, sha)
    if (after.problems.length || after.build?.id !== record.id) fail(`the record was written but does not read back sound: ${after.problems.join('; ') || 'identifier differs'}`)
    say('build record', `${result} ${record.id} in ${dir}`)
  } else if (cmd === 'install') {
    const file = positional[0], version = opt('--installed-version'), client = opt('--client'), ud = opt('--user-data')
    if (!file || !version || !client || !['unchanged', 'changed'].includes(ud ?? '')) fail('give the .vsix, --installed-version, --client and --user-data unchanged|changed')
    const sha = archiveSha256(readFileSync(file)), known = stateOf(dir, sha)
    if (!known.build) fail('no build record of this archive in the registry: record the build first (an install event is not valid without it)')
    if (known.build.version !== version) fail(`installed version ${version} differs from the build ${known.build.version}: no event recorded`)
    const same = known.installs.find(r => r.installedVersion === version && r.client === client && r.userData?.unchanged === (ud === 'unchanged'))
    let record = same, result = 'already-present'
    if (!record) { record = eventRecord({ kind: 'install', archiveSha256: sha, now: now(), details: { installedVersion: version, client, userData: { unchanged: ud === 'unchanged' } } }); result = putRecord(dir, record) }
    const after = stateOf(dir, sha)
    if (after.problems.length) fail(`the record was written but the registry is not sound: ${after.problems.join('; ')}`)
    say('install record', `${result} ${record.id} in ${dir}`)
  } else if (cmd === 'status') {
    const file = positional[0]; if (!file) fail('give the .vsix file')
    const s = stateOf(dir, archiveSha256(readFileSync(file)))
    say('build record', s.build ? `present ${s.build.id}` : 'absent')
    say('install record', s.installs.length ? s.installs.map(r => `${r.id} (${r.installedVersion})`).join(', ') : 'absent')
    for (const p of s.problems) say('problem', p)
    process.exit(s.build && s.installs.length && !s.problems.length ? 0 : 1)
  } else fail('commands: where, build, install, status (see the head of this file)')
} catch (e) { fail(e.message) }
