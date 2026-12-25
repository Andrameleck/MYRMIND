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
  const name = args[1], { groups } = await import('./groups.mjs'), { startWorld } = await import('./world.mjs')
  const emit = (kind, v) => console.log(`@@${kind} ${JSON.stringify(v)}`)
  let w; let failed = 0
  const t = async (title, fn) => { const t0 = Date.now(); try { await fn(); emit('result', { title, pass: true, ms: Date.now() - t0 }) } catch (e) { failed++; let page = ''; try { page = (await w.host.ev('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 600); await w.host.screenshot(join(out, `failure-${name}-${failed}.png`)) } catch {} emit('result', { title, pass: false, ms: Date.now() - t0, error: e.message, page }) } }
  try {
    w = await startWorld({ repo, out }); const log = console.log; console.log = (...a) => { const l = a.join(' '); if (l.startsWith('NOTE ')) emit('note', l.slice(5)); else log(...a) }
    await groups[name](w, t)
  } catch (e) { emit('result', { title: `group ${name}`, pass: false, error: `setup or group aborted: ${e.message}` }) }
  finally { try { emit('world', { realDataUntouched: (await w?.close(), w?.realDataUntouched) }) } catch (e) { emit('world', { error: e.message }) } }
  process.exit(0)
}

const names = (opt('only') ?? 'read,resume,race,typed').split(',')
async function runGroups(repoPath, groupNames, { quiet = false } = {}) {
  const one = name => new Promise(res => {
    const t0 = Date.now(), c = spawn(process.execPath, [join(here, 'run.mjs'), '--child', name, '--repo', repoPath, '--out', out], { stdio: ['ignore', 'pipe', 'inherit'] })
    const r = { name, results: [], notes: [], world: null }; let buf = ''
    c.stdout.on('data', d => { buf += d; const lines = buf.split('\n'); buf = lines.pop(); for (const l of lines) { const m = /^@@(\w+) (.*)$/.exec(l); if (!m) continue; const v = JSON.parse(m[2]); (m[1] === 'result' ? r.results.push(v) : m[1] === 'note' ? r.notes.push(v) : (r.world = v)) } })
    c.on('exit', () => { r.ms = Date.now() - t0; res(r) })
  })
  const t0 = Date.now()
  const done = opt('serial') !== undefined || args.includes('--serial') ? await (async () => { const o = []; for (const n of groupNames) o.push(await one(n)); return o })() : await Promise.all(groupNames.map(one))
  return { done, ms: Date.now() - t0 }
}
const show = ({ done, ms }) => {
  let bad = 0
  for (const g of done) { for (const r of g.results) { if (!r.pass) bad++; console.log(`${r.pass ? 'PASS' : 'FAIL'}  [${g.name}] ${r.title}${r.pass ? '' : `\n        ${r.error}${r.page ? `\n        page: ${r.page}` : ''}`}`) }
    for (const n of g.notes) console.log(`      note [${g.name}]: ${n}`); if (!g.results.length) { bad++; console.log(`FAIL  [${g.name}] no result (the group did not start)`) }
    if (!g.world?.realDataUntouched) { bad++; console.log(`FAIL  [${g.name}] real data check: ${JSON.stringify(g.world)}`) } }
  console.log(`${done.reduce((n, g) => n + g.results.length, 0)} scenarios, ${bad} failure(s), ${Math.round(ms / 1000)} s; real data modification times unchanged in every group: ${done.every(g => g.world?.realDataUntouched)}`)
  return bad
}

if (!args.includes('--controls')) { process.exit(show(await runGroups(repo, names)) === 0 ? 0 : 1) }

// Negative controls: each injects ONE regression into a throwaway copy of the committed sources and expects the named scenario to fail.
const controls = [
  { name: 'no protection against a double click', file: 'vscode/media/main.js', from: "onclick: () => { if (resuming) return; resuming = true; button.disabled = true; vscode.postMessage(", to: "onclick: () => { vscode.postMessage(", group: 'resume', expect: /^4:/ },
  { name: 'every suspended mission offers the action', file: 'vscode/panel.js', from: "resumable(missions, { running: false }) === m.mission", to: "true", group: 'read', expect: /^7:/ },
  { name: 'the suspension is described as paused', file: 'vscode/suspension.js', from: /Suspended/g, to: 'Paused', group: 'read', expect: /^1-3:/ },
  { name: 'a wider permission level without consent', file: 'vscode/panel.js', from: "if (await sure(`${what} You can lower this level at any time.`, 'Allow') !== 'Allow')", to: "if (false)", group: 'read', expect: /^#82:/ },
  // two layers keep the action away during a run (the host does not offer it, the page hides it): removing ONE is equivalent, so the control removes both
  { name: 'the action is offered while the mission works (host and page guards removed)', edits: [{ file: 'vscode/media/main.js', from: "m.action?.type === 'resumeMission' && !state.busy", to: "m.action?.type === 'resumeMission'" }, { file: 'vscode/panel.js', from: "complete && !running && !resumer.busy() && resumable(", to: "complete && resumable(" }], group: 'resume', expect: /^5:/ },
  { name: 'a typed sentence is taken for a resume request', file: 'vscode/media/main.js', from: "vscode.postMessage({ type: state.busy ? 'steer' : 'send', text, files })", to: "vscode.postMessage(/^Resume this mission/.test(text) ? { type: 'resumeMission', conversation: state.session.id, mission: 'visual-3' } : { type: state.busy ? 'steer' : 'send', text, files })", group: 'typed', expect: /^8:/ },
]
let missed = 0; const only = opt('control')
for (const c of controls.filter(c => !only || c.name.includes(only))) {
  const copy = mkdtempSync(join(tmpdir(), 'myrmind-control-'))
  try {
    execFileSync('sh', ['-c', `git -C '${repo}' archive HEAD | tar -x -C '${copy}'`]); let applied = true
    for (const e of c.edits ?? [c]) { const f = join(copy, e.file), src = readFileSync(f, 'utf8'); const next = typeof e.from === 'string' ? src.replace(e.from, () => e.to) : src.replace(e.from, e.to); if (next === src) applied = false; writeFileSync(f, next) }
    if (!applied) { console.log(`CONTROL ${c.name}: the injection did not apply (the source changed?)`); missed++; continue }
    const r = await runGroups(copy, [c.group]); const g = r.done[0]
    const caught = g.results.filter(x => !x.pass && c.expect.test(x.title)).length > 0
    console.log(`CONTROL ${caught ? 'DETECTED' : 'MISSED  '} ${c.name} → ${g.results.filter(x => !x.pass).map(x => x.title.slice(0, 40)).join(' | ') || 'no failure'}`); if (!caught) missed++
  } finally { rmSync(copy, { recursive: true, force: true }) }
}
process.exit(missed ? 1 : 0)
