// Local check (not in CI: it needs Firefox) of what run.mjs guarantees when something goes wrong:
//   A. a group killed from outside never yields a positive verdict, even after partial results;
//   B. an interrupted parent starts no further group (serial mode);
//   C. an interrupted negative-control run leaves no copy of the repository, no process, no further control.
//   node scripts/visual-harness/check-run-robustness.mjs
import { spawn, execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const run = join(dirname(fileURLToPath(import.meta.url)), 'run.mjs')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const snapCommon = join(homedir(), 'snap', 'firefox', 'common')
const leftovers = () => [...readdirSync(tmpdir()).filter(n => /^myrmind-(control|vfc|shim|harness)/.test(n)), ...readdirSync(snapCommon).filter(n => n.startsWith('myrmind-harness-'))]
const procs = () => { try { return execFileSync('pgrep', ['-f', 'visual-harness/run.mjs --child|visual-fixture-provider']).toString().trim().split('\n').filter(Boolean).length } catch { return 0 } }
const start = args => { const c = spawn(process.execPath, [run, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }); const o = { out: '', err: '', code: undefined, done: new Promise(r => c.on('exit', (code, sig) => { o.code = code; o.sig = sig; r() })), c }; c.stdout.on('data', d => o.out += d); c.stderr.on('data', d => o.err += d); return o }
let bad = 0; const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) bad++ }

{ // A: a child killed from outside
  const r = start(['--only', 'read,resume']); await sleep(8000)
  const kids = execFileSync('pgrep', ['-f', 'run.mjs --child read']).toString().trim().split('\n').map(Number)
  for (const p of kids) process.kill(p, 'SIGKILL')
  await r.done; await sleep(2000)
  check(r.code === 1 && /the group did not end normally/.test(r.out), `A: a killed group gives a failing verdict (exit ${r.code})`)
  check(procs() === 0 && leftovers().length === 0, `A: what the killed group had started is gone (${procs()} process, ${leftovers().join(',')})`)
}
{ // B: serial run interrupted while the first group runs
  const r = start(['--only', 'read,resume,race', '--serial']); await sleep(6000); r.c.kill('SIGTERM'); await r.done; await sleep(2000)
  check(r.code === 130, `B: interrupted run exits 130 (got ${r.code})`)
  check(!/FAIL|PASS/.test(r.out), 'B: no verdict printed for an interrupted run')
  check(procs() === 0 && leftovers().length === 0, `B: no process and no temporary folder left (${procs()}, ${leftovers().join(',')})`)
  check(!/\[(resume|race)\]/.test(r.out) && (r.err.match(/not started/g) ?? []).length <= 2, 'B: no group beyond the first one ran')
}
{ // C: interrupted during a negative control
  const r = start(['--controls', '--control', 'double click']); await sleep(8000)
  const during = leftovers().filter(n => n.startsWith('myrmind-control-')).length
  r.c.kill('SIGTERM'); await r.done; await sleep(2000)
  check(during >= 1, `C: a control copy existed while it ran (${during})`)
  check(r.code === 130 && !/CONTROL (DETECTED|MISSED)/.test(r.out), `C: interrupted control run exits 130 without a verdict (got ${r.code})`)
  check(leftovers().length === 0 && procs() === 0, `C: no copy, process or temporary folder left (${leftovers().join(',')})`)
}
console.log(bad ? `${bad} failure(s)` : 'run.mjs robustness: all checks passed'); process.exit(bad ? 1 : 0)
