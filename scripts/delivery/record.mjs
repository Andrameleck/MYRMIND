// Local production and check of delivery records. Writes nothing into the repository unless asked to (--dir), never commits, pushes, installs or publishes.
//   node scripts/delivery/record.mjs build <file.vsix> [--dir <dir>] [--declared '<json>']   print the build record (and write a new file when --dir is given)
//   node scripts/delivery/record.mjs hash <file.vsix>                                        print the two fingerprints and the archive hash, nothing else
//   node scripts/delivery/record.mjs check <dir> [--git <ref>]                               validate every record of a directory; with --git, each build commit must be reachable from <ref>
//   node scripts/delivery/record.mjs verify-artifact <build-record.json> <file.vsix>         recompute what the record states from the archive and list differences (artifact only)
//   node scripts/delivery/record.mjs event <install|publish|verify> --archive <sha256> --details '<json>' [--dir <dir>]
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { buildRecord, eventRecord, writeRecord, readRecords, validateSet, validateRecord, verifyArtifact, archiveSha256, contentSha256, BUILD_JSON } from './records.mjs'
import { readZip } from './zip.mjs'

const [cmd, ...rest] = process.argv.slice(2)
const opt = k => rest.includes(k) ? rest[rest.indexOf(k) + 1] : undefined
const positional = rest.filter((a, i) => !a.startsWith('--') && !(i > 0 && rest[i - 1].startsWith('--')))
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')
const fail = m => { console.error(m); process.exit(1) }

if (cmd === 'hash') {
  const a = readFileSync(positional[0]); const e = readZip(a)
  console.log(JSON.stringify({ archiveSha256: archiveSha256(a), 'content-v1': contentSha256(e).sha256, 'content-v1-without-build-json': contentSha256(e, [BUILD_JSON]).sha256 }, null, 2))
} else if (cmd === 'build') {
  const file = positional[0]; if (!file) fail('give the .vsix file')
  const record = buildRecord({ archive: readFileSync(file), file, now: now(), declared: opt('--declared') ? JSON.parse(opt('--declared')) : undefined })
  console.log(JSON.stringify(record, null, 2))
  if (opt('--dir')) console.error(`written: ${writeRecord(opt('--dir'), record)}`)
  if (record.dirty) console.error('warning: this build is dirty and is not publishable')
} else if (cmd === 'event') {
  const kind = positional[0]; const a = opt('--archive'); if (!kind || !a) fail('give the kind and --archive')
  const record = eventRecord({ kind, archiveSha256: a, now: now(), details: JSON.parse(opt('--details') ?? '{}') })
  const bad = validateRecord(record); if (bad.length) fail(bad.join('\n'))
  console.log(JSON.stringify(record, null, 2))
  if (opt('--dir')) console.error(`written: ${writeRecord(opt('--dir'), record)}`)
} else if (cmd === 'check') {
  const dir = positional[0]; if (!dir) fail('give the directory')
  const rows = readRecords(dir); const bad = validateSet(rows.map(r => r.record), rows.map(r => r.file))
  const ref = opt('--git')
  if (ref) for (const { record } of rows) if (record.kind === 'build') {
    try { execFileSync('git', ['merge-base', '--is-ancestor', record.commit, ref], { stdio: 'ignore' }) } catch { bad.push(`build ${record.id}: commit ${record.commit.slice(0, 12)} is not reachable from ${ref}`) }
  }
  console.log(`${rows.length} record(s); ${bad.length ? bad.length + ' problem(s):\n' + bad.join('\n') : 'all sound'}`); process.exit(bad.length ? 1 : 0)
} else if (cmd === 'verify-artifact') {
  const [rec, vsix] = positional; if (!rec || !vsix) fail('give the build record and the .vsix')
  const bad = verifyArtifact(JSON.parse(readFileSync(rec, 'utf8')), readFileSync(vsix))
  console.log(bad.length ? `the record does not describe this archive:\n${bad.join('\n')}` : 'the archive matches the record (artifact only: nothing is said about provenance, installation or publication)'); process.exit(bad.length ? 1 : 0)
} else fail('commands: build, hash, check, verify-artifact, event (see the head of this file)')
