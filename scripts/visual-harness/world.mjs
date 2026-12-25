// One isolated "world" for a group of scenarios: a fresh temporary root, HOME / MYRMIND_HOME / MYRMIND_CONFIG_HOME of THIS process (and of every engine it starts) pointing into it, the fake loopback provider,
// the suspended fixture of #67, and the host (host.mjs). Nothing real is read. Run in a child process of run.mjs: the environment is process-wide.
import { execFileSync, execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// what a world has started and not yet released (fake provider, temporary folder): released by close(), or by releaseAll() when the world was never completed (interruption or failure while it was being built)
const held = new Set()
// last started, first released: the processes are stopped before their folder is removed
export const releaseAll = () => { for (const f of [...held].reverse()) { try { f() } catch {} held.delete(f) } }

export async function startWorld({ repo, out }) {
  const realHome = process.env.HOME; process.env.REAL_HOME = realHome
  const root = mkdtempSync(join(tmpdir(), 'myrmind-harness-')); console.log(`@@temp ${JSON.stringify(root)}`)    // announced to run.mjs, which removes it if this process is killed from outside
  held.add(() => rmSync(root, { recursive: true, force: true }))
  const dirs = { home: join(root, 'fakehome'), data: join(root, 'data'), cfg: join(root, 'cfg'), proj: join(root, 'proj') }
  for (const d of [dirs.home, dirs.data, dirs.cfg]) mkdirSync(d, { recursive: true })
  // newest modification time under the real data folders (stat only, nothing is read)
  const newest = () => ['.local/share/myrmind', '.config/myrmind'].map(p => { try { return execFileSync('find', [join(realHome, p), '-printf', '%T@\n'], { encoding: 'utf8' }).split('\n').filter(Boolean).map(Number).sort((a, b) => a - b).at(-1) } catch { return null } })
  const before = newest()
  Object.assign(process.env, { HOME: dirs.home, MYRMIND_HOME: dirs.data, MYRMIND_CONFIG_HOME: dirs.cfg })
  const provider = spawn(process.execPath, [join(repo, 'scripts', 'visual-fixture-provider.mjs'), '0'], { stdio: ['ignore', 'pipe', 'inherit'] })
  held.add(() => provider.kill('SIGKILL'))
  const providerLog = []
  const port = await new Promise((res, rej) => { provider.on('exit', () => rej(new Error('the fake provider stopped'))); provider.stdout.on('data', d => { providerLog.push(...String(d).split('\n').filter(Boolean)); const m = /127\.0\.0\.1:(\d+)/.exec(String(d)); if (m) res(Number(m[1])) }) })
  // the fixture is built asynchronously: an interruption is handled while it is built
  let fixture; try { fixture = await new Promise((res, rej) => { const p = execFile(process.execPath, [join(repo, 'scripts', 'visual-fixture-suspended.mjs'), dirs.proj, String(port)], { encoding: 'utf8', env: process.env }, (e, out) => { held.delete(kill); e ? rej(e) : res(out) }); const kill = () => p.kill('SIGKILL'); held.add(kill) }) } catch (e) { provider.kill('SIGTERM'); rmSync(root, { recursive: true, force: true }); throw e }
  const id = l => new RegExp(`conversation ${l} \\((\\w+)\\)`).exec(fixture)?.[1]
  const { describe } = await import(join(repo, 'app', 'mission.mjs'))
  const { startHost } = await import('./host.mjs')
  const w = { dirs, out, repo, fixture, convA: id('A'), convB: id('B'), requests: () => providerLog.filter(l => /request #/.test(l)).length,
    // the engine's own view of a mission: 'suspended' | its terminal status | 'open'
    state: mission => { const d = describe(dirs.proj, mission); return d.status ?? (d.suspended ? 'suspended' : 'open') },
    async open(theme = 'dark', o = {}) { w.host = await startHost({ repo, workspace: dirs.proj, root, theme, ...o }); await w.host.waitFor(() => w.host.count('header.brand'), 'the page to load'); return w.host },
    async reopen(theme = 'dark') { await w.host.close(); return w.open(theme) },
    async close() { try { await w.host?.close() } catch {} provider.kill('SIGTERM'); const after = newest(); w.realDataUntouched = JSON.stringify(before) === JSON.stringify(after); rmSync(root, { recursive: true, force: true }) } }
  if (!w.convA || !w.convB) throw new Error(`fixture output not understood: ${fixture.slice(0, 200)}`)
  return w
}
