// Hive mode: stigmergy. Nobody hands out work. The environment (<project>/.scratch/<hive>/hive.json) holds needs;
// each agent reads it, chooses one, changes a small part and leaves what triggers the next needs.
//   - castes: explorer, architect, builder, verifier, repairer, cleaner. An agent leaves its caste only when it has
//     nothing to do;
//   - a delivery of code raises a "to check", a rejected check raises a "defect": the cascade feeds itself;
//   - four control rods: few needs per delivery, limited depth, an unwanted need evaporates, and past a budget the
//     queen (the orchestrator) decides;
//   - what the hive learns goes to the wiki of the conversation, unconfirmed until another agent has checked it.
// The story is also written, readable, in the forum thread of the hive.
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { spent } from './usage.mjs'

const num = (name, fallback) => Number(process.env[name]) || fallback
const LEASE_MS = num('HIVE_LEASE_S', 900) * 1000 // a claim left silent this long is free again
const GRACE_MS = num('HIVE_GRACE_S', 120) * 1000 // time given to launched agents to show up
const WAIT_S = num('HIVE_WAIT_S', 540)
const BUDGET = num('HIVE_BUDGET', 800000) // weighted tokens of the whole swarm before the queen is asked
const MAX_AGENTS = num('HIVE_MAX_AGENTS', 6)
const FAN_OUT = 3 // needs one delivery may raise
const DEPTH = 3
const MAX_NEEDS = 40
const OFFERS = 3 // an agent's need passed over this many times, unconfirmed, evaporates
const MENU = 3
const ESCALATE = 2 // failures after which a stronger model is wanted
const STUCK = 3 // failures after which the queen arbitrates
const PROBES = 5 // hostile inputs a verifier tries before it may pass code

// Each caste and the kind of need it reacts to.
export const CASTES = { explorer: 'explore', architect: 'design', builder: 'build', verifier: 'verify', repairer: 'repair', cleaner: 'clean' }
const CASTE_OF = Object.fromEntries(Object.entries(CASTES).map(([caste, kind]) => [kind, caste]))
const DOES = {
  explorer: 'Look and report; write no code. Deliver what you found, and raise the needs it reveals.',
  architect: 'Fix the shared names and interfaces, write no implementation. Deliver them, and raise the small needs that build them.',
  builder: 'Build exactly what the criteria ask, with its test, in your files only.',
  verifier: `Try to break it, not to confirm it: the author\'s tests only show what the author thought of. Run at least ${PROBES} hostile inputs of your own (empty, huge, wrong type, accents and other alphabets, invisible or combining characters, boundaries), and compare each result with the goal, not only with the criteria. One result that contradicts the goal is a "fail", even if every test passes and the author calls it a known limit. Change no file.`,
  repairer: 'Fix the defect listed, nothing else, and keep what works.',
  cleaner: 'Read the wiki pages, merge duplicates, remove what is outdated, keep index.md right. Change no code.',
}
const CODE = ['build', 'repair'] // what must be checked by another agent
const CLOSED = ['done', 'dropped', 'evaporated']
const TIER_NAMES = ['', 'a light model', 'a medium model', 'an expert model']

const oneLine = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const cut = (t, n) => t.length > n ? `${t.slice(0, n - 1)}…` : t
const stamp = () => new Date().toLocaleString('sv-SE').slice(0, 16)
const need_ = (value, name) => {
  const text = oneLine(value)
  if (!text) throw new Error(`"${name}" is required`)
  return text
}
const pause = ms => new Promise(r => setTimeout(r, ms))
const path_ = f => oneLine(f).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
const covers = (a, b) => a === b || b.startsWith(`${a}/`) || a.startsWith(`${b}/`)
const overlap = (x, y) => x.some(a => y.some(b => covers(a, b)))
const prose = n => n.files.length > 0 && n.files.every(f => /\.(md|txt|rst|tex)$/i.test(f))

export function hiveTools({ dir, agent, locked }) {
  const project = resolve(dir, '..')
  const home = id => {
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(String(id))) throw new Error(`invalid hive id: ${id}`)
    return join(project, '.scratch', id)
  }
  const stateOf = id => join(home(id), 'hive.json')
  const threadOf = id => join(dir, `${id}.md`)
  const read = file => { try { return readFileSync(file, 'utf8') } catch { return '' } }

  const tiers = () => {
    try { return JSON.parse(readFileSync(process.env.HIVE_TIERS || new URL('../config/tiers.json', import.meta.url), 'utf8')) } catch { return {} }
  }
  const strength = model => tiers()[model] ?? (/haiku|luna|mini|nano|small|flash|lite|oss|qwen/i.test(model) ? 1 : /opus|astra|fable/i.test(model) ? 3 : 2)

  function say(id, type, author, text, to) {
    const file = threadOf(id)
    locked(file, () => {
      const n = (readFileSync(file, 'utf8').match(/^## \[\d+\] /gm)?.length ?? 0) + 1
      appendFileSync(file, `\n## [${n}] ${type.toUpperCase()} — ${author}${to ? ` → ${to}` : ''} — ${stamp()}\n\n${text.replace(/^(## \[)/gm, '\\$1')}\n`)
    })
  }

  // ---- The wiki of the conversation (.myrmind/current names its folder), written by the program.
  const wiki = () => {
    const at = oneLine(read(join(project, '.myrmind', 'current')))
    if (!at) return ''
    const folder = resolve(project, at)
    return folder.startsWith(project + sep) ? folder : ''
  }
  function page(name, title, body) {
    const folder = wiki()
    if (!folder) return
    mkdirSync(folder, { recursive: true })
    locked(join(folder, 'index.md'), () => {
      writeFileSync(join(folder, `${name}.md`), `# ${title}\n\n${body}\n`)
      const index = read(join(folder, 'index.md')) || '# Index\n'
      if (!index.includes(`](${name}.md)`)) writeFileSync(join(folder, 'index.md'), `${index.trimEnd()}\n- [${title.replace(/[[\]]/g, '')}](${name}.md)\n`)
      appendFileSync(join(folder, 'log.md'), `- ${stamp()} ${name}: ${cut(oneLine(body), 160)}\n`)
    })
  }
  const pageName = (id, n) => `hive-${id.slice(11, 40)}-${n.id}`.replace(/[^a-z0-9-]+/gi, '-').toLowerCase()
  const record = (hive, n) => page(pageName(hive.id, n), n.title,
    `_${n.checked ? `Confirmed by ${n.checked}` : 'Unconfirmed'} — by ${n.author}, ${stamp()}._\n\n${n.summary}${n.files.length ? `\n\nFiles: ${n.files.join(', ')}` : ''}${n.proof ? `\n\nProof: ${n.proof}` : ''}`)

  // ---- State
  const trace = (hive, t) => { const full = { n: ++hive.last, at: Date.now(), ...t }; hive.traces.push(full); return full }
  const find = (hive, id) => {
    const n = hive.tasks.find(t => t.id === oneLine(id))
    if (!n) throw new Error(`no need "${id}" (needs: ${hive.tasks.map(t => t.id).join(', ')})`)
    return n
  }
  const alive = a => !a.ended && Date.now() - a.last < LEASE_MS
  const depsDone = (hive, n) => n.after.every(a => CLOSED.includes(find(hive, a).status))
  const over = hive => hive.tasks.every(n => CLOSED.includes(n.status))
  const spentBy = hive => { let total = 0; for (const [name, tokens] of spent(hive.events)) if (hive.agents[name]) total += tokens; return total }

  function add(hive, spec) {
    const count = hive.tasks.filter(n => n.kind === spec.kind).length + 1
    const n = {
      id: `${spec.kind}-${count}`, level: 'simple', files: [], after: [], criteria: [], depth: 0, by: 'queen',
      status: 'open', failures: [], passed: 0, ...spec,
    }
    hive.tasks.push(n)
    return n
  }

  // What the environment does by itself: silent claims are released, work on files keeps a claim.
  function evolve(hive) {
    for (const n of hive.tasks) {
      if (n.status !== 'claimed') continue
      const touched = n.files.some(f => { try { return statSync(resolve(project, f)).mtimeMs > n.lease - LEASE_MS + 1000 } catch { return false } })
      if (touched) n.lease = Date.now() + LEASE_MS
      if (n.lease < Date.now()) {
        trace(hive, { type: 'deadend', by: 'hive', need: n.id, text: `${n.owner} went silent on ${n.id}: it is free again, check what is already written` })
        Object.assign(n, { status: 'open', owner: undefined })
      }
    }
    // Once, at the end: tidy the wiki if the hive filled it.
    if (!hive.cleaned && over(hive) && hive.tasks.filter(n => n.summary).length >= 3 && wiki()) {
      hive.cleaned = true
      add(hive, { kind: 'clean', title: 'Tidy the wiki of this conversation', criteria: ['index.md lists every page once, no page repeats another'], by: 'hive' })
    }
  }

  function with_(id, change) {
    const file = stateOf(id)
    try { statSync(file) } catch { throw new Error(`no hive "${id}"`) }
    return locked(file, () => {
      const hive = JSON.parse(readFileSync(file, 'utf8'))
      hive.id = id
      evolve(hive)
      const result = change(hive)
      writeFileSync(file, JSON.stringify(hive, null, 1))
      return result
    })
  }

  const member = (hive, name) => {
    const who = oneLine(name)
    if (!/^[\p{L}\p{N}_.-]{1,40}$/u.test(who) || /^(orchestrator|queen|human|hive)$/i.test(who)) throw new Error('"as" is required: your agent name')
    const me = hive.agents[who] ??= { seen: 0, tier: 1 }
    Object.assign(me, { last: Date.now(), ended: false })
    if (process.env.FORUM_CANNOT_RUN && agent !== 'orchestrator') me.cannotRun = true
    for (const n of hive.tasks) if (n.owner === who && n.status === 'claimed') n.lease = Date.now() + LEASE_MS
    return who
  }

  // ---- Choosing
  const tierFor = n => n.level === 'medium' ? 2 : 1
  const mayTake = (hive, who, n) => {
    const me = hive.agents[who]
    if (n.status !== 'open' || !depsDone(hive, n)) return false
    if (me.tier < tierFor(n) && (n.unmet ?? 0) < 2) return false
    if (hive.tasks.some(o => o !== n && o.status === 'claimed' && overlap(o.files, n.files))) return false
    if (n.kind !== 'verify') return true
    const target = find(hive, n.of)
    return target.author !== who && !n.unable?.includes(who) && (prose(target) || !me.cannotRun)
  }
  // Checks and repairs first: they unblock the others. Then the caste's own needs, then the most confirmed.
  const menu = (hive, who) => {
    const own = CASTES[hive.agents[who].caste]
    const rank = n => (n.kind === own ? 0 : 10) + (n.kind === 'verify' ? 0 : n.kind === 'repair' ? 1 : 2) - Math.min(n.confirmed?.length ?? 0, 1)
    const list = hive.tasks.filter(n => mayTake(hive, who, n)).sort((a, b) => rank(a) - rank(b))
    const mine = list.filter(n => n.kind === own)
    return (mine.length ? mine : list).slice(0, MENU)
  }
  const line = n => `- ${n.id} [${CASTE_OF[n.kind]}]: ${n.title}${n.files.length ? ` — ${n.files.join(', ')}` : ''}${n.confirmed?.length ? ` (confirmed x${n.confirmed.length})` : ''}`

  // What others left since this agent last looked: a few short lines.
  function sense(hive, who) {
    const me = hive.agents[who]
    const fresh = hive.traces.filter(t => t.n > me.seen && t.by !== who && ['deadend', 'discovery', 'decision'].includes(t.type) && (!t.to || t.to === who)).slice(-6)
    me.seen = hive.last
    return fresh.length ? `\n\nIN THE HIVE (new):\n${fresh.map(t => `- ${t.type} · ${t.by}: ${t.text}`).join('\n')}` : ''
  }

  function brief(hive, n) {
    const target = n.of && find(hive, n.of)
    const built = n.after.map(a => find(hive, a)).filter(d => d.summary).map(d => `Built on ${d.id}: ${d.summary}${d.files.length ? ` — ${d.files.join(', ')}` : ''}`)
    const criteria = (target ?? n).criteria
    return [
      `NEED ${n.id} [${CASTE_OF[n.kind]}]: ${n.title}`,
      DOES[CASTE_OF[n.kind]],
      `Goal of the hive: ${hive.goal}`,
      `Files: ${(target ?? n).files.join(', ') || 'none declared'}`,
      criteria.length && `Criteria:\n${criteria.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
      ...built,
      n.kind === 'verify' && `${target.author} says: ${target.summary}\nHow to check: ${target.how || 'run its tests'}`,
      n.kind === 'repair' && `Rejected:\n${target.failures.map(f => `- ${f}`).join('\n')}`,
      n.kind === 'clean' && `Wiki folder: ${wiki()}`,
      n.kind === 'verify' ? 'End with hive_check: verdict, evidence, in "ran" the command you executed, and in "probes" each input you tried with what came out.'
        : `End with hive_done. You may raise up to ${FAN_OUT} small needs there, only ones the goal requires${n.depth >= DEPTH ? ' (none here: this need is already at the depth limit)' : ''}.`,
    ].filter(Boolean).join('\n')
  }

  // ---- Tools
  const spec = n => ({
    title: cut(need_(n.title, 'need title'), 200),
    kind: CASTES[n.caste] && !['verify', 'repair', 'clean'].includes(CASTES[n.caste]) ? CASTES[n.caste] : 'build',
    level: n.level === 'medium' ? 'medium' : 'simple',
    files: (n.files ?? []).map(path_).filter(Boolean),
    criteria: (n.criteria ?? []).map(oneLine).filter(Boolean),
    after: (n.after ?? []).map(oneLine),
    test: oneLine(n.test) || undefined,
  })

  function create({ title, goal, done_when, needs, budget }) {
    if (agent !== 'orchestrator') throw new Error('reserved to the queen (the orchestrator)')
    if (!Array.isArray(needs) || !needs.length || needs.length > 8) throw new Error('"needs": 1 to 8 first needs; the swarm raises the others')
    const name = need_(title, 'title')
    const hive = { events: process.env.HARNESS_EVENTS, title: name, goal: need_(goal, 'goal'), done: need_(done_when, 'done_when'), created: Date.now(), last: 0, budget: Math.max(Number(budget) || 0, BUDGET), tasks: [], traces: [], agents: {} }
    // "after" may name an earlier need by its title or by its id ("build-1").
    const byTitle = new Map()
    for (const raw of needs) {
      const s = spec(raw)
      s.after = s.after.map(a => {
        const id = byTitle.get(a) ?? (hive.tasks.some(n => n.id === a) ? a : undefined)
        if (!id) throw new Error(`"after": "${a}" is not an earlier need (give its title)`)
        return id
      })
      byTitle.set(s.title, add(hive, s).id)
    }
    const slug = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'hive'
    mkdirSync(dir, { recursive: true })
    let id
    for (let i = 1; ; i++) {
      id = `${stamp().slice(0, 10)}-${slug}${i > 1 ? `-${i}` : ''}`
      try { writeFileSync(threadOf(id), `# ${name}\n`, { flag: 'wx' }); break } catch (e) { if (e.code !== 'EEXIST') throw e }
    }
    mkdirSync(home(id), { recursive: true })
    writeFileSync(stateOf(id), JSON.stringify(hive, null, 1))
    say(id, 'info', 'orchestrator', `### Team: Hive\n\n### Goal\n${hive.goal}\n\n### Done when\n${hive.done}\n\n### First needs\n${hive.tasks.map(line).join('\n')}`)
    return `opened thread ${id} (${threadOf(id)})\nteam: Hive\n${hive.tasks.length} needs. Launch a few light agents, each with a caste (${Object.keys(CASTES).join(', ')}) and this prompt, adding no rule: "You are <name>, a <caste> of hive ${id}. Call hive_next(hive="${id}", as="<name>", caste="<caste>", model="<agent id>") and do what it answers, again and again, until it answers HIVE DONE." Then call hive_watch.`
  }

  async function next({ hive: id, as, caste, model }) {
    const end = Date.now() + WAIT_S * 1000
    with_(id, hive => {
      const me = hive.agents[member(hive, as)]
      if (CASTES[caste]) me.caste = caste
      if (oneLine(model)) me.tier = strength(oneLine(model))
    })
    for (;;) {
      const answer = with_(id, hive => {
        const who = member(hive, as)
        const held = hive.tasks.find(n => n.owner === who && n.status === 'claimed')
        if (held) return `You already hold this one.\n${brief(hive, held)}${sense(hive, who)}`
        if (over(hive) || hive.stopped) { hive.agents[who].ended = true; return 'HIVE DONE: nothing left. End now with a two-line report.' }
        if (hive.paused) return null
        const list = menu(hive, who)
        if (!list.length) return null
        hive.agents[who].offered = list.map(n => n.id)
        const own = hive.agents[who].caste
        const moved = own && list[0].kind !== CASTES[own] ? `Nothing for a ${own} right now: you may change role.\n` : ''
        return `${moved}Needs open to you:\n${list.map(line).join('\n')}\nChoose one: hive_take(need="...").${sense(hive, who)}`
      })
      asleep(id, as, !answer && Date.now() < end)
      if (answer) return answer
      if (Date.now() >= end) return 'WAIT: no need is open to you yet. Call hive_next again.'
      await pause(1000)
    }
  }

  function take({ hive: id, as, need }) {
    return with_(id, hive => {
      const who = member(hive, as)
      const n = find(hive, need)
      if (hive.paused || hive.stopped) throw new Error('the hive is on hold: call hive_next')
      if (hive.tasks.some(t => t.owner === who && t.status === 'claimed')) throw new Error('finish the need you hold first')
      if (!mayTake(hive, who, n)) throw new Error(`${n.id} is not open to you (${n.status}${n.owner ? `, ${n.owner}` : ''}): call hive_next`)
      const me = hive.agents[who]
      // Evaporation: what an agent raised, and others keep leaving aside, goes away.
      for (const other of me.offered?.map(i => find(hive, i)) ?? []) {
        if (other === n || other.status !== 'open' || other.by === 'queen' || other.confirmed?.length || ['verify', 'repair', 'clean'].includes(other.kind)) continue
        if (++other.passed >= OFFERS) {
          other.status = 'evaporated'
          trace(hive, { type: 'evaporated', by: 'hive', need: other.id, text: `${other.id} evaporated: ${other.title}` })
        }
      }
      me.offered = undefined
      me.caste = CASTE_OF[n.kind]
      Object.assign(n, { status: 'claimed', owner: who, lease: Date.now() + LEASE_MS })
      say(id, 'info', who, `${french(hive) ? 'Je prends' : 'I take'} ${n.id} (${me.caste}) : ${cut(n.title, 120)}`)
      return `${brief(hive, n)}${sense(hive, who)}`
    })
  }

  const french = hive => /[éèêàçù]|\b(le|la|les|une|des|avec|dans)\b/i.test(hive.goal)

  // With full access the program runs the need's test itself: a failing delivery costs no verifier.
  function runTest(command) {
    if (!process.env.HARNESS_FULL || !command) return null
    const r = spawnSync(command, { shell: true, cwd: project, timeout: 120000, encoding: 'utf8' })
    return { ok: r.status === 0, out: cut(oneLine(`${r.stdout ?? ''} ${r.stderr ?? ''}`).slice(-400), 400) }
  }

  // A delivery of code was rejected: the defect raises a repair, with a stronger model after repeated failures.
  function reject(hive, target, who, proof) {
    target.failures.push(`${who}: ${proof}`)
    target.status = 'review'
    const repair = add(hive, { kind: 'repair', of: target.id, title: `Fix ${target.id}: ${cut(proof, 120)}`, files: target.files, criteria: target.criteria, level: target.failures.length >= ESCALATE ? 'medium' : target.level, by: 'hive' })
    trace(hive, { type: 'rejected', by: who, need: target.id, text: `${target.id} rejected: ${proof}` })
    say(hive.id, 'objection', who, `❌ ${target.id} ${french(hive) ? 'est à revoir' : 'needs another pass'} (${repair.id})\n- ${cut(proof, 300)}`, target.author)
  }

  function done({ hive: id, as, need, summary, how_to_check, needs }) {
    const before = with_(id, hive => ({ ...find(hive, need) }))
    const text = cut(need_(summary, 'summary'), 600)
    const test = CODE.includes(before.kind) ? runTest(before.kind === 'repair' ? with_(id, hive => find(hive, before.of).test) : before.test) : null
    return with_(id, hive => {
      const who = member(hive, as)
      const n = find(hive, need)
      if (n.owner !== who || n.status !== 'claimed') throw new Error(`${n.id} is not yours (${n.status}${n.owner ? `, ${n.owner}` : ''})`)
      if (n.kind === 'verify') throw new Error('a check ends with hive_check')
      const raised = [].concat(needs ?? [])
      if (raised.length > FAN_OUT) throw new Error(`at most ${FAN_OUT} needs per delivery: keep the ones the goal cannot do without`)
      if (raised.length && n.depth >= DEPTH) throw new Error('depth limit reached: raise no need, tell the queen with hive_note if one is missing')
      if (hive.tasks.length + raised.length > MAX_NEEDS) throw new Error(`the hive is full (${MAX_NEEDS} needs)`)
      const fresh = raised.map(spec).filter(s => !hive.tasks.some(t => !CLOSED.includes(t.status) && t.title === s.title))
      const added = fresh.map(s => add(hive, { ...s, after: s.after.filter(a => hive.tasks.some(t => t.id === a)), depth: n.depth + 1, by: who }))
      Object.assign(n, { owner: undefined, author: who, summary: text, how: cut(oneLine(how_to_check), 300) })
      trace(hive, { type: 'delivered', by: who, need: n.id, text: `${n.id}: ${text}` })
      say(id, 'info', who, `📦 ${n.id}\n- ${cut(text, 300)}${added.length ? `\n- ${french(hive) ? 'nouveaux besoins' : 'new needs'} : ${added.map(a => a.id).join(', ')}` : ''}`)
      if (!CODE.includes(n.kind)) {
        n.status = 'done'
        if (n.kind !== 'clean') {
          trace(hive, { type: 'discovery', by: who, need: n.id, text })
          record(hive, n)
        }
        return `delivered. Call hive_next.${sense(hive, who)}`
      }
      // The code to check is that of the first delivery; a repair closes with it.
      const target = n.kind === 'repair' ? find(hive, n.of) : n
      if (n.kind === 'repair') {
        n.status = 'done'
        Object.assign(target, { summary: `${target.summary} | repaired: ${text}`, author: who })
      }
      target.status = 'review'
      record(hive, target)
      if (test && !test.ok) {
        reject(hive, target, 'hive', `\`${target.test}\` fails: ${test.out}`)
        return `delivered, but its test fails: ${test.out}\nA repair need was raised. Call hive_next.`
      }
      add(hive, { kind: 'verify', of: target.id, title: `Check ${target.id}: ${target.title}`, files: [], criteria: target.criteria, by: 'hive' })
      return `delivered: another agent will check it. Call hive_next.${sense(hive, who)}`
    })
  }

  function check({ hive: id, as, need, verdict, evidence, ran, probes }) {
    if (!['pass', 'fail', 'cannot_run'].includes(verdict)) throw new Error('verdict: pass, fail or cannot_run')
    const proof = cut(need_(evidence, 'evidence'), 500)
    return with_(id, hive => {
      const who = member(hive, as)
      const n = find(hive, need)
      if (n.kind !== 'verify' || n.status !== 'claimed' || n.owner !== who) throw new Error(`${n.id} is not a check you hold`)
      const target = find(hive, n.of)
      if (verdict === 'cannot_run') {
        if (!prose(target)) hive.agents[who].cannotRun = true
        Object.assign(n, { status: 'open', owner: undefined, unable: [...(n.unable ?? []), who] })
        return `noted: someone else will check it. Call hive_next.${sense(hive, who)}`
      }
      const command = oneLine(ran)
      if (verdict === 'pass' && !command && !prose(target)) throw new Error('a pass needs "ran": the command you executed. Reading the code is not enough; if you cannot run commands, use verdict "cannot_run".')
      const tried = new Set([].concat(probes ?? []).map(oneLine).filter(Boolean))
      if (verdict === 'pass' && !prose(target) && tried.size < PROBES) throw new Error(`a pass needs "probes": ${PROBES} different hostile inputs you ran, each with its result ("input -> output"). If one contradicts the goal, the verdict is "fail".`)
      Object.assign(n, { status: 'done', owner: undefined, author: who })
      if (verdict === 'fail') reject(hive, target, who, proof)
      else {
        Object.assign(target, { status: 'done', checked: who, proof: command ? `${cut(command, 200)} → ${proof}` : proof })
        trace(hive, { type: 'verified', by: who, task: target.id, need: target.id, text: `${target.id} checked: ${proof}` })
        say(id, 'info', who, `✅ ${target.id} ${french(hive) ? 'est validé' : 'passes'}\n- ${cut(proof, 300)}`, target.author)
        record(hive, target)
      }
      return `recorded. Call hive_next.${sense(hive, who)}`
    })
  }

  // Short and rare: a fact others need, a dead end, a question for the queen, or a "me too" on a need.
  function note({ hive: id, as, type, text, need }) {
    if (!['discovery', 'deadend', 'ask', 'confirm'].includes(type)) throw new Error('type: discovery, deadend, ask or confirm')
    return with_(id, hive => {
      const who = member(hive, as)
      if (type === 'confirm') {
        const n = find(hive, need)
        if (n.by === who) throw new Error('you cannot confirm a need you raised')
        if (n.status !== 'open') throw new Error(`${n.id} is not open (${n.status})`)
        if (!n.confirmed?.includes(who)) n.confirmed = [...(n.confirmed ?? []), who]
        return `noted${sense(hive, who)}`
      }
      const body = need_(text, 'text')
      if (body.length > 300) throw new Error('300 characters max: put details in a file and name it')
      trace(hive, { type, by: who, need: oneLine(need) || undefined, text: body })
      say(id, type === 'ask' ? 'question' : 'info', who, `${type === 'deadend' ? '⛔ ' : type === 'discovery' ? '🔎 ' : ''}${body}`, type === 'ask' ? 'orchestrator' : undefined)
      return `${type === 'ask' ? 'sent to the queen: carry on meanwhile' : 'left'}${sense(hive, who)}`
    })
  }

  // The queen sleeps until the hive needs her.
  async function watch({ hive: id }) {
    if (agent !== 'orchestrator') throw new Error('reserved to the queen (the orchestrator)')
    const end = Date.now() + WAIT_S * 1000
    for (;;) {
      const answer = with_(id, hive => {
        const words = read(threadOf(id)).split(/^(?=## \[\d+\] )/m).filter(p => /^## \[\d+\] [A-Z]+ — human[ →]/.test(p))
        if (words.length > (hive.heard ?? 0)) {
          const fresh = words.slice(hive.heard ?? 0).map(p => cut(p.slice(p.indexOf('\n')).trim(), 600)).join('\n')
          hive.heard = words.length
          return `COMMENT from the human:\n${fresh}\nAnswer in one or two lines. If it changes the work, use hive_decide. Then call hive_watch.`
        }
        const asked = hive.traces.find(t => t.type === 'ask' && !t.answered && !t.told)
        if (asked) {
          asked.told = true
          return `ASK from ${asked.by} (${asked.need ?? '-'}): ${asked.text}\nAnswer with hive_decide(trace=${asked.n}, text=...), then call hive_watch.`
        }
        const used = spentBy(hive)
        if (!over(hive) && used > hive.budget) {
          if (hive.paused) return null
          hive.paused = true
          return `BUDGET spent: ${Math.round(used / 1000)} k weighted tokens of ${Math.round(hive.budget / 1000)} k. The swarm takes nothing new. Decide: hive_decide with "extend" (tokens to add), or with stop=true and report what is left.\n${board(hive)}`
        }
        const stuck = hive.tasks.find(n => !CLOSED.includes(n.status) && n.failures.length >= STUCK && n.reported !== n.failures.length)
        if (stuck) {
          stuck.reported = stuck.failures.length
          return `STUCK: ${stuck.id} was rejected ${stuck.failures.length} times.\n${stuck.failures.join('\n')}\nGuide it (hive_decide), launch a stronger repairer, or drop it. Then call hive_watch.`
        }
        if (over(hive)) return `ALL DONE: nothing is open.\n${board(hive)}\nCheck the done criterion, then hive_decide with close=true.`
        const members = Object.entries(hive.agents)
        if (members.length && members.every(([, a]) => a.cannotRun)) {
          const mine = hive.tasks.filter(n => n.kind === 'verify' && n.status === 'open' && !n.toQueen)
          if (mine.length) {
            for (const n of mine) n.toQueen = true
            return `CHECK YOURSELF: no agent here can run commands. Run what proves these, once, then hive_decide for each: verified="<need>" with the evidence in "text", or retry="<need>" with what fails.\n${mine.map(n => { const t = find(hive, n.of); return `- ${t.id}: ${t.title} — ${t.files.join(', ')}` }).join('\n')}`
          }
        }
        const there = members.filter(([, a]) => alive(a)).map(([name]) => name)
        const open = hive.tasks.filter(n => n.status === 'open' && depsDone(hive, n))
        const untaken = open.filter(n => !hive.tasks.some(o => o.status === 'claimed' && overlap(o.files, n.files)) && !there.some(name => mayTake(hive, name, n)))
        if (untaken.length && Date.now() - hive.created > GRACE_MS && Date.now() - (hive.called ?? 0) > GRACE_MS) {
          hive.called = Date.now()
          for (const n of untaken) n.unmet = (n.unmet ?? 0) + 1
          if (there.length >= MAX_AGENTS) return null
          const first = untaken[0]
          return `LAUNCH one more agent with ${TIER_NAMES[tierFor(first)]}, caste ${CASTE_OF[first.kind]}: nobody at work can take ${untaken.map(n => n.id).join(', ')}. Then call hive_watch.`
        }
        return null
      })
      if (answer) return answer
      if (Date.now() >= end) return with_(id, hive => `QUIET: the swarm is working.\n${board(hive)}\nCall hive_watch again.`)
      await pause(1000)
    }
  }

  const board = hive => hive.tasks.map(n => `- ${n.id} [${n.status}${n.owner ? `, ${n.owner}` : ''}]: ${cut(n.title, 100)}`).join('\n')

  function decide({ hive: id, text, trace: ref, need, drop, retry, verified, extend, stop, close }) {
    if (agent !== 'orchestrator') throw new Error('reserved to the queen (the orchestrator)')
    const body = need_(text, 'text')
    return with_(id, hive => {
      let to
      if (ref) {
        const t = hive.traces.find(x => x.n === Number(ref))
        if (!t) throw new Error('"trace": the number given by hive_watch')
        t.answered = true
        to = t.by
      }
      const target = need ? find(hive, need) : undefined
      trace(hive, { type: 'decision', by: 'queen', to, need: target?.id, text: body })
      say(id, 'decision', 'orchestrator', body, to)
      // Dropping a need drops what only exists for it.
      if (drop) {
        const n = find(hive, drop)
        for (const o of hive.tasks) if (o === n || (o.of === n.id && !CLOSED.includes(o.status))) Object.assign(o, { status: 'dropped', owner: undefined })
      }
      if (verified) {
        const t = find(hive, verified)
        Object.assign(t, { status: 'done', checked: 'queen', proof: body })
        for (const o of hive.tasks) if (o.of === t.id && !CLOSED.includes(o.status)) Object.assign(o, { status: 'done', owner: undefined })
        trace(hive, { type: 'verified', by: 'queen', task: t.id, need: t.id, text: body })
        record(hive, t)
      }
      if (retry) {
        const t = find(hive, retry)
        for (const o of hive.tasks) if (o.of === t.id && !CLOSED.includes(o.status)) Object.assign(o, { status: 'dropped', owner: undefined })
        if (t.summary) reject(hive, t, 'queen', body)
        else Object.assign(t, { status: 'open', owner: undefined, level: 'medium' })
      }
      if (Number(extend) > 0) { hive.budget += Number(extend); hive.paused = false }
      if (stop) hive.stopped = true
      if (close) {
        const left = hive.tasks.filter(n => !CLOSED.includes(n.status))
        if (left.length && !hive.stopped) throw new Error(`still open: ${left.map(n => n.id).join(', ')} (drop them, or stop=true)`)
        hive.closed = true
        say(id, 'resolved', 'orchestrator', body)
      }
      return close ? 'closed. Report to the human: what was built, how it was checked, what remains.' : 'recorded. Call hive_watch.'
    })
  }

  // Shown in the extension while an agent sleeps: the same marker as a team member's.
  function asleep(id, name, yes) {
    const file = join(dir, '.state', `${id}.waiting.${encodeURIComponent(oneLine(name))}`)
    if (!yes) return rmSync(file, { force: true })
    mkdirSync(join(dir, '.state'), { recursive: true })
    writeFileSync(file, '')
  }

  const str = description => ({ type: 'string', description })
  const schema = (properties, required = []) => ({ type: 'object', properties, required })
  const list = items => ({ type: 'array', items })
  const mine = { hive: str('hive id'), as: str('your agent name') }
  const item = schema({
    title: str('one tiny, clear result'), caste: { type: 'string', enum: ['explorer', 'architect', 'builder'] }, level: { type: 'string', enum: ['simple', 'medium'], description: 'medium only if a light model would fail' },
    files: list(str('path it writes')), criteria: list(str('checkable')), after: list(str('an earlier need: id or, in hive_create, title')), test: str('command that proves it, e.g. "node --test a.test.js"'),
  }, ['title', 'caste'])
  return {
    hive_create: ['Queen: create the hive with its goal and first needs. The swarm raises the others. Call BEFORE launching agents.',
      schema({ title: str('short title'), goal: str('self-contained goal, with the names parts must share'), done_when: str('checkable'), needs: list(item), budget: { type: 'integer', description: `weighted tokens before you are asked again; only to give more than ${BUDGET}` } }, ['title', 'goal', 'done_when', 'needs']), create],
    hive_next: ['Agent: see the needs open to you. Waits (free) until there is one.',
      schema({ ...mine, caste: { type: 'string', enum: Object.keys(CASTES) }, model: str('your agent id') }, ['hive', 'as']), next],
    hive_take: ['Agent: take the need you choose.', schema({ ...mine, need: str('need id') }, ['hive', 'as', 'need']), take],
    hive_done: ['Agent: deliver the need you hold, and raise the needs it reveals.',
      schema({ ...mine, need: str('need id'), summary: str('what you did or found, short'), how_to_check: str('command to run or what to read'), needs: list(item) }, ['hive', 'as', 'need', 'summary']), done],
    hive_check: ['Agent: your verdict on the delivery you are checking.',
      schema({ ...mine, need: str('your verify need'), verdict: { type: 'string', enum: ['pass', 'fail', 'cannot_run'] }, evidence: str('what came out, or how it fails'), ran: str('the command you executed; required to pass code'), probes: list(str('hostile input -> what came out; 5 required to pass code')) }, ['hive', 'as', 'need', 'verdict', 'evidence']), check],
    hive_note: ['Agent: rarely, leave one short fact (discovery, deadend), ask the queen, or confirm a need worth doing.',
      schema({ ...mine, type: { type: 'string', enum: ['discovery', 'deadend', 'ask', 'confirm'] }, text: str('300 characters max'), need: str('need id') }, ['hive', 'as', 'type']), note],
    hive_watch: ['Queen: wait (free of tokens) until the hive needs you.', schema({ hive: str('hive id') }, ['hive']), watch],
    hive_decide: ['Queen: answer or arbitrate. Optionally drop, retry or mark verified a need, extend the budget, stop, or close.',
      schema({ hive: str('hive id'), text: str('the decision, short'), trace: { type: 'integer' }, need: str('need it concerns'), drop: str('need id'), retry: str('need id to redo'), verified: str('need id you checked yourself'), extend: { type: 'integer', description: 'tokens added to the budget' }, stop: { type: 'boolean' }, close: { type: 'boolean' } }, ['hive', 'text']), decide],
  }
}
