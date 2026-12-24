// Isolation check of the development host, to run AFTER the host window is open and BEFORE any mission (docs/idees/procedure-verification-visuelle-0-6-2.md).
//   node scripts/visual-fixture-check.mjs <root>
// It looks at the engine processes (`node …/app/cli.mjs`) of THIS user and, for each one, reports the engine path, its working folder and ONLY the two variables MYRMIND_HOME and MYRMIND_CONFIG_HOME
// (never the rest of the environment, never a file of the real data). It exits 0 only if at least one engine process runs THIS repository's engine and EVERY such process uses the throwaway data and configuration
// folders, and the throwaway configuration declares nothing but the fake `local` provider. An engine process from another path (the installed extension in another window) is listed as `other`: it is not the development host,
// and if the host had loaded the installed engine there would be NO process at this repository's path, which fails the check.
// What it cannot show: that nothing else on the machine touches real data; it is evidence about the processes seen at this moment, not a guarantee.
import { existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(process.argv[2] ?? (console.error('give the fixture folder'), process.exit(1)))
const want = { home: join(root, 'home'), cfg: join(root, 'cfg') }
const read = f => { try { return readFileSync(f) } catch { return null } }
const procs = []
for (const pid of readdirSync('/proc').filter(n => /^\d+$/.test(n))) {
  const cmd = read(`/proc/${pid}/cmdline`); if (!cmd) continue
  const argv = cmd.toString('utf8').split('\0').filter(Boolean)
  const cli = argv.find(a => /[\\/]app[\\/]cli\.mjs$/.test(a)); if (!cli || !/node/.test(argv[0])) continue
  const env = read(`/proc/${pid}/environ`); if (!env) { procs.push({ pid, cli, unreadable: true }); continue }
  const get = k => { const l = env.toString('utf8').split('\0').find(x => x.startsWith(`${k}=`)); return l ? l.slice(k.length + 1) : null }
  let cwd = null; try { cwd = readlinkSync(`/proc/${pid}/cwd`) } catch { /* gone */ }
  procs.push({ pid, cli, cwd, home: get('MYRMIND_HOME'), cfg: get('MYRMIND_CONFIG_HOME') })
}
const mine = procs.filter(p => p.cli === join(repo, 'app', 'cli.mjs'))
let ok = mine.length > 0
if (!mine.length) console.log('FAIL: no engine process of this repository (open the MYRMIND view in the development host first)')
for (const p of procs) {
  if (p.cli !== join(repo, 'app', 'cli.mjs')) { console.log(`other pid ${p.pid}: engine ${p.cli} (not this repository: not the development host)`); continue }
  const good = !p.unreadable && p.cli === join(repo, 'app', 'cli.mjs') && p.home === want.home && p.cfg === want.cfg
  ok &&= good
  console.log(`${good ? 'ok  ' : 'FAIL'} pid ${p.pid}: engine ${p.cli}${p.unreadable ? ' (environment unreadable)' : `, cwd ${p.cwd}, MYRMIND_HOME=${p.home ?? '(unset)'}, MYRMIND_CONFIG_HOME=${p.cfg ?? '(unset)'}`}`)
}
// the throwaway configuration: only the fake provider, loopback. Names and URLs only, never a key.
const cfgFile = join(want.cfg, 'config.json'), alt = existsSync(cfgFile) ? cfgFile : null
if (alt) { try { const c = JSON.parse(readFileSync(alt, 'utf8')); const ps = (c.providers ?? []).map(p => `${p.id}@${p.baseURL ?? ''}`); const good = ps.length === 1 && /^local@http:\/\/127\.0\.0\.1:\d+\//.test(ps[0]); ok &&= good; console.log(`${good ? 'ok  ' : 'FAIL'} providers in the throwaway configuration: ${ps.join(', ') || '(none)'}`) } catch { ok = false; console.log('FAIL: the throwaway configuration is unreadable') } }
else { ok = false; console.log('FAIL: no throwaway configuration file found') }
console.log(ok ? 'ISOLATED (for the processes seen now)' : 'NOT ESTABLISHED: do not click anything; stop and use another method')
process.exit(ok ? 0 : 1)
