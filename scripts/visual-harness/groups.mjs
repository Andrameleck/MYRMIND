// The scenarios, in groups. A group needs its own world because a scenario can consume the fixture (a suspended mission can be resumed once). Numbers refer to docs/idees/procedure-verification-visuelle-0-6-2.md.
// Every interaction is preceded by a check of WHICH conversation and mission the page shows, and followed by a check that the expected action really happened (a message seen by the host, an engine state), not only that nothing failed.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const eq = (got, want, what) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`) }
const ok = (cond, what) => { if (!cond) throw new Error(what) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const A_SEL = "a.innerText.includes('2 missions')", B_SEL = "a.innerText.includes('alone')"
const RESUME = '#chat .msg.orchestrator button'
const wait = Number(process.env.HARNESS_WAIT ?? 300000)

// as a person does: the history button, the card's Resume, then close the history; waits for the TITLE and the conversation id the page holds, never for "some text"
async function openConversation(w, select, title, id) {
  const h = w.host
  if (await h.ev('state.session?.id') === id && (await h.text('#chatTitle'))?.trim() === title) return   // already shown
  if (await h.ev("document.getElementById('historyPanel').hidden")) await h.click('#histBtn')
  await h.waitFor(() => h.count('article.hist'), 'history rows')
  await h.ev(`[...document.querySelectorAll('article.hist')].find(a => ${select}).querySelectorAll('button')[1].click()`)
  await h.waitFor(async () => (await h.text('#chatTitle'))?.trim() === title && await h.ev('state.session?.id') === id, `the page to show conversation "${title}" (${id})`)
  await h.waitFor(() => h.ev("[...document.querySelectorAll('#chat .msg.orchestrator')].some(m => /Suspended|Completed/.test(m.innerText))"), 'the conversation to show its messages')
  if (!await h.ev("document.getElementById('historyPanel').hidden")) await h.click('#histBtn')
  eq(await h.ev('state.session.id'), id, 'conversation held by the page')
}
const openA = w => openConversation(w, A_SEL, 'make sum.sh add', w.convA)
const openB = w => openConversation(w, B_SEL, 'make sum.sh add (alone)', w.convB)
const resumeMessages = w => w.host.fromPage.filter(m => m.type === 'resumeMission')
const contrast = (h, sel) => h.ev(`(() => { const parse = c => c.match(/[\\d.]+/g).map(Number); const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const fg = parse(getComputedStyle(e).color); let n = e, bg = null; while (n && !bg) { const c = parse(getComputedStyle(n).backgroundColor); if ((c[3] ?? 1) > 0.5) bg = c; n = n.parentElement }
  bg ??= parse(getComputedStyle(document.documentElement).backgroundColor); const a = L(fg) + 0.05, b = L(bg) + 0.05; return Math.round((Math.max(a, b) / Math.min(a, b)) * 100) / 100 })()`)
const TRACE = `(() => { window.__trace = []; const q = s => document.querySelector(s); setInterval(() => { const b = [...document.querySelectorAll(${JSON.stringify(RESUME)})]; window.__trace.push({ busy: state.busy === true, buttons: b.length, enabled: b.filter(x => !x.disabled).length, working: !q('#working').hidden, title: q('#send').title, stop: !q('#stop').hidden, reset: q('#reset').disabled, done: /Completed/.test(q('#chat').innerText) }) }, 20); return true })()`
const menuButton = (h, text) => h.ev(`[...document.querySelectorAll('#permMenu button')].find(b => b.innerText.includes(${JSON.stringify(text)})).click()`)

export const groups = {
  // the page, the settings, the suspension texts, themes, a reopening on the same data, backticks, the permission menu (#82)
  read: async (w, t) => {
    const h = await w.open()
    await t('isolation: HOME, data and configuration of this process (and so of its engine) are the throwaway ones', async () => {
      eq(homedir(), w.dirs.home, 'HOME'); eq(process.env.MYRMIND_HOME, w.dirs.data, 'MYRMIND_HOME'); eq(process.env.MYRMIND_CONFIG_HOME, w.dirs.cfg, 'MYRMIND_CONFIG_HOME')
    })
    await t('#82/isolation: Settings lists the fake provider and model only', async () => {
      await h.click('[data-tab=settings]'); await h.waitFor(async () => /fk/.test(await h.ev('document.body.innerText')), 'settings to show the model')
      const txt = await h.ev('document.body.innerText'); ok(/local/.test(txt), 'provider local not shown')
      await h.screenshot(join(w.out, 'settings-dark.png'))
    })
    await t('7: conversation A (two suspended missions): both described as suspended, only the latest offers Resume', async () => {
      await openA(w); const txt = await h.text('#chat')
      eq((txt.match(/Suspended/g) ?? []).length, 2, 'suspension messages in A')
      eq(await h.count(RESUME), 1, 'Resume buttons in A')
      const msgs = await h.ev("[...document.querySelectorAll('#chat .msg.orchestrator')].filter(m => /Suspended/.test(m.innerText)).map(m => m.querySelectorAll('button').length)")
      eq(msgs, [0, 1], 'button on the first / second suspension message')
      await h.screenshot(join(w.out, 'conversation-a-dark.png'))
    })
    let reason
    await t('1-3: conversation B opens with the suspension message, the promise texts and exactly one Resume button; no wrong status word', async () => {
      await openB(w); const txt = await h.text('#chat'); reason = txt
      ok(!/Completed|Failed|Cancelled|paused/i.test(txt.replace(/Suspended/gi, '')), 'a wrong status word is shown')
      for (const [re, what] of [[/not finished, not running/i, 'not finished, not running'], [/same mission/i, 'same mission'], [/does not guarantee/i, 'no guarantee about an external operation'], [/does not restore a remote session/i, 'no remote session restored']]) ok(re.test(txt), `promise text missing: ${what}`)
      eq(await h.count(RESUME), 1, 'Resume buttons in B'); eq(await h.text(RESUME), 'Resume this mission', 'button label')
      ok(!await h.ev(`document.querySelector(${JSON.stringify(RESUME)}).disabled`), 'the button is disabled before any click')
      await h.screenshot(join(w.out, 'suspended-dark.png'))
    })
    await t('11: readable in both themes (contrast of the message text and of the button ≥ 4.5 with the approximate theme variables; screenshots taken; aesthetics remain a human judgement)', async () => {
      for (const theme of ['dark', 'light']) {
        await h.setTheme(theme); const c = { text: await contrast(h, '#chat .msg.orchestrator'), button: await contrast(h, RESUME) }
        ok(c.text >= 4.5 && c.button >= 4.5, `${theme}: contrast ${JSON.stringify(c)}`)
        await h.screenshot(join(w.out, `suspended-${theme}.png`))
        await h.click('#perm'); await h.screenshot(join(w.out, `permissions-${theme}.png`)); await h.click('#perm')
      }
      await h.setTheme('dark')
    })
    await t('10: closing and reopening on the same data (a new host, a new browser): B is still suspended, with the same text and one button; the engine agrees', async () => {
      eq(w.state('visual-3'), 'suspended', 'engine state before')
      await w.reopen(); await w.host.waitFor(() => w.host.count('article.hist') || w.host.click('#histBtn'), 'history'); await openB(w)
      eq((await w.host.text('#chat')), reason, 'text of B after the reopening'); eq(await w.host.count(RESUME), 1, 'Resume buttons after reopening'); eq(w.state('visual-3'), 'suspended', 'engine state after')
    })
    await t('#82: three levels with their texts from the single source; a wider level asks for consent (refused: unchanged; allowed: kept after a reload, in the throwaway configuration only); lowering never asks', async () => {
      const h2 = w.host, src = JSON.parse(readFileSync(join(w.repo, 'vscode', 'permission-levels.json'), 'utf8'))
      await h2.click('#perm'); const menu = await h2.text('#permMenu')
      for (const l of src.levels) { ok(menu.includes(l.name), `level not shown: ${l.name}`); ok(menu.includes(l.description.slice(0, 40)), `description not shown: ${l.id}`) }
      ok(/Managed access\s+✓/.test(menu), 'the current level is not marked')
      console.log(`NOTE permission menu: the known-limit text appears ${menu.split(src.limit.slice(0, 30)).length - 1} time(s), the menu is ${await h2.ev("document.getElementById('permMenu').scrollHeight")} px high in a 900 px viewport, ${menu.length} characters`)
      h2.setAnswer(undefined); const n = h2.notes.length; await menuButton(h2, 'Hybrid')
      await h2.waitFor(() => h2.notes.length > n, 'the consent dialog')
      const [kind, said] = h2.notes.at(-1); ok(kind === 'warning' && said.includes(src.limit.slice(0, 40)) && said.includes(src.platform.slice(0, 30)), 'the consent text lacks the platform requirement or the limit')
      await sleep(300); eq(await h2.text('#permText'), 'Managed access', 'level after a refused consent'); eq(JSON.parse(readFileSync(join(w.dirs.cfg, 'config.json'), 'utf8')).permissions, 'project', 'saved level after a refusal')
      h2.setAnswer('Allow'); await h2.click('#perm'); await menuButton(h2, 'Hybrid')
      await h2.waitFor(async () => /Hybrid/.test(await h2.text('#permText') ?? ''), 'the new level to show')
      eq(JSON.parse(readFileSync(join(w.dirs.cfg, 'config.json'), 'utf8')).permissions, 'auto', 'saved level'); await h2.reload(); await h2.waitFor(async () => /Hybrid/.test(await h2.text('#permText') ?? ''), 'the level to be kept after a reload')
      h2.setAnswer(undefined); const m = h2.notes.length; await h2.click('#perm'); await menuButton(h2, 'Managed')
      await h2.waitFor(async () => /Managed/.test(await h2.text('#permText') ?? ''), 'the level to go back'); eq(h2.notes.length, m, 'dialogs when lowering')
    })
  },

  // 4, 5, 6: one resume by a double click
  resume: async (w, t) => {
    const h = await w.open(); await openB(w)
    let t0
    await t('4: a double click sends ONE resume request, for the conversation and mission shown (B, visual-3); the button is disabled at once', async () => {
      eq(w.state('visual-3'), 'suspended', 'engine state before')
      await h.ev(TRACE)   // samples the page every 20 ms from now on, so scenario 5 judges what was SEEN during the run, not one instant
      await h.ev(`(() => { const b = document.querySelector(${JSON.stringify(RESUME)}); window.__clickAt = window.__trace.length; b.click(); const first = b.disabled; b.click(); return first })()`).then(first => ok(first, 'the button was not disabled by the first click'))
      await h.waitFor(() => resumeMessages(w).length >= 1, 'the resume message reaching the host'); await sleep(500)
      eq(resumeMessages(w).map(m => [m.conversation, m.mission]), [[w.convB, 'visual-3']], 'resume messages (conversation, mission)'); t0 = Date.now()
    })
    await t('5: while it works (page busy) the button is gone and the page says the mission works; the action is never visible AND enabled between the click and the end (judged on samples taken every 20 ms)', async () => {
      await h.waitFor(() => h.ev('window.__trace.some(s => s.busy)'), 'the page to be busy')
      await h.waitFor(() => h.ev('window.__trace.slice(window.__clickAt).some(s => s.busy && s.working && !s.buttons)'), 'the page to be busy with the working line shown and the button removed')
      const trace = await h.ev('window.__trace.slice(window.__clickAt)'), busy = trace.filter(s => s.busy)
      ok(busy.length > 0, 'the page was never busy')
      const gone = busy.findIndex(s => !s.buttons); ok(gone >= 0, 'the Resume button never went while busy'); eq(busy.slice(gone).filter(s => s.buttons).length, 0, 'samples where the button came back while busy')
      if (gone > 0) console.log(`NOTE the page was busy for ~${gone * 20} ms before the (already disabled) button was removed`)
      ok(busy.slice(gone).every(s => s.working), 'the working line was hidden while busy'); ok(busy.slice(gone).every(s => /Comment while it works/.test(s.title)), 'the send field does not announce that the mission works'); ok(busy.slice(gone).every(s => s.stop && s.reset), 'stop hidden or reset enabled while busy')
      eq(trace.filter(s => s.enabled).length, 0, 'samples where the action was visible AND enabled after the click')
      const gap = trace.filter(s => !s.busy && s.buttons).length; if (gap) console.log(`NOTE the action stayed visible, but disabled, in ${gap} sample(s) before the page became busy`)
      await h.screenshot(join(w.out, 'working-dark.png'))
    })
    await t('6: after the resume the suspension message is gone, Completed is shown, the engine agrees (visual-3 finished, A untouched), 3 provider requests, no duplicate conversation', async () => {
      const rows = await (async () => { await h.click('#histBtn'); await h.waitFor(() => h.count('article.hist'), 'history rows'); const n = await h.count('article.hist'); await h.click('#histBtn'); return n })()
      await h.waitFor(async () => !await h.ev('state.busy') && /Completed/i.test(await h.text('#chat') ?? ''), 'Completed to be shown', wait)
      const secs = Math.round((Date.now() - t0) / 1000); console.log(`NOTE resume took ${secs} s`)
      ok(!/Suspended/.test(await h.text('#chat')), 'the suspension message is still shown'); eq(w.state('visual-3'), 'SUCCESS', 'engine state of visual-3'); eq([w.state('visual-1'), w.state('visual-2')], ['suspended', 'suspended'], 'other missions')
      eq(w.requests(), 3, 'provider requests'); await h.click('#histBtn'); eq(await h.count('article.hist'), rows, 'history rows'); await h.click('#histBtn')
      eq(w.host.runRequests.map(r => [r.mission, r.conversation]), [['visual-3', w.convB]], 'run requests'); await h.screenshot(join(w.out, 'completed-dark.png'))
    })
    await t('12: a report with backticks and an unclosed code fence (the fake provider\'s summary) is shown as text; the page layout survives (no horizontal overflow, input usable, Completed shown)', async () => {
      const txt = await h.text('#chat'); ok(txt.includes('documented') && txt.includes('sum.sh') && txt.includes('unclosed fence'), 'the report with backticks is not shown'); ok(/Completed/.test(txt), 'Completed missing')
      ok(!await h.ev("document.getElementById('chat').scrollWidth > document.getElementById('chat').clientWidth + 1"), 'horizontal overflow in the chat')
      ok(await h.ev("(() => { const i = document.getElementById('input'); return !i.disabled && i.offsetHeight > 0 })()"), 'the input is not usable'); await h.screenshot(join(w.out, 'backticks-dark.png'))
    })
  },

  // 9: the conversation changes at the very moment of the click
  race: async (w, t) => {
    const h = await w.open(); await openB(w)
    await t('9: the person switches to conversation A right after clicking Resume on B: only B/visual-3 is resumed; A and its missions are untouched', async () => {
      await h.click('#histBtn'); await h.waitFor(() => h.count('article.hist'), 'history rows')
      // same task of the page: click Resume (chat, B), then the history card of A — before the host has answered anything
      await h.ev(`(() => { document.querySelector(${JSON.stringify(RESUME)}).click(); [...document.querySelectorAll('article.hist')].find(a => ${A_SEL}).querySelectorAll('button')[1].click(); return true })()`)
      await h.waitFor(() => resumeMessages(w).length >= 1, 'the resume message'); await sleep(500)
      eq(resumeMessages(w).map(m => [m.conversation, m.mission]), [[w.convB, 'visual-3']], 'resume messages')
      await h.waitFor(() => w.state('visual-3') !== 'suspended' && h.ev('!state.busy'), 'the resumed mission to end', wait)
      eq(w.state('visual-3'), 'SUCCESS', 'visual-3'); eq([w.state('visual-1'), w.state('visual-2')], ['suspended', 'suspended'], 'A missions')
      ok(w.host.runRequests.every(r => r.mission === 'visual-3' && r.conversation === w.convB), `a run request targeted another mission: ${JSON.stringify(w.host.runRequests)}`)
      ok((await h.count(RESUME)) <= 1, 'more than one Resume button')
    })
  },

  // 8: a typed sentence is an ordinary message
  typed: async (w, t) => {
    const h = await w.open(); await openA(w)
    await t('8: "Resume this mission (recommended)" typed by hand in the send field (real keystrokes) is an ordinary message: no resume request; the engine keeps both suspended missions of A', async () => {
      const sentence = 'Resume this mission (recommended)'
      await h.typeText('#input', sentence); eq(await h.ev("document.getElementById('input').value"), sentence, 'text typed'); await h.pressEnter()
      await h.waitFor(() => h.fromPage.some(m => m.type === 'send'), 'the send message')
      eq(h.fromPage.filter(m => m.type === 'send').map(m => m.text), [sentence], 'texts sent'); eq(resumeMessages(w).length, 0, 'resume messages')
      await h.waitFor(() => h.runRequests.length >= 1, 'the run request'); eq(h.runRequests.map(r => [r.objective, r.conversation]), [[sentence, w.convA]], 'run requests (objective, conversation)'); ok(!h.runRequests[0].mission, 'the run request names a mission to resume')
      await h.waitFor(() => h.ev("[...document.querySelectorAll('#chat .msg.user')].some(m => m.innerText.includes('Resume this mission (recommended)'))"), 'the sentence shown as the person\'s message')
      await sleep(1500); await h.waitFor(() => h.ev('!state.busy'), 'the ordinary mission to end', wait)
      eq([w.state('visual-1'), w.state('visual-2')], ['suspended', 'suspended'], 'missions of A')
    })
  },
}
