// Feasibility trial (experimental): drives the real MYRMIND page and panel in headless Chromium on a THROWAWAY fixture, and reports each scenario. Usage: node scripts/visual-harness/trial.mjs [outDir]
// Everything runs under a fresh temporary folder: HOME, MYRMIND_HOME and MYRMIND_CONFIG_HOME of this process (and of the engine it starts) point there; the model is the fake loopback provider. Nothing real is read.
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const realHome = process.env.HOME; process.env.REAL_HOME = realHome
const out = resolve(process.argv[2] ?? join(repo, '..', 'myrmind-harness-out'))
const root = mkdtempSync(join(tmpdir(), 'myrmind-harness-'))
const dirs = { home: join(root, 'fakehome'), data: join(root, 'data'), cfg: join(root, 'cfg'), proj: join(root, 'proj') }
for (const d of [dirs.home, dirs.data, dirs.cfg]) mkdirSync(d, { recursive: true })
// newest modification time under the real data folders (stat only, nothing is read)
const newest = () => ['.local/share/myrmind', '.config/myrmind'].map(p => { try { return execFileSync('find', [join(realHome, p), '-printf', '%T@\n'], { encoding: 'utf8' }).split('\n').filter(Boolean).map(Number).sort((a, b) => a - b).at(-1) } catch { return null } })
const before = newest()
Object.assign(process.env, { HOME: dirs.home, MYRMIND_HOME: dirs.data, MYRMIND_CONFIG_HOME: dirs.cfg })

const provider = spawn(process.execPath, [join(repo, 'scripts', 'visual-fixture-provider.mjs'), '0'], { stdio: ['ignore', 'pipe', 'inherit'] })
const providerLog = []; const port = await new Promise(res => provider.stdout.on('data', d => { providerLog.push(...String(d).split('\n').filter(Boolean)); const m = /127\.0\.0\.1:(\d+)/.exec(String(d)); if (m) res(Number(m[1])) }))
const fixture = execFileSync(process.execPath, [join(repo, 'scripts', 'visual-fixture-suspended.mjs'), dirs.proj, String(port)], { encoding: 'utf8', env: process.env, stdio: ['ignore', 'pipe', 'ignore'] })
const requests = () => providerLog.filter(l => /request #/.test(l)).length
const results = []
let failures = 0
const scenario = async (name, fn) => { try { await fn(); results.push([name, 'pass']) } catch (e) { failures++; let seen = ''; try { seen = (await ev('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 1800); await host.screenshot(join(out, `failure-${failures}.png`)) } catch {} results.push([name, `FAIL: ${e.message}${seen ? `\n      page shows: ${seen}` : ''}`]) } }
console.error('[trial] fixture built, starting host'); const { startHost } = await import('./host.mjs')
const host = await startHost({ repo, workspace: dirs.proj, root, theme: 'dark' })
const { waitFor, text, ev, clickText, click } = host
console.error('[trial] host started'); try {
  await waitFor(() => host.count('header.brand'), 'the page to load')
  await scenario('isolation: HOME, data and configuration of this process and its engine are the throwaway ones', async () => {
    const { homedir } = await import('node:os'); if (homedir() !== dirs.home || process.env.MYRMIND_HOME !== dirs.data || process.env.MYRMIND_CONFIG_HOME !== dirs.cfg) throw new Error('environment not applied')
  })
  await scenario('#82/isolation: Settings lists the fake provider and model only', async () => {
    await click('[data-tab=settings]'); await waitFor(async () => /fk/.test(await ev('document.body.innerText')), 'settings to show the model')
    const t = await ev('document.body.innerText'); if (!/local/.test(t)) throw new Error('provider local not shown'); await host.screenshot(join(out, 'settings-dark.png'))
  })
  const openConversation = async (select, title) => {      // as a person does: the history button, the card's Resume, then close the panel
    if (await ev("document.getElementById('historyPanel').hidden")) await click('#histBtn')
    await waitFor(() => host.count('article.hist'), 'history rows')
    await ev(`[...document.querySelectorAll('article.hist')].find(a => ${select}).querySelectorAll('button')[1].click()`)
    await waitFor(async () => (await text('#chatTitle'))?.trim() === title, `the page to show the conversation "${title}" (not the one that was on screen before)`)
    await waitFor(() => ev("[...document.querySelectorAll('#chat .msg.orchestrator')].some(m => /Suspended|Completed/.test(m.innerText))"), 'the conversation to show its messages')
    if (!await ev("document.getElementById('historyPanel').hidden")) await click('#histBtn')
  }
  const B = "a.innerText.includes('alone')", A = "a.innerText.includes('2 missions')"
  await scenario('7: conversation A (two suspended missions): only the latest offers the button; both are described as suspended', async () => {
    await openConversation(A, 'make sum.sh add'); const t = await text('#chat')
    if ((t.match(/Suspended/g) ?? []).length < 2) throw new Error('both missions should be described as suspended')
    if (await host.count('#chat .msg.orchestrator button') !== 1) throw new Error('exactly one Resume button expected')
    await host.screenshot(join(out, 'conversation-a-dark.png'))
  })
  await scenario('1-3: conversation B opens with the suspension message, the promise text and a Resume button', async () => {
    await openConversation(B, 'make sum.sh add (alone)'); const t = await text('#chat')
    if (/Completed|Failed|Cancelled|paused/i.test(t.replace(/Suspended/gi, ''))) throw new Error('a wrong status word is shown')
    if (!/not finished, not running/i.test(t) || !/same mission/i.test(t) || !/does not guarantee/i.test(t) || !/does not restore a remote session/i.test(t)) throw new Error('promise text incomplete')
    if (await host.count('#chat .msg.orchestrator button') !== 1) throw new Error('no single Resume button')
    if (process.env.HARNESS_DEBUG_THEME) console.log('theme debug: ' + JSON.stringify(await ev("({ cls: document.body.className, style: !!document.getElementById('__theme'), htmlBg: getComputedStyle(document.documentElement).backgroundColor, bodyColor: getComputedStyle(document.body).color, bg: getComputedStyle(document.body).getPropertyValue('--bg'), sb: getComputedStyle(document.body).getPropertyValue('--vscode-sideBar-background'), ink: getComputedStyle(document.body).getPropertyValue('--ink') })")))
    await host.screenshot(join(out, 'suspended-dark.png'))
  })
  await scenario('11: light theme screenshot (approximate theme variables)', async () => { await host.setTheme('light'); await host.screenshot(join(out, 'suspended-light.png')); await host.setTheme('dark') })
  if (!process.env.HARNESS_SKIP_82) await scenario('#82: the permission menu shows the three levels with their texts from the single source; a wider level asks for consent (refused: unchanged; allowed: kept after reload, in the throwaway configuration only)', async () => {
    const src = JSON.parse(readFileSync(join(repo, 'vscode', 'permission-levels.json'), 'utf8'))
    await click('#perm'); const menu = await text('#permMenu')
    for (const l of src.levels) { if (!menu.includes(l.name)) throw new Error(`level not shown: ${l.name}`); if (!menu.includes(l.description.slice(0, 40))) throw new Error(`description not shown: ${l.id}`) }
    if (!/Managed access\s+✓/.test(menu)) throw new Error('the current level is not marked')
    await host.screenshot(join(out, 'permissions-dark.png'))
    host.setAnswer(undefined); const n = host.notes.length
    await ev(`[...document.querySelectorAll('#permMenu button')].find(b => b.innerText.includes('Hybrid')).click()`)
    await waitFor(() => host.notes.length > n, 'the consent dialog')
    const [kind, said] = host.notes.at(-1); if (kind !== 'warning' || !said.includes(src.limit.slice(0, 40)) || !said.includes(src.platform.slice(0, 30))) throw new Error('the consent text lacks the platform requirement or the limit')
    if (await text('#permText') !== 'Managed access') throw new Error('the level changed without consent')
    host.setAnswer('Allow'); await click('#perm'); await ev(`[...document.querySelectorAll('#permMenu button')].find(b => b.innerText.includes('Hybrid')).click()`)
    await waitFor(async () => /Hybrid/.test(await text('#permText') ?? ''), 'the new level to show')
    if (JSON.parse(readFileSync(join(dirs.cfg, 'config.json'), 'utf8')).permissions !== 'auto') throw new Error('not saved in the throwaway configuration')
    await host.reload(); await waitFor(async () => /Hybrid/.test(await text('#permText') ?? ''), 'the level to be kept after a reload')
    host.setAnswer(undefined); await click('#perm'); await ev(`[...document.querySelectorAll('#permMenu button')].find(b => b.innerText.includes('Managed')).click()`)   // lowering never asks
    await waitFor(async () => /Managed/.test(await text('#permText') ?? ''), 'the level to go back')
  })
  await scenario('4-6: a double click starts ONE resume, the button goes, the mission completes with the fake provider (3 requests), the conversation is not duplicated', async () => {
    const rows = await host.count('article.hist'); const sent = host.seenByHost.filter(t => t === 'resumeMission').length
    await ev("(() => { const b = document.querySelector('#chat .msg.orchestrator button'); b.click(); b.click(); return true })()")
    await waitFor(async () => host.seenByHost.filter(t => t === 'resumeMission').length === sent + 1, 'the resume message')
    if (host.seenByHost.filter(t => t === 'resumeMission').length !== sent + 1) throw new Error('two resume messages were sent')
    await waitFor(async () => !await host.count('#chat .msg.orchestrator button'), 'the button to go')
    const t0 = Date.now()
    await waitFor(async () => /Completed/i.test(await text('#chat') ?? '') && !/Suspended/.test(await text('#chat')), 'Completed to be shown', Number(process.env.HARNESS_WAIT ?? 300000))
    console.log(`resume took ${Math.round((Date.now() - t0) / 1000)} s to show Completed`)
    if (requests() !== 3) throw new Error(`${requests()} provider requests instead of 3`)
    await click('#histBtn'); await waitFor(() => host.count('article.hist'), 'history rows'); if (await host.count('article.hist') !== rows) throw new Error('the conversation was duplicated'); await click('#histBtn')
    await host.screenshot(join(out, 'completed-dark.png'))
  })
} finally {
  console.log(fixture.trim().split('\n').map(l => `fixture: ${l}`).join('\n'))
  for (const [n, r] of results) console.log(`${r === 'pass' ? 'PASS' : 'FAIL'}  ${n}${r === 'pass' ? '' : '\n      ' + r}`)
  console.log('posted to the page (last 12): ' + host.posted.slice(-12).join(', ')); console.log('engine processes still running: ' + execFileSync('sh', ['-c', 'pgrep -fc "app/cli.mjs" || true'], { encoding: 'utf8' }).trim())
  try { const convs = await import('../../app/conversations.mjs'); const idB = /conversation B \((\w+)\)/.exec(fixture)[1]; const rec = convs.get(dirs.proj, idB); const { describe: d2 } = await import('../../app/mission.mjs'); console.log('conversation B missions: ' + JSON.stringify((rec.missions ?? []).map(m => [m, d2(dirs.proj, m).status ?? (d2(dirs.proj, m).suspended ? 'suspended' : '?')]))) } catch (e) { console.log('conv dump failed: ' + e.message) }
  try { const { describe } = await import('../../app/mission.mjs'); console.log('engine view of visual-3: ' + JSON.stringify((({ status, suspended, halted }) => ({ status, suspended, halted }))(describe(dirs.proj, 'visual-3')))) } catch (e) { console.log('describe failed: ' + e.message) }
  console.log('run requests sent by the panel: ' + JSON.stringify(host.runRequests))
  console.log(`provider requests: ${requests()}; notifications: ${JSON.stringify(host.notes)}; MYRMIND log: ${JSON.stringify(host.logs.slice(-3))}`)
  await host.close(); provider.kill('SIGTERM')
  const after = newest(); console.log(`real data newest mtime before/after: ${JSON.stringify(before)} / ${JSON.stringify(after)} ${JSON.stringify(before) === JSON.stringify(after) ? '(unchanged)' : '(CHANGED)'}`)
  rmSync(root, { recursive: true, force: true })
}
process.exit(results.every(([, r]) => r === 'pass') ? 0 : 1)
