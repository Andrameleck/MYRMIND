// Local check (not in CI: it needs Firefox) of what run.mjs guarantees when something goes wrong:
//   A. a group killed from outside never yields a positive verdict, even when another group goes on; what it had started is gone;
//   A2. the same when it is the LAST group: nothing is left at the moment the driver exits;
//   B. an interrupted driver starts no further group (serial mode), prints no verdict, leaves nothing;
//   C. an interrupted negative-control run leaves no copy of the repository, no process, no further control.
//   node scripts/visual-harness/check-run-robustness.mjs
// It only ever signals processes of the runs it started: it selects them by parent and by process group, never by a global search of names, so another instance of the harness is left alone.
// Each run gets its own TMPDIR, so the temporary folders of THIS run are exactly the contents of that folder. The Firefox profile lives in the snap folder (not movable): a folder there is counted as left behind only if it appeared during the check and no live process refers to it.
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const run = join(dirname(fileURLToPath(import.meta.url)), 'run.mjs')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const snapCommon = join(homedir(), 'snap', 'firefox', 'common')
const profiles = () => readdirSync(snapCommon).filter(n => n.startsWith('myrmind-harness-'))
const ps = () => execFileSync('ps', ['-eo', 'pid=,ppid=,pgid=,args=']).toString().trim().split('\n').map(l => { const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(l); return m && { pid: +m[1], ppid: +m[2], pgid: +m[3], args: m[4] } }).filter(Boolean)
let bad = 0; const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) bad++ }

// one run of the driver, with its own TMPDIR; `groups` collects the process groups of its children as they appear
function start(args) {
  const tmp = mkdtempSync(join(tmpdir(), 'myrmind-robustness-')), before = new Set(profiles())
  const c = spawn(process.execPath, [run, ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, TMPDIR: tmp } })
  const o = { tmp, before, out: '', err: '', code: undefined, groups: new Set(), c }
  o.done = new Promise(r => c.on('exit', (code, sig) => { o.code = code; o.sig = sig; r() }))
  c.stdout.on('data', d => o.out += d); c.stderr.on('data', d => o.err += d)
  o.children = () => ps().filter(p => p.ppid === c.pid && /--child/.test(p.args))
  o.watch = setInterval(() => { for (const p of o.children()) o.groups.add(p.pgid) }, 200)
  // what is left of this run: processes of its groups, folders in its TMPDIR, new profiles no live process uses
  o.left = () => {
    const live = ps(), mine = live.filter(p => o.groups.has(p.pgid)).length
    const folders = readdirSync(tmp), fresh = profiles().filter(n => !o.before.has(n) && !live.some(p => p.args.includes(n)))
    return { processes: mine, folders, profiles: fresh }
  }
  o.finish = () => { clearInterval(o.watch); rmSync(tmp, { recursive: true, force: true }) }
  return o
}
const clean = l => l.processes === 0 && l.folders.length === 0 && l.profiles.length === 0
const show = l => `${l.processes} process, folders [${l.folders}], profiles [${l.profiles}]`

{ // A: one of two groups killed from outside, the other goes on
  const r = start(['--only', 'read,resume']); await sleep(8000)
  const read = r.children().find(p => /--child read/.test(p.args))
  if (read) process.kill(read.pid, 'SIGKILL')
  await r.done; await sleep(1000)
  check(!!read && r.code === 1 && /the group did not end normally/.test(r.out), `A: a killed group gives a failing verdict (exit ${r.code})`)
  const l = r.left(); check(clean(l), `A: what the killed group had started is gone, and the other group released its own (${show(l)})`); r.finish()
}
{ // A2: the killed group is the last one active: nothing may be left when the driver has exited
  const r = start(['--only', 'read']); await sleep(8000)
  const read = r.children()[0]
  if (read) process.kill(read.pid, 'SIGKILL')
  await r.done
  const folders = readdirSync(r.tmp), profilesNow = profiles().filter(n => !r.before.has(n) && !ps().some(p => p.args.includes(n)))
  check(!!read && r.code === 1, `A2: the last group killed gives a failing verdict (exit ${r.code})`)
  check(folders.length === 0 && profilesNow.length === 0, `A2: at the moment the driver exits, no folder is left (folders [${folders}], profiles [${profilesNow}])`)
  await sleep(1000); const l = r.left(); check(l.processes === 0, `A2: no process of the group survives (${l.processes})`); r.finish()
}
{ // B: serial run interrupted while the first group runs
  const r = start(['--only', 'read,resume,race', '--serial']); await sleep(6000); r.c.kill('SIGTERM'); await r.done; await sleep(1000)
  check(r.code === 130, `B: interrupted run exits 130 (got ${r.code})`)
  check(!/FAIL|PASS/.test(r.out), 'B: no verdict printed for an interrupted run')
  const l = r.left(); check(clean(l), `B: nothing left (${show(l)})`)
  check(!/\[(resume|race)\]/.test(r.out) && !/aborted: group read/.test(r.err), 'B: no group beyond the first one ran'); r.finish()
}
{ // C: interrupted during a negative control
  const r = start(['--controls', '--control', 'double click']); await sleep(8000)
  const during = readdirSync(r.tmp).filter(n => n.startsWith('myrmind-control-')).length
  r.c.kill('SIGTERM'); await r.done; await sleep(1000)
  check(during >= 1, `C: a control copy existed while it ran (${during})`)
  check(r.code === 130 && !/CONTROL (DETECTED|MISSED)/.test(r.out), `C: interrupted control run exits 130 without a verdict (got ${r.code})`)
  const l = r.left(); check(clean(l), `C: no copy, process, folder or profile left (${show(l)})`); r.finish()
}
console.log(bad ? `${bad} failure(s)` : 'run.mjs robustness: all checks passed'); process.exit(bad ? 1 : 0)
