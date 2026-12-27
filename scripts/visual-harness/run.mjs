// Functional validation harness for the MYRMIND webview, run locally (not in CI): real page, real panel code, real engine, fake provider, headless Firefox, throwaway data. See docs/idees/harnais-validation-fonctionnelle.md.
//   node scripts/visual-harness/run.mjs [--out <dir>] [--only <group,...>] [--serial] [--repo <path>] [--controls [--control <part of a name>]]
// Exit code 0 = every scenario passed (and, with --controls, every injected regression was detected).
import { spawn, execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2), opt = n => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1] }
const repo = resolve(opt('repo') ?? join(here, '..', '..'))
const out = resolve(opt('out') ?? join(repo, '..', 'myrmind-harness-out'))

if (args[0] === '--child') {      // one group, in its own process: the environment (HOME, data, configuration) is process-wide
  const name = args[1], { groups: g0, diagnostic } = await import('./groups.mjs'), groups = { ...g0, ...diagnostic }, { startWorld } = await import('./world.mjs')
  const emit = (kind, v) => console.log(`@@${kind} ${JSON.stringify(v)}`)
  let w; let failed = 0
  const stop = async () => { try { await w?.close() } catch {} try { (await import('./host.mjs')).cleanupAll() } catch {} try { (await import('./world.mjs')).releaseAll() } catch {}; process.exit(130) }
  process.on('SIGTERM', stop); process.on('SIGINT', stop)
  const t = async (title, fn) => { const t0 = Date.now(); try { await fn(); emit('result', { title, pass: true, ms: Date.now() - t0 }) } catch (e) { failed++; let page = ''; try { page = (await w.host.ev('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 600); await w.host.screenshot(join(out, `failure-${name}-${failed}.png`)) } catch {} emit('result', { title, pass: false, ms: Date.now() - t0, error: e.message, page }) } }
  try {
    w = await startWorld({ repo, out }); const log = console.log; console.log = (...a) => { const l = a.join(' '); if (l.startsWith('NOTE ')) emit('note', l.slice(5)); else log(...a) }
    await groups[name](w, t)
  } catch (e) { emit('result', { title: `group ${name}`, pass: false, error: `setup or group aborted: ${e.message}` }) }
  finally { try { emit('world', { realDataUntouched: (await w?.close(), w?.realDataUntouched) }) } catch (e) { emit('world', { error: e.message }) }
    try { (await import('./host.mjs')).cleanupAll() } catch {}; try { (await import('./world.mjs')).releaseAll() } catch {} }
  process.exit(0)
}

const names = (opt('only') ?? 'read,resume,race,typed,cardOpen').split(',')
// an interrupted run stops its groups, which release their browser, folders and fake provider
// An interruption starts nothing new (no further group, no further control), ends the groups running, removes the copies of the repository still on disk, and ends with 130, never with a verdict.
const children = new Set(), copies = new Set(); let interrupted = false
const removeCopies = () => { for (const d of copies) { try { rmSync(d, { recursive: true, force: true }) } catch {} copies.delete(d) } }
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { interrupted = true; for (const c of children) c.kill('SIGTERM'); setTimeout(() => { for (const c of children) { try { process.kill(-c.pid, 'SIGKILL') } catch {} } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); removeCopies(); process.exit(130) }, 5000).unref() })
async function runGroups(repoPath, groupNames, { quiet = false } = {}) {
  const one = name => new Promise(res => {
    if (interrupted) { console.error(`aborted: group ${name} not started`); return res({ name, results: [], notes: [], world: null, code: null, signal: 'not started' }) }
    const t0 = Date.now(), c = spawn(process.execPath, [join(here, 'run.mjs'), '--child', name, '--repo', repoPath, '--out', out], { stdio: ['ignore', 'pipe', 'inherit'], detached: true })    // its own process group: whatever it started (browser, fake provider, fixture) can be ended with it
    children.add(c); c.on('exit', () => children.delete(c))
    const r = { name, results: [], notes: [], world: null, temps: [] }; let buf = ''
    c.stdout.on('data', d => { buf += d; const lines = buf.split('\n'); buf = lines.pop(); for (const l of lines) { const m = /^@@(\w+) (.*)$/.exec(l); if (!m) continue; const v = JSON.parse(m[2]); (m[1] === 'result' ? r.results.push(v) : m[1] === 'note' ? r.notes.push(v) : m[1] === 'temp' ? (r.temps.push(v), copies.add(v)) : (r.world = v)) } })
    c.on('exit', async (code, signal) => {
      r.ms = Date.now() - t0; r.code = code; r.signal = signal
      if (code !== 0) { try { process.kill(-c.pid, 'SIGKILL') } catch {}; await new Promise(r => setTimeout(r, 500)); for (const d of r.temps) { try { rmSync(d, { recursive: true, force: true }) } catch {} copies.delete(d) } }    // abnormal end: nothing it left behind survives it, and the group is reported ended only once that is done (the driver cannot exit before)
      res(r) })
  })
  const t0 = Date.now()
  const done = opt('serial') !== undefined || args.includes('--serial') ? await (async () => { const o = []; for (const n of groupNames) { if (interrupted) break; o.push(await one(n)) } return o })() : await Promise.all(groupNames.map(one))
  return { done, ms: Date.now() - t0 }
}
const show = ({ done, ms }) => {
  let bad = 0
  for (const g of done) { for (const r of g.results) { if (!r.pass) bad++; console.log(`${r.pass ? 'PASS' : 'FAIL'}  [${g.name}] ${r.title}${r.pass ? '' : `\n        ${r.error}${r.page ? `\n        page: ${r.page}` : ''}`}`) }
    for (const n of g.notes) console.log(`      note [${g.name}]: ${n}`); if (!g.results.length) { bad++; console.log(`FAIL  [${g.name}] no result (the group did not start)`) }
    if (g.code !== 0) { bad++; console.log(`FAIL  [${g.name}] the group did not end normally (exit ${g.code}${g.signal ? `, ${g.signal}` : ''}): its partial results do not count`) }
    if (!g.world?.realDataUntouched) { bad++; console.log(`FAIL  [${g.name}] real data check: ${JSON.stringify(g.world)}`) } }
  console.log(`${done.reduce((n, g) => n + g.results.length, 0)} scenarios, ${bad} failure(s), ${Math.round(ms / 1000)} s; real data modification times unchanged in every group: ${done.every(g => g.world?.realDataUntouched)}`)
  return bad
}

if (!args.includes('--controls')) { const r = await runGroups(repo, names); if (interrupted) process.exit(130); process.exit(show(r) === 0 ? 0 : 1) }

// Negative controls: each injects ONE regression into a throwaway copy of the committed sources and expects the named scenario to fail.
const controls = [
  { name: 'no protection against a double click', file: 'vscode/media/main.js', from: "onclick: () => { if (resuming || opening || armWait() > 0) return; resuming = m.action.mission; button.disabled = true; button.textContent = 'Resuming…'; vscode.postMessage({ type: 'resumeMission', conversation: m.action.conversation, mission: m.action.mission }); renderChat() }", to: "onclick: () => { vscode.postMessage({ type: 'resumeMission', conversation: m.action.conversation, mission: m.action.mission }) }", group: 'resume', expect: /^4:/ },
  { name: 'the button is not relabelled at the click', file: 'vscode/media/main.js', from: "button.disabled = true; button.textContent = 'Resuming…'; vscode.postMessage(", to: "button.disabled = true; vscode.postMessage(", group: 'resume', expect: /^4:/ },
  { name: 'the conversation still shown takes a resume click while another is opening', file: 'vscode/media/main.js', from: '  opening = true\n', to: '', group: 'cardOpen', expect: /^#113:/ },
  { name: 'a mission being resumed is still announced as suspended', file: 'vscode/media/main.js', from: 'if (asked) return', to: 'if (false) return', group: 'resume', expect: /^5:/ },
  { name: 'the preparation is shown with the words of an execution', file: 'vscode/media/main.js', from: 'STEPS[under] ?? (', to: '(', group: 'resume', expect: /^5:/ },
  { name: 'every suspended mission offers the action', file: 'vscode/panel.js', from: "resumable(missions, { running: false }) === m.mission", to: "true", group: 'read', expect: /^7:/ },
  { name: 'the suspension is described as paused', file: 'vscode/suspension.js', from: /Suspended/g, to: 'Paused', group: 'read', expect: /^1-3:/ },
  { name: 'a wider permission level without consent', file: 'vscode/panel.js', from: "if (await sure(`${what} You can lower this level at any time.`, 'Allow') !== 'Allow')", to: "if (false)", group: 'read', expect: /^#82:/ },
  // (the action is also kept away during a run by three independent guards — the host, the page, the mission no longer being suspended — so removing one is equivalent and is not a useful control)
  { name: 'the send field no longer says the mission works', file: 'vscode/media/main.js', from: "state.busy ? 'Comment while it works (Enter)' : 'Send (Enter)'", to: "'Send (Enter)'", group: 'resume', expect: /^5:/ },
  { name: 'a click in the first moment after the conversation is shown is taken', file: 'vscode/media/main.js', from: 'const ARM_MS = 600', to: 'const ARM_MS = 0', group: 'typed', expect: /^13:/ },
  { name: 'a typed sentence is taken for a resume request', file: 'vscode/media/main.js', from: "vscode.postMessage({ type: state.busy ? 'steer' : 'send', text, files })", to: "vscode.postMessage(/^Resume this mission/.test(text) ? { type: 'resumeMission', conversation: state.session.id, mission: 'visual-3' } : { type: state.busy ? 'steer' : 'send', text, files })", group: 'typed', expect: /^8:/ },
]
let missed = 0; const only = opt('control')
for (const c of controls.filter(c => !only || c.name.includes(only))) {
  if (interrupted) break
  const copy = mkdtempSync(join(tmpdir(), 'myrmind-control-')); copies.add(copy)
  try {
    execFileSync('sh', ['-c', `git -C '${repo}' archive HEAD | tar -x -C '${copy}'`]); let applied = true
    for (const e of c.edits ?? [c]) { const f = join(copy, e.file), src = readFileSync(f, 'utf8'); const next = typeof e.from === 'string' ? src.replace(e.from, () => e.to) : src.replace(e.from, e.to); if (next === src) applied = false; writeFileSync(f, next) }
    if (!applied) { console.log(`CONTROL ${c.name}: the injection did not apply (the source changed?)`); missed++; continue }
    const r = await runGroups(copy, [c.group]); const g = r.done[0]
    if (interrupted) break
    const caught = g.code === 0 && g.results.filter(x => !x.pass && c.expect.test(x.title)).length > 0
    console.log(`CONTROL ${caught ? 'DETECTED' : 'MISSED  '} ${c.name} → ${g.results.filter(x => !x.pass).map(x => x.title.slice(0, 40)).join(' | ') || 'no failure'}`); if (!caught) missed++
  } finally { rmSync(copy, { recursive: true, force: true }); copies.delete(copy) }
}
process.exit(interrupted ? 130 : missed ? 1 : 0)
