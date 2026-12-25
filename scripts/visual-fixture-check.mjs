// Isolation check of the development host, to run AFTER the host has opened MYRMIND (Settings is enough) and BEFORE any mission (docs/idees/procedure-verification-visuelle-0-6-2.md).
//   node scripts/visual-fixture-check.mjs <root>
// Deterministic: it reads <root>/engine-calls.log, written by the `node` shim of the launch configuration at the moment the extension STARTS an engine. Each record holds only the engine path, the working folder and the two
// variables MYRMIND_HOME and MYRMIND_CONFIG_HOME (never any other variable, never a value from a file). It exits 0 only if (1) there is at least one record, (2) EVERY record names this repository's engine and the throwaway
// data and configuration folders, (3) vscode/root.txt names this repository, (4) the throwaway configuration declares nothing but the fake `local` provider on loopback.
// No record means the extension never started an engine (for instance it could not find one): that is a failure, never a pass.
// What it shows: which engine, folders and variables the extension passed on. What it does NOT show: that nothing else on the machine touches real data, nor anything about the VS Code profile (the remote client ignores
// the profile options, so the host runs with the real profile; the extension code reads the engine's catalogue there and writes only its per-folder history key: see the procedure).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(process.argv[2] ?? (console.error('give the fixture folder'), process.exit(1)))
const want = { engine: join(repo, 'app', 'cli.mjs'), home: join(root, 'home'), cfg: join(root, 'cfg') }
let ok = true
const line = (good, text) => { ok &&= good; console.log(`${good ? 'ok  ' : 'FAIL'} ${text}`) }
const log = join(root, 'engine-calls.log')
const records = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
if (!records.length) line(false, `no engine start recorded in ${log}: the extension has not started an engine (open the MYRMIND Settings view in the host), or the shim was bypassed`)
const seen = new Set()
for (const r of records) {
  const m = /^engine=(.*) cwd=(.*) home=(.*) cfg=(.*)$/.exec(r)
  if (!m) { line(false, 'an unreadable record'); continue }
  const [, engine, cwd, home, cfg] = m
  const key = `${engine}|${home}|${cfg}`; if (seen.has(key)) continue; seen.add(key)
  line(engine === want.engine && home === want.home && cfg === want.cfg, `engine start: ${engine}, cwd ${cwd}, MYRMIND_HOME=${home}, MYRMIND_CONFIG_HOME=${cfg}`)
}
if (records.length) console.log(`     (${records.length} engine start(s) recorded)`)
const rootTxt = (() => { try { return readFileSync(join(repo, 'vscode', 'root.txt'), 'utf8').trim() } catch { return null } })()
line(rootTxt === repo, `vscode/root.txt names this repository: ${rootTxt ?? '(absent)'}`)
// the throwaway configuration: only the fake provider, loopback. Names and URLs only, never a key.
const cfgFile = join(want.cfg, 'config.json')
try {
  const c = JSON.parse(readFileSync(cfgFile, 'utf8')); const ps = (c.providers ?? []).map(p => `${p.id}@${p.baseURL ?? ''}`)
  line(ps.length === 1 && /^local@http:\/\/127\.0\.0\.1:\d+\//.test(ps[0]), `providers in the throwaway configuration: ${ps.join(', ') || '(none)'}`)
} catch { line(false, 'the throwaway configuration is unreadable') }
console.log(ok ? 'ISOLATED (engine, folders and variables as recorded)' : 'NOT ESTABLISHED: do not click anything else; stop and use another method')
process.exit(ok ? 0 : 1)
