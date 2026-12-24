// The delivery's writes into the local registry, as separate steps (docs/idees/integration-registre-livraison-proposition.md). Each command prints its step and result; none builds, installs, commits, pushes or publishes.
//   node scripts/delivery/deliver-record.mjs where                                      print the resolved registry folder and why
//   node scripts/delivery/deliver-record.mjs build <file.vsix> [--declared '<json>']    step 3: record the build (reuses the existing record of this archive), read it back and validate the registry
//   node scripts/delivery/deliver-record.mjs begin <file.vsix> --run <key>              step 3b, called by deliver.sh before the installation: records that THIS attempt has begun (the same key = the same record)
//   node scripts/delivery/deliver-record.mjs install <file.vsix> --installed-version X.Y.n --client '<name version>' --user-data unchanged|changed --run <key>
//                                                                                        step 7, called by deliver.sh: the install event of THIS delivery run (same key = same event, reused; another key = another installation)
//   node scripts/delivery/deliver-record.mjs regularise <file.vsix> --run <key> --installed-version X.Y.n --client '<name version>' --user-data unchanged|changed|unverified --basis '<what was verified, where>'
//                                                                                        a declaration by a person about the attempt `--run` names, based on a verification made elsewhere; marked as such; builds and installs nothing. `unverified`: the version was seen, the data was not
//   node scripts/delivery/deliver-record.mjs status <file.vsix> [--run <key>]            the CURRENT attempt and the history of this archive; exit 0 only when the current attempt is complete.
//                                                                                        With --run: exit 0 only when THAT attempt (its own events) is complete, whatever came before or after it (deliver.sh asks about its own key)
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
// MYRMIND_DELIVERY_NOW: a fixed ISO date for the tests (records are dated to the second; two attempts of one test run would otherwise tie). Unset in any real use.
const now = () => (process.env.MYRMIND_DELIVERY_NOW || new Date().toISOString()).replace(/\.\d+Z$/, 'Z')
const fail = m => { console.error(`deliver-record: ${m}`); process.exit(1) }
const say = (step, text) => console.log(`${step}: ${text}`)

let dir
try {
  dir = resolveRegistry().dir
  assertOutside(dir, [ROOT, ...userDataScope().roots])
} catch (e) { fail(e.message) }

const soundOrStop = (st) => { if (st.problems.length) fail(`the registry is not sound, nothing written:\n${st.problems.join('\n')}`) }
const LABEL = { none: 'no build record', 'build-recorded': 'build recorded, no attempt begun', 'attempt-unfinished': 'the current attempt began but has no install event: delivery NOT complete (an older success is not a proof for it)', 'data-changed': 'installation declared, user data CHANGED: delivery incomplete', 'data-unverified': 'installation declared, user data NOT verified: delivery incomplete', complete: 'installation declared, user data unchanged: delivery complete', incomplete: 'the registry is not sound: delivery incomplete' }
const eventArgs = () => {
  const file = positional[0], version = opt('--installed-version'), client = opt('--client'), ud = opt('--user-data')
  if (!file || !version || !client || !['unchanged', 'changed', 'unverified'].includes(ud ?? '')) fail('give the .vsix, --installed-version, --client and --user-data unchanged|changed|unverified')
  return { file, version, client, unchanged: ud === 'unchanged' ? true : ud === 'changed' ? false : null }
}
const hasAttempt = (known, run) => known.attempts.some(a => a.run === run)
/** One install event, tied to the attempt `run`. `source`: how the data was judged (the script compared fingerprints, or a person declares). The same run and origin is the same event (reused). */
function recordInstall({ file, version, client, unchanged }, run, notes, source) {
  const sha = archiveSha256(readFileSync(file)), known = stateOf(dir, sha)
  soundOrStop(known)
  if (!known.build) fail('no build record of this archive in the registry: record the build first (an install event is not valid without it)')
  if (!hasAttempt(known, run)) fail(`no attempt ${run} for this archive: it was never begun (deliver-record.mjs begin), so nothing can be tied to it`)
  if (known.build.version !== version) fail(`installed version ${version} differs from the build ${known.build.version}: no event recorded`)
  if (unchanged === null && source !== 'declared') fail('internal: an automated check always has a result')
  const same = r => r.installedVersion === version && r.client === client && r.userData?.unchanged === unchanged && r.notes?.basis === notes.basis
  const ofRun = known.installs.filter(r => r.notes?.run === run && r.notes?.origin === notes.origin)
  let record = ofRun.find(same), result = 'already-present'
  // the script computes ONE result per run: a different one for the same run is an anomaly. A person may declare again (a new finding): that is a new record, the earlier ones stay.
  if (!record && notes.origin === 'deliver.sh' && ofRun.length) fail(`run ${run} already has a different ${notes.origin} install record ${ofRun[0].id}: never rewritten`)
  if (!record) { record = eventRecord({ kind: 'install', archiveSha256: sha, now: now(), details: { installedVersion: version, client, userData: { unchanged, source }, notes: { ...notes, run } } }); result = putRecord(dir, record) }
  const after = stateOf(dir, sha)
  if (after.problems.length) fail(`the record was written but the registry is not sound: ${after.problems.join('; ')}`)
  say('install record', `${result} ${record.id} (${notes.origin}, run ${run}; user data ${unchanged === true ? 'unchanged' : unchanged === false ? 'CHANGED' : 'NOT VERIFIED'}, ${source === 'declared' ? 'declared by a person' : 'automated fingerprint comparison'}) in ${dir}`)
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
  } else if (cmd === 'begin') {
    const file = positional[0], run = opt('--run'); if (!file || !run) fail('give the .vsix and --run <key>')
    const archive = readFileSync(file), sha = archiveSha256(archive), known = stateOf(dir, sha); soundOrStop(known)
    if (!known.build) fail('no build record of this archive in the registry: record the build first')
    let record = known.attempts.find(a => a.run === run), result = 'already-present'
    if (!record) { record = eventRecord({ kind: 'attempt', archiveSha256: sha, now: now(), details: { run, origin: 'deliver.sh' } }); result = putRecord(dir, record) }
    say('attempt', `${result} ${record.id} (run ${run}) in ${dir}`)
  } else if (cmd === 'install') {
    const a = eventArgs(), run = opt('--run'); if (!run) fail('give --run <key>: the key of this delivery run (the same key is the same event)')
    if (a.unchanged === null) fail('the script compares fingerprints: unchanged or changed; "unverified" is only for a regularisation')
    recordInstall(a, run, { origin: 'deliver.sh' }, 'automated-fingerprint')
  } else if (cmd === 'regularise') {
    const a = eventArgs(), basis = opt('--basis'), run = opt('--run')
    if (!basis) fail('give --basis: what was verified, and where (a regularisation is a declaration, not an observation made here)')
    if (!run) fail('give --run <key>: the attempt this regularisation concerns (see `status`); an old success is never a proof for another attempt')
    recordInstall(a, run, { origin: 'regularisation', basis }, 'declared')
  } else if (cmd === 'status') {
    const file = positional[0]; if (!file) fail('give the .vsix file')
    const s = stateOf(dir, archiveSha256(readFileSync(file))), d = deliveryState(s)
    say('build record', s.build ? `present ${s.build.id}` : 'absent')
    say('history', d.history.length ? d.history.map(h => `${h.run} ${h.at} ${h.outcome}`).join('; ') : (s.installs.length ? `install events without an attempt: ${s.installs.map(r => `${r.id} ${r.createdAt}`).join(', ')}` : 'none'))
    for (const p of s.problems) say('problem', p)
    say('current attempt', d.current ? `${d.current.run} ${d.current.outcome}${d.evidence ? ` (${d.evidence})` : ''}` : 'none')
    say('delivery', `${d.state}: ${LABEL[d.state]}`)
    const key = opt('--run')
    if (key) {
      const mine = d.history.find(h => h.run === key)
      say(`attempt ${key}`, mine ? mine.outcome : 'unknown: never begun for this archive')
      process.exit(!s.problems.length && mine?.outcome === 'complete' ? 0 : 1)
    }
    process.exit(d.state === 'complete' ? 0 : 1)
  } else fail('commands: where, build, begin, install, regularise, status (see the head of this file)')
} catch (e) { fail(e.message) }
