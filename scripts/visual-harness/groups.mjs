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
  const t0 = Date.now()
  await h.ev(`[...document.querySelectorAll('article.hist')].find(a => ${select}).querySelectorAll('button')[1].click()`)
  await h.waitFor(async () => (await h.text('#chatTitle'))?.trim() === title && await h.ev('state.session?.id') === id, `the page to show conversation "${title}" (${id})`)
  console.log(`NOTE opening "${title}" from its history card: ${Date.now() - t0} ms (real engine, throwaway data, headless browser; includes the 50 ms or so of the harness's own polling)`)
  await h.waitFor(() => h.ev("[...document.querySelectorAll('#chat .msg.orchestrator')].some(m => /Suspended|Completed/.test(m.innerText))"), 'the conversation to show its messages')
  if (!await h.ev("document.getElementById('historyPanel').hidden")) await h.click('#histBtn')
  eq(await h.ev('state.session.id'), id, 'conversation held by the page')
  // a resume button ignores clicks for a moment after its conversation is shown (it looks disabled): the scenarios click it only once it is armed
  await h.waitFor(async () => !(await h.ev("[...document.querySelectorAll('#chat button')].some(b => b.textContent === 'Resume this mission' && b.disabled)")), 'the resume button to be armed')
}
const openA = w => openConversation(w, A_SEL, 'make sum.sh add', w.convA)
const openB = w => openConversation(w, B_SEL, 'make sum.sh add (alone)', w.convB)
const resumeMessages = w => w.host.fromPage.filter(m => m.type === 'resumeMission')
const contrast = (h, sel) => h.ev(`(() => { const parse = c => c.match(/[\\d.]+/g).map(Number); const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const fg = parse(getComputedStyle(e).color); let n = e, bg = null; while (n && !bg) { const c = parse(getComputedStyle(n).backgroundColor); if ((c[3] ?? 1) > 0.5) bg = c; n = n.parentElement }
  bg ??= parse(getComputedStyle(document.documentElement).backgroundColor); const a = L(fg) + 0.05, b = L(bg) + 0.05; return Math.round((Math.max(a, b) / Math.min(a, b)) * 100) / 100 })()`)
const TRACE = `(() => { window.__trace = []; const q = s => document.querySelector(s); setInterval(() => { const b = [...document.querySelectorAll(${JSON.stringify(RESUME)})]; window.__trace.push({ busy: state.busy === true, buttons: b.length, enabled: b.filter(x => !x.disabled).length, working: !q('#working').hidden, title: q('#send').title, stop: !q('#stop').hidden, reset: q('#reset').disabled, send: q('#send').disabled, says: q('#workingText').textContent, chat: q('#chat').innerText, done: /Completed/.test(q('#chat').innerText) }) }, 20); return true })()`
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
      eq(menu.split(src.limit.slice(0, 30)).length - 1, 1, 'times the known limit is written in the menu'); eq(menu.split(src.platform.slice(0, 30)).length - 1, 1, 'times the platform requirement is written')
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
      await h.ev(`(() => { const b = document.querySelector(${JSON.stringify(RESUME)}); window.__clickAt = window.__trace.length; b.click(); const first = b.disabled && b.textContent === 'Resuming…'; b.click(); return first })()`).then(first => ok(first, 'the button was not disabled, and relabelled "Resuming…", by the first click itself'))
      await h.waitFor(() => resumeMessages(w).length >= 1, 'the resume message reaching the host'); await sleep(500)
      eq(resumeMessages(w).map(m => [m.conversation, m.mission]), [[w.convB, 'visual-3']], 'resume messages (conversation, mission)'); t0 = Date.now()
    })
    await t('5: preparation and execution are told apart, each in its own words; no suspension is announced meanwhile; the action is never visible AND enabled between the click and the end (samples every 20 ms)', async () => {
      await h.waitFor(() => h.ev('window.__trace.some(s => s.done && !s.busy)'), 'the mission to finish', 200000)
      const trace = await h.ev('window.__trace.slice(window.__clickAt)')
      eq(trace.filter(s => s.enabled).length, 0, 'samples where the action was visible AND enabled after the click')
      const under = trace.filter(s => s.busy || /Resuming/.test(s.chat))
      ok(under.length > 0, 'nothing was seen under way'); ok(under.every(s => s.working), 'the working line was hidden while something was under way')
      eq(under.filter(s => /Suspended/.test(s.chat)).length, 0, 'samples announcing a suspension while the mission was being resumed')
      const kind = s => /^Preparing the resume/.test(s.says) ? 'preparing' : /^Mission resumed/.test(s.says) ? 'starting' : 'running'
      const seen = under.map(kind).filter((k, i, all) => k !== all[i - 1])
      eq(seen[0], 'preparing', 'the first thing said'); ok(seen.includes('running'), `execution was never shown: ${seen}`)
      eq(seen, ['preparing', 'starting', 'running'].filter(k => seen.includes(k)), 'order of the steps (never back)')
      ok(under.filter(s => kind(s) === 'preparing').every(s => s.send && !s.stop), 'while nothing runs yet: sending is off and there is no stop button')
      ok(under.filter(s => s.busy && kind(s) === 'running').every(s => s.stop && s.reset && /Comment while it works/.test(s.title)), 'while it runs: stop shown, reset off, the send field says it comments')
      console.log(`NOTE steps seen after the click: ${seen.join(' → ')}`)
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
    await t('9: the person switches to conversation A right after clicking Resume on B: the click is either carried out for B/visual-3 or refused because the screen changed; never redirected; A and its missions are untouched', async () => {
      await h.click('#histBtn'); await h.waitFor(() => h.count('article.hist'), 'history rows')
      // same task of the page: click Resume (chat, B), then the history card of A — before the host has answered anything
      const n0 = h.notes.length
      await h.ev(`(() => { document.querySelector(${JSON.stringify(RESUME)}).click(); [...document.querySelectorAll('article.hist')].find(a => ${A_SEL}).querySelectorAll('button')[1].click(); return true })()`)
      await h.waitFor(() => resumeMessages(w).length >= 1, 'the resume message'); await sleep(500)
      eq(resumeMessages(w).map(m => [m.conversation, m.mission]), [[w.convB, 'visual-3']], 'resume messages')
      // what the host did with it depends on which of the two requests it settles first; both outcomes are safe, and nothing else is
      await h.waitFor(() => h.runRequests.length >= 1 || h.notes.slice(n0).some(([, s]) => /not resumed/.test(s)), 'the host to carry the click out or refuse it', wait)
      if (h.runRequests.length) {
        await h.waitFor(() => w.state('visual-3') !== 'suspended' && h.ev('!state.busy'), 'the resumed mission to end', wait)
        eq(w.state('visual-3'), 'SUCCESS', 'visual-3')
        ok(h.runRequests.every(r => r.mission === 'visual-3' && r.conversation === w.convB), `a run request targeted another mission: ${JSON.stringify(h.runRequests)}`)
        console.log('NOTE race 9: the resume was carried out for B/visual-3')
      } else {
        eq(w.state('visual-3'), 'suspended', 'B/visual-3 after a refusal')
        ok(h.notes.slice(n0).some(([, s]) => /conversation on screen changed/.test(s)), `the refusal does not say why: ${JSON.stringify(h.notes.slice(n0))}`)
        console.log('NOTE race 9: the resume was refused (the conversation on screen changed first); nothing was started')
      }
      eq([w.state('visual-1'), w.state('visual-2')], ['suspended', 'suspended'], 'A missions')
      ok((await h.count(RESUME)) <= 1, 'more than one Resume button')
    })
  },

  // #113: opening a conversation from its history card closes the history at once; the conversation still shown meanwhile takes no resume click
  cardOpen: async (w, t) => {
    const h = await w.open('dark', { latencyMs: 1500 })
    await t('#113: the card closes the history at once; a click where the previous conversation had its Resume button starts nothing; nothing is run', async () => {
      await openA(w)
      const P = await h.ev(`(() => { const e = document.querySelector(${JSON.stringify(RESUME)}); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
      await h.click('#histBtn'); await h.waitFor(() => h.count('article.hist'), 'history rows')
      await h.ev(`[...document.querySelectorAll('article.hist')].find(a => ${B_SEL}).querySelectorAll('button')[1].click()`)
      eq(await h.ev("document.getElementById('historyPanel').hidden"), true, 'history closed at the click')
      eq(await h.ev('state.session.id'), w.convA, 'the previous conversation is still shown')
      eq(await h.ev("[document.getElementById('working').hidden, document.getElementById('workingText').textContent, document.getElementById('send').disabled]"), [false, 'Opening the conversation…', true], 'indicator at the click: shown, its words, sending off')
      await h.pointClick(P[0], P[1]); await sleep(100); await h.pointClick(P[0], P[1])
      await h.waitFor(async () => await h.ev('state.session?.id') === w.convB, 'B on screen', 60000); await sleep(3000)
      eq(await h.ev("[document.getElementById('working').hidden, document.getElementById('send').disabled]"), [true, false], 'indicator once shown: gone, sending on again')
      eq(resumeMessages(w), [], 'resume messages'); eq(h.runRequests, [], 'run requests'); eq(['visual-1', 'visual-2', 'visual-3'].map(m => w.state(m)), ['suspended', 'suspended', 'suspended'], 'missions')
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
    await t('13: when a conversation with a suspended mission is shown, its button is disabled at first sight and ignores a click in the first moment; it is enabled shortly after, and nothing was sent', async () => {
      // an observer clicks the button the instant it appears, as a click aimed at what was under the pointer a moment before would
      await h.ev(`(() => { window.__early = null; new MutationObserver((_, o) => { const b = [...document.querySelectorAll('#chat button')].find(x => x.textContent === 'Resume this mission'); if (b) { window.__early = { disabled: b.disabled }; b.click(); b.dispatchEvent(new MouseEvent('click', { bubbles: true })); o.disconnect() } }).observe(document.getElementById('chat'), { childList: true, subtree: true }); return true })()`)
      await openB(w)
      const early = await h.ev('window.__early'); ok(early, 'the button was never seen appearing'); eq(early.disabled, true, 'the button at first sight is disabled')
      await sleep(500); eq(resumeMessages(w).length, 0, 'resume messages after an early click')
      eq(w.state('visual-3'), 'suspended', 'the engine state of B/visual-3 after an early click')
      ok(!await h.ev(`document.querySelector(${JSON.stringify(RESUME)}).disabled`), 'the button is still disabled once the moment has passed')
    })
  },
}

// ---- diagnostic groups (not in the default run): can a slow navigation or repeated clicks start a resume nobody asked for? (incident of the recipe in the real VS Code)
// The clicks are REAL pointer clicks at fixed screen points: they land on whatever element is there when they arrive (the history overlay, a card, the chat button). The host answers are delayed by `latencyMs`.
const under = (h, x, y) => h.ev(`(() => { const e = document.elementFromPoint(${x}, ${y}); return e ? (e.tagName + ':' + (e.innerText ?? '').trim().slice(0, 24)) : null })()`)
const centre = (h, sel, nth) => h.ev(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})][${nth}]; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
async function ghost(w, t, title, { latencyMs, plan }) {
  const h = await w.open('dark', { latencyMs }); const t0 = Date.now(), line = []
  await t(title, async () => {
    await h.waitFor(() => h.ev("document.querySelectorAll('header.brand').length"), 'page'); await h.waitFor(() => h.ev("(state.history ?? []).length >= 2"), 'history data', 30000)
    await h.click('#histBtn'); await h.waitFor(() => h.count('article.hist'), 'history rows')
    const idx = await h.ev(`[...document.querySelectorAll('article.hist')].findIndex(a => ${B_SEL})`); ok(idx >= 0, 'card of B not found')
    const sel = `article.hist:nth-of-type(${idx + 1}) button`
    const P = await h.ev(`(() => { const e = [...document.querySelectorAll('article.hist')][${idx}].querySelectorAll('button')[1]; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
    for (const step of plan) {
      if (step.wait) { await sleep(step.wait); continue }
      if (step.closeHistory) { if (!await h.ev("document.getElementById('historyPanel').hidden")) await h.click('#histBtn'); line.push(`+${Date.now() - t0} ms history closed by the toggle`); continue }
      const el = await under(h, P[0], P[1]); line.push(`+${Date.now() - t0} ms click at the card's Resume point; under the pointer: ${el}; page shows: ${(await h.text('#chatTitle'))?.trim()}`)
      await h.pointClick(P[0], P[1])
    }
    await sleep(latencyMs * 3 + 1500)
    const resumes = h.fromPage.filter(m => m.type === 'resumeMission').map(m => ({ at: m.at - t0, conversation: m.conversation, mission: m.mission }))
    const chatBtn = await h.ev(`(() => { const b = document.querySelector(${JSON.stringify(RESUME)}); if (!b) return null; const r = b.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] })()`)
    console.log(`NOTE ${title.slice(0, 40)}: card Resume point ${P.map(Math.round)}; chat Resume rect ${JSON.stringify(chatBtn)}; ${line.join(' | ')}; host messages: ${h.fromPage.map(m => `${m.type}@${m.at - t0}`).join(',')}; resume messages: ${JSON.stringify(resumes)}; engine visual-3: ${w.state('visual-3')}`)
    eq(resumes, [], 'a resume request left the page although "Resume this mission" was never clicked')
  })
}
export const diagnostic = {
  ghostFast: (w, t) => ghost(w, t, 'G1 no latency: double click then triple click on the card Resume (80 ms apart)', { latencyMs: 0, plan: [{}, { wait: 80 }, {}, { wait: 80 }, {}] }),
  ghostSlow: (w, t) => ghost(w, t, 'G2 1.5 s latency: an impatient person clicks the card Resume every 400 ms for 6 s', { latencyMs: 1500, plan: Array.from({ length: 15 }, (_, i) => i ? [{ wait: 400 }, {}] : [{}]).flat() }),
  ghostClose: (w, t) => ghost(w, t, 'G3 1.5 s latency: click, close the history, click again at the same point 2 s later', { latencyMs: 1500, plan: [{}, { wait: 2200 }, { closeHistory: true }, { wait: 300 }, {}, { wait: 600 }, {}] }),
  ghostSlow3: (w, t) => ghost(w, t, 'G4 3 s latency: click, then again at 1 s, 2 s, 3.5 s, 5 s', { latencyMs: 3000, plan: [{}, { wait: 1000 }, {}, { wait: 1000 }, {}, { wait: 1500 }, {}, { wait: 1500 }, {}] }),
}

// Geometry of the two buttons: could the card's Resume (history overlay) and the chat's "Resume this mission" occupy the same screen point, in the window sizes a person may have?
diagnostic.geometry = async (w, t) => {
  const h = await w.open()
  await t('G5 geometry: does the point of the history card Resume of B fall on the chat Resume button once the history is closed? (several window sizes)', async () => {
    const rows = []
    for (const [vw, vh] of [[672, 636], [480, 900], [400, 700], [900, 700], [350, 560], [672, 400]]) {
      await h.setViewport(vw, vh); await sleep(300)
      if (await h.ev("document.getElementById('historyPanel').hidden")) await h.click('#histBtn'); await h.waitFor(() => h.count('article.hist'), 'history rows'); await sleep(200)
      const cards = await h.ev("[...document.querySelectorAll('article.hist')].map(a => ({ t: a.querySelector('b').innerText, b: [...a.querySelectorAll('button')].map(x => { const r = x.getBoundingClientRect(); return [x.innerText, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }) }))")
      await h.ev(`(() => { const a = [...document.querySelectorAll('article.hist')].find(a => ${B_SEL} && a.querySelectorAll('button').length >= 3); if (a) a.querySelectorAll('button')[1].click() })()`)
      await h.waitFor(async () => await h.ev('state.session?.id') === w.convB, 'B on screen'); if (!await h.ev("document.getElementById('historyPanel').hidden")) await h.click('#histBtn'); await sleep(300)
      const btn = await h.ev(`(() => { const b = document.querySelector(${JSON.stringify(RESUME)}); if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] })()`)
      const hit = (box, x, y, wd, ht) => !!box && box[0] < x + wd && x < box[0] + box[2] && box[1] < y + ht && y < box[1] + box[3]
      const over = cards.flatMap(c => c.b.filter(b => hit(btn, b[1], b[2], b[3], b[4])).map(b => `${c.t.slice(0, 18)}:${b[0]}`))
      rows.push(`${vw}x${vh}: chat button ${JSON.stringify(btn)}; history buttons that overlap its area: ${over.length ? over.join(', ') : 'none'}`)
    }
    console.log('NOTE ' + rows.join(' || '))
  })
}
