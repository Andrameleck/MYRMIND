// Regenerates, in a DURABLE folder you name, everything the visual check of the suspension message needs (docs/idees/procedure-verification-visuelle-0-6-2.md): throwaway data, configuration, VS Code profile and
// extensions folders, a throwaway project with suspended missions, the FAKE local provider (loopback only) and the launch configuration for the development host. Nothing real is read or written.
//   node scripts/visual-fixture-prepare.mjs <root> [port]      <root> must not exist or be empty, and must be outside this repository and outside the user's MYRMIND data
//   node scripts/visual-fixture-prepare.mjs --stop <root>      stops ONLY the fake provider this script started (pid file), after checking that pid is still that process
// It does NOT launch VS Code: that is the user's F5 (the remote `code` command ignores the isolation options). Then run scripts/visual-fixture-check.mjs <root> BEFORE any mission.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const fail = m => { console.error(m); process.exit(1) }
const inside = (a, b) => a === b || a.startsWith(b + sep)
if (process.argv[2] === '--stop') {
  const root = resolve(process.argv[3] ?? fail('give the folder'))
  const pidFile = join(root, 'provider.pid')
  if (!existsSync(pidFile)) fail('no provider.pid: nothing started by this script')
  const pid = Number(readFileSync(pidFile, 'utf8'))
  let cmd = ''; try { cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8') } catch { /* gone */ }
  if (!cmd.includes('visual-fixture-provider.mjs')) { rmSync(pidFile); fail(`pid ${pid} is not the fake provider (already stopped): nothing signalled`) }
  process.kill(pid); rmSync(pidFile); console.log(`stopped the fake provider (pid ${pid})`); process.exit(0)
}
const root = resolve(process.argv[2] ?? fail('give a durable folder (outside the repository and your MYRMIND data)'))
const port = Number(process.argv[3] ?? 18997)
if (inside(root, repo)) fail('the folder must be outside the repository')
const { userDataScope } = await import('./user-data-scope.mjs')
for (const r of [...userDataScope().roots, process.env.HOME ? join(process.env.HOME, '.config') : '/nonexistent']) if (inside(root, r) || inside(r, root)) fail(`the folder must be outside the user's data: ${r}`)
if (existsSync(root) && readdirSync(root).length) fail('the folder is not empty: refusing to touch it')
const d = n => join(root, n), dirs = ['home', 'cfg', 'proj', 'ud', 'ext'].map(d)
for (const x of dirs) mkdirSync(x, { recursive: true })
// the provider, detached, with its own log; the pid is kept so that only this process is ever stopped
const log = openSync(d('provider.log'), 'a')
const child = spawn(process.execPath, [join(repo, 'scripts', 'visual-fixture-provider.mjs'), String(port)], { detached: true, stdio: ['ignore', log, log] }); child.unref()
writeFileSync(d('provider.pid'), String(child.pid))
await new Promise(r => setTimeout(r, 800))
const env = { ...process.env, MYRMIND_HOME: d('home'), MYRMIND_CONFIG_HOME: d('cfg') }
const run = spawnSync(process.execPath, [join(repo, 'scripts', 'visual-fixture-suspended.mjs'), d('proj'), String(port)], { env, encoding: 'utf8' })
process.stdout.write(run.stdout); process.stderr.write(run.stderr)
if (run.status !== 0) { try { process.kill(child.pid) } catch { /* gone */ } rmSync(d('provider.pid'), { force: true }); fail('the fixture could not be built: the provider was stopped') }
// the development host: engine = THIS checkout (myrmind.root), data and configuration = the throwaway folders, profile and extensions = throwaway
mkdirSync(join(d('ud'), 'User'), { recursive: true })
writeFileSync(join(d('ud'), 'User', 'settings.json'), JSON.stringify({ 'myrmind.root': repo }, null, 2) + '\n')
const launch = { version: '0.2.0', configurations: [{ name: 'MYRMIND visual check', type: 'extensionHost', request: 'launch',
  args: [`--extensionDevelopmentPath=${join(repo, 'vscode')}`, `--user-data-dir=${d('ud')}`, `--extensions-dir=${d('ext')}`, '--disable-workspace-trust', d('proj')],
  env: { MYRMIND_HOME: d('home'), MYRMIND_CONFIG_HOME: d('cfg') } }] }
writeFileSync(d('launch.json'), JSON.stringify(launch, null, 2) + '\n')
console.log(`\nready in ${root}\n  fake provider: http://127.0.0.1:${port}/v1 (pid ${child.pid}, log ${d('provider.log')})\n  launch configuration: ${d('launch.json')}\n    copy it to ${join(repo, '.vscode', 'launch.json')} (untracked), then F5 from your VS Code window on this repository.\n  BEFORE any mission: node scripts/visual-fixture-check.mjs ${root}\n  at the end: node scripts/visual-fixture-prepare.mjs --stop ${root}`)
