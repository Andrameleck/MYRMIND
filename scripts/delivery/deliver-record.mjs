// The delivery's writes into the local registry, as separate steps (docs/idees/integration-registre-livraison-proposition.md). Each command prints its step and result; none builds, installs, commits, pushes or publishes.
//   node scripts/delivery/deliver-record.mjs where                                      print the resolved registry folder and why
//   node scripts/delivery/deliver-record.mjs build <file.vsix> [--declared '<json>']    step 3: record the build (reuses the existing record of this archive), read it back and validate the registry
//   node scripts/delivery/deliver-record.mjs install <file.vsix> --installed-version X.Y.n --client '<name version>' --user-data unchanged|changed --run <key>
//                                                                                        step 7, called by deliver.sh: the install event of THIS delivery run (same key = same event, reused; another key = another installation)
//   node scripts/delivery/deliver-record.mjs regularise <file.vsix> --installed-version X.Y.n --client '<name version>' --user-data unchanged|changed --basis '<what was verified, where>'
//                                                                                        a declaration by a person, based on a verification made elsewhere; marked as such; builds and installs nothing
//   node scripts/delivery/deliver-record.mjs status <file.vsix>                          the state of the delivery of this archive; exit 0 only when it is complete
// The folder: scripts/delivery/registry.mjs (override variable MYRMIND_DELIVERIES_HOME). Refused inside the repository or the user-data scope (scripts/user-data-scope.mjs, the same list as the data check).
// Every write refuses a registry that is already unsound, before adding anything. New folders are 0700 and files 0600 (POSIX); an existing folder is never changed, only reported when looser.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRecord, eventRecord, archiveSha256 } from './records.mjs'
import { resolveRegistry, assertOutside, putRecord, stateOf, deliveryState, looseMode } from './registry.mjs'
import { userDataScope } from '../user-data-scope.mjs'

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
  assertOutside(dir, [ROOT, ...userDataScope().roots])
} catch (e) { fail(e.message) }

const soundOrStop = (st) => { if (st.problems.length) fail(`the registry is not sound, nothing written:\n${st.problems.join('\n')}`) }
const LABEL = { none: 'no build record', 'build-recorded': 'build recorded, installation not declared', 'data-changed': 'installation declared, user data CHANGED: delivery incomplete', complete: 'installation declared, user data unchanged: delivery complete', incomplete: 'delivery incomplete' }
const eventArgs = () => {
  const file = positional[0], version = opt('--installed-version'), client = opt('--client'), ud = opt('--user-data')
  if (!file || !version || !client || !['unchanged', 'changed'].includes(ud ?? '')) fail('give the .vsix, --installed-version, --client and --user-data unchanged|changed')
  return { file, version, client, unchanged: ud === 'unchanged' }
}
function recordInstall({ file, version, client, unchanged }, notes, sameRun) {
  const sha = archiveSha256(readFileSync(file)), known = stateOf(dir, sha)
  soundOrStop(known)
  if (!known.build) fail('no build record of this archive in the registry: record the build first (an install event is not valid without it)')
  if (known.build.version !== version) fail(`installed version ${version} differs from the build ${known.build.version}: no event recorded`)
  let record = sameRun ? known.installs.find(r => r.notes?.run === sameRun && r.notes?.origin === notes.origin) : null, result = 'already-present'
  if (record && (record.installedVersion !== version || record.client !== client || record.userData?.unchanged !== unchanged)) fail(`run ${sameRun} already has a different install record ${record.id}: never rewritten`)
  if (!record) { record = eventRecord({ kind: 'install', archiveSha256: sha, now: now(), details: { installedVersion: version, client, userData: { unchanged }, notes } }); result = putRecord(dir, record) }
  const after = stateOf(dir, sha)
  if (after.problems.length) fail(`the record was written but the registry is not sound: ${after.problems.join('; ')}`)
  say('install record', `${result} ${record.id} (${notes.origin}; user data ${unchanged ? 'unchanged' : 'CHANGED'}) in ${dir}`)
}

try {
  const loose = looseMode(dir); if (loose && cmd !== 'where') console.error(`deliver-record: warning: ${dir} already exists with mode ${loose} (not owner-only); not changed`)
  if (cmd === 'where') console.log(`${dir} (${resolveRegistry().source})`)
  else if (cmd === 'build') {
    const file = positional[0]; if (!file) fail('give the .vsix file')
    const archive = readFileSync(file), sha = archiveSha256(archive)
    const known = stateOf(dir, sha); soundOrStop(known)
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
    const a = eventArgs(), run = opt('--run'); if (!run) fail('give --run <key>: the key of this delivery run (the same key is the same event)')
    recordInstall(a, { origin: 'deliver.sh', run }, run)
  } else if (cmd === 'regularise') {
    const a = eventArgs(), basis = opt('--basis'); if (!basis) fail('give --basis: what was verified, and where (a regularisation is a declaration, not an observation made here)')
    recordInstall(a, { origin: 'regularisation', basis }, null)
  } else if (cmd === 'status') {
    const file = positional[0]; if (!file) fail('give the .vsix file')
    const s = stateOf(dir, archiveSha256(readFileSync(file))), d = deliveryState(s)
    say('build record', s.build ? `present ${s.build.id}` : 'absent')
    say('install events', s.installs.length ? s.installs.map(r => `${r.id} ${r.createdAt} ${r.notes?.origin ?? '?'} data ${r.userData.unchanged ? 'unchanged' : 'CHANGED'}`).join('; ') : 'none')
    for (const p of s.problems) say('problem', p)
    say('delivery', `${d.state}: ${LABEL[d.state]}`)
    process.exit(d.state === 'complete' ? 0 : 1)
  } else fail('commands: where, build, install, regularise, status (see the head of this file)')
} catch (e) { fail(e.message) }
