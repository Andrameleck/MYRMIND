// All content is inserted as text nodes: agent output is never parsed as HTML.
const vscode = acquireVsCodeApi()
const $ = id => document.getElementById(id)
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter(c => c !== null && c !== undefined))
  return node
}
const GRADES = { lead: 'Team lead', senior: 'Senior', junior: 'Junior' }
const TYPES = { reaction: 'reaction', question: 'question', answer: 'answer', proposal: 'proposal', objection: 'objection', task: 'task', decision: '✔ decision', info: 'info', praise: '👏 well done', blame: '🧐 correction', blocked: '⛔ blocked', resolved: '✔ resolved' }
let state = {}
let draft = null // settings being edited; null = mirror of the saved config
let current = null // opened forum thread
const seen = {} // last rendered data per view, to keep scroll and selection

const changed = (key, data) => {
  const text = JSON.stringify(data)
  if (seen[key] === text) return false
  seen[key] = text
  return true
}
const color = text => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 6
const avatar = name => el('div', { className: `avatar c${color(name)}`, textContent: name[0]?.toUpperCase() ?? '?' })

// "claude-sonnet-5-5" -> "Sonnet 5.5", "gpt-6.1-sol" -> "Sol 6.1"
function modelTag(agent) {
  const model = state.config?.agents.find(a => a.id === agent)?.model
  if (!model) return null
  const cap = s => s[0].toUpperCase() + s.slice(1)
  let m = /^claude-([a-z]+)-([\d-]+)$/.exec(model)
  if (m) return `${cap(m[1])} ${m[2].replace(/-/g, '.')}`
  m = /^gpt-([\d.]+)-([a-z]+)$/.exec(model)
  return m ? `${cap(m[2])} ${m[1]}` : model
}
const tag = agent => modelTag(agent) ? el('span', { className: 'model', textContent: modelTag(agent) }) : null
const effortTag = level => level ? el('span', { className: 'model effort', textContent: level, title: 'Reasoning level' }) : null
// Reasoning level of each member, as written in the team charter (the latest one wins).
const effortsIn = thread => new Map(thread.entries.flatMap(e => [...e.body.matchAll(/^- \*\*(.+?)\*\* \(.+?\) — .*? — reasoning: (\w+)/gm)].map(m => [m[1], m[2]])))

// Minimal Markdown: code blocks, headings, lists, tables, bold, inline code.
function inline(text) {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\.md\))/).filter(Boolean).flatMap(part =>
    /^\[[^\]]+\]\([^)\s]+\.md\)$/.test(part) ? [pageLink(part)]
    : part.startsWith('`') && part.length > 1 && part.endsWith('`') ? [el('code', {}, ...linked(part.slice(1, -1)))]
      : part.startsWith('**') && part.endsWith('**') && part.length > 4 ? [el('b', {}, ...inline(part.slice(2, -2)))]
        : linked(part))
}

// "[title](page.md)": a page of the wiki, or else a file of the project.
function pageLink(part) {
  const [, label, target] = /^\[([^\]]+)\]\((.+)\)$/.exec(part)
  return el('a', { className: 'file', textContent: label, href: '#', onclick: e => {
    e.preventDefault()
    e.stopPropagation()
    const name = target.replace(/^\.\//, '')
    if ((state.wiki ?? []).some(p => p.name === name)) openPage(name)
    else vscode.postMessage({ type: 'openFile', path: target, line: 0 })
  } })
}

// The wiki of the conversation: its pages, then the one being read. Marked: new or changed since last read.
let page = null // { name, path, mtime }
const read = new Map()
const openPage = name => vscode.postMessage({ type: 'wikiPage', name })
function renderWiki() {
  const pages = state.wiki ?? []
  $('wikiExport').hidden = !pages.length
  $('wikiList').replaceChildren(...(pages.length
    ? pages.map(p => el('button', { className: `file${p.name === page?.name ? ' on' : ''}`, textContent: `${read.get(p.name) === p.mtime ? '' : '• '}${p.title}`, title: p.name, onclick: () => openPage(p.name) }))
    : [el('p', { className: 'dim', textContent: 'No page yet: the agents write here what they learn in this conversation.' })]))
  const now = pages.find(p => p.name === (page?.name ?? 'index.md'))
  if (now && now.mtime !== page?.mtime) openPage(now.name)
  if (!now) { page = null; $('wikiText').replaceChildren(); $('wikiFile').hidden = true }
}
function showPage(data) {
  const found = (state.wiki ?? []).find(p => p.name === data.name)
  if (!found || data.text === null) return
  page = { name: data.name, path: data.path, mtime: found.mtime }
  read.set(data.name, found.mtime)
  $('wikiText').replaceChildren(el('div', { className: 'msg' }, ...markdown(data.text)))
  $('wikiFile').hidden = false
  renderWiki()
}
$('wikiExport').onclick = () => vscode.postMessage({ type: 'wikiExport' })
$('wikiFile').onclick = () => page && vscode.postMessage({ type: 'openFile', path: page.path, line: 0 })

// File paths become links that open the file ("src/page.py", "README.md:12", "/home/me/x.json").
const FILE = /((?:~?\/|\.{1,2}\/)?(?:[\p{L}\p{N}_.@-]+\/)*[\p{L}\p{N}_@-][\p{L}\p{N}_.@-]*\.(?:py|ipynb|js|mjs|cjs|jsx|ts|tsx|json|jsonl|md|txt|rst|tex|csv|tsv|html|css|scss|svg|xml|yml|yaml|toml|ini|cfg|sh|sql|c|h|cpp|hpp|rs|go|java|kt|rb|php|R|Rmd|lock|log)(?::\d+)?)(?![\p{L}\p{N}_/(])/u
function linked(text) {
  return text.split(new RegExp(FILE, 'gu')).map((part, i) => {
    if (!(i % 2)) return document.createTextNode(part)
    const [, path, line] = /^(.*?)(?::(\d+))?$/.exec(part)
    return el('a', { className: 'file', textContent: part, title: 'Open the file', href: '#', onclick: e => {
      e.preventDefault()
      e.stopPropagation()
      vscode.postMessage({ type: 'openFile', path, line: Number(line) || 0 })
    } })
  })
}
function markdown(text) {
  const out = []
  const lines = text.split('\n')
  const bullet = /^\s*([-*•]|\d+\.)\s+/
  const special = l => /^(```|#{1,6}\s|\|)/.test(l) || bullet.test(l)
  for (let i = 0; i < lines.length;) {
    const line = lines[i]
    if (line.startsWith('```')) {
      const code = []
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i])
      i++
      out.push(el('pre', {}, el('code', { textContent: code.join('\n') })))
    } else if (/^#{1,6}\s/.test(line)) {
      out.push(el('h4', {}, ...inline(line.replace(/^#+\s/, ''))))
      i++
    } else if (line.startsWith('|')) {
      const rows = []
      for (; i < lines.length && lines[i].startsWith('|'); i++) {
        if (!/^\|[\s:|-]+\|?$/.test(lines[i])) rows.push(lines[i].replace(/^\||\|$/g, '').split('|'))
      }
      out.push(el('div', { className: 'tablebox' }, el('table', {}, ...rows.map((r, n) => el('tr', {}, ...r.map(c => el(n ? 'td' : 'th', {}, ...inline(c.trim()))))))))
    } else if (bullet.test(line)) {
      const ordered = /^\s*\d/.test(line)
      const items = []
      for (; i < lines.length && bullet.test(lines[i]); i++) items.push(el('li', {}, ...inline(lines[i].replace(bullet, ''))))
      out.push(el(ordered ? 'ol' : 'ul', {}, ...items))
    } else if (!line.trim()) {
      i++
    } else {
      const parts = []
      for (; i < lines.length && lines[i].trim() && !special(lines[i]); i++) parts.push(...(parts.length ? [el('br')] : []), ...inline(lines[i]))
      out.push(el('p', {}, ...parts))
    }
  }
  return out
}

function parseThread(thread) {
  const [head, ...chunks] = thread.text.split(/^## (?=\[\d+\] )/m)
  const entries = chunks.map(chunk => {
    const [header, ...body] = chunk.split('\n')
    const m = /^\[(\d+)\] ([A-Z]+) — (.+) — (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})\s*$/.exec(header)
    const [author, to] = (m?.[3] ?? '?').split(' → ')
    return { type: m?.[2] ?? 'INFO', author, to, date: m?.[4] ?? '', time: m?.[5] ?? '', body: body.join('\n').trim() }
  })
  const members = [...(entries[0]?.body ?? '').matchAll(/^- \*\*(.+?)\*\* \((.+?)\) — /gm)].map(m => m[1])
  return { id: thread.id, title: head.replace(/^# /, '').trim(), entries, members, board: thread.board ?? '', waiting: thread.waiting ?? [], waitsFor: thread.waitsFor ?? {} }
}

// The chat is the view; each of the other views has a button that opens it, then closes it.
function showTab(tab) {
  document.querySelectorAll('nav button[data-tab], section').forEach(n => n.classList.toggle('on', n.id === tab || n.dataset.tab === tab))
  if (tab === 'log') vscode.postMessage({ type: 'usageLog' })
  if (tab === 'wiki') { renderWiki(); vscode.postMessage({ type: 'wikiList' }) }
  if (tab === 'stats' && !state.quotas && !state.loadingQuotas) vscode.postMessage({ type: 'quotas' })
}
document.querySelectorAll('nav button[data-tab]').forEach(button => {
  button.onclick = () => showTab(button.classList.contains('on') ? 'chat' : button.dataset.tab)
})

const grow = () => { $('input').style.height = 'auto'; $('input').style.height = `${$('input').scrollHeight}px` }
let files = [] // saved in the project by the extension, sent with the next message
const showFiles = () => {
  $('attached').hidden = !files.length
  $('attached').replaceChildren(...files.map(f => el('button', { className: 'file', title: `Remove ${f}`, textContent: `${f.split('/').pop()} ✕`, onclick: () => { files = files.filter(x => x !== f); showFiles() } })))
}
const attachBlobs = async list => {
  const read = blob => new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ name: blob.name, data: reader.result.split(',')[1] })
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  vscode.postMessage({ type: 'attachData', files: await Promise.all([...list].filter(b => b.size <= 20 * 1024 * 1024).map(read)) })
}
$('attach').onclick = () => vscode.postMessage({ type: 'attach' })
$('input').onpaste = e => {
  if (!e.clipboardData.files.length) return
  e.preventDefault()
  attachBlobs(e.clipboardData.files)
}
document.addEventListener('dragover', e => e.preventDefault())
document.addEventListener('drop', e => {
  e.preventDefault()
  if (e.dataTransfer.files.length) return attachBlobs(e.dataTransfer.files)
  const uris = e.dataTransfer.getData('text/uri-list').split(/\r?\n/).filter(u => u && !u.startsWith('#') && !/^https?:/.test(u))
  if (uris.length) vscode.postMessage({ type: 'attachUris', uris })
})
const submit = () => {
  const text = $('input').value.trim()
  if ((!text && !files.length) || !state.folder || opening || step() === 'preparing') return
  // While the orchestrator works, the text is a comment injected into the running turn.
  vscode.postMessage({ type: state.busy ? 'steer' : 'send', text, files })
  files = []
  showFiles()
  $('input').value = ''
  grow()
}
$('send').onclick = submit
$('input').oninput = grow
$('input').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit() }
}
// [mode, name, what it means, drawing]: a honeycomb, agents talking, a hand-out to several, a lone agent.
const MODE_LIST = [
  ['hive', 'Hive', 'A swarm of small agents: each picks a need, and what it leaves triggers the next ones.', 'M8 1.5l2.8 1.6v3.2L8 7.9L5.2 6.3V3.1zM5.2 7.9L8 9.5v3.2l-2.8 1.6l-2.8-1.6V9.5zM10.8 7.9l2.8 1.6v3.2l-2.8 1.6L8 12.7V9.5z'],
  ['squad', 'Team', 'Agents discuss with each other on the forum.', 'M1.8 2.8h8.4v6H6.4L3.6 11V8.8H1.8zM12 6h2.2v6h-1.6v2.2L9.8 12H7.4v-1'],
  ['subagents', 'Delegation', 'Independent tasks go, in parallel, to agents that do not talk to each other.', 'M8 2v4M3 10V8.5L8 6l5 2.5V10M8 6v4M3 11.2v2M8 11.2v2M13 11.2v2'],
  ['agent', 'Solo', 'The orchestrator does everything itself.', 'M8 2.3a2.7 2.7 0 1 0 0 5.4a2.7 2.7 0 1 0 0-5.4M3 14c0-2.8 2.2-4.6 5-4.6s5 1.8 5 4.6'],
]
const modeIcon = d => {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  const path = document.createElementNS(ns, 'path')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('viewBox', '0 0 16 16')
  path.setAttribute('d', d)
  svg.append(path)
  return svg
}
function showModes(open) {
  $('modeMenu').hidden = !open
  $('modeBtn').setAttribute('aria-expanded', open)
}
// The hidden list holds the value; the button and its menu show it with its drawing.
function renderMode() {
  const [, name, , d] = MODE_LIST.find(m => m[0] === $('mode').value) ?? MODE_LIST[0]
  $('modeIcon').setAttribute('d', d)
  $('modeText').textContent = name
  $('modeBtn').disabled = $('mode').disabled
  if ($('mode').disabled) showModes(false)
  $('modeMenu').replaceChildren(...MODE_LIST.map(([id, label, help, path]) => el('button', { className: `choice${id === $('mode').value ? ' on' : ''}`, onclick: () => {
    showModes(false)
    $('mode').value = id
    renderMode()
    choose()
  } }, modeIcon(path), el('div', {}, el('b', { textContent: label }), el('span', { className: 'dim', textContent: help })))))
}
$('modeBtn').onclick = e => { e.stopPropagation(); showPermissions(false); showModes($('modeMenu').hidden) }
document.addEventListener('click', e => { if (!$('modeMenu').contains(e.target)) showModes(false) })
document.addEventListener('keydown', e => { if (e.key === 'Escape') showModes(false) })
const choose = () => vscode.postMessage({ type: 'orchestrator', agent: $('model').value, effort: $('effort').value, mode: $('mode').value })
$('model').onchange = choose
$('effort').onchange = choose
$('mode').onchange = choose
for (const [id, type] of [['stop', 'stop'], ['refresh', 'quotas'], ['addSkill', 'addSkill']]) {
  $(id).onclick = () => vscode.postMessage({ type })
}
$('reset').onclick = () => { showTab('chat'); vscode.postMessage({ type: 'reset' }) }
$('lean').onchange = () => vscode.postMessage({ type: 'lean', on: $('lean').checked })
$('addProvider').onclick = () => { draft.providers.push({ id: '', type: '' }); renderSettings() }
$('save').onclick = () => vscode.postMessage({ type: 'save', config: draft })
const reply = () => {
  const text = $('reply').value.trim()
  if (text && current) vscode.postMessage({ type: 'forumPost', id: current, text })
}
$('replySend').onclick = reply
$('reply').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); reply() }
}
$('back').onclick = () => { current = null; renderForum() }
$('openFile').onclick = () => vscode.postMessage({ type: 'openThread', id: current })

// The orchestrator's questions: a ```ask block holding JSON (lib/config.js asks for it). A block that does not parse
// stays as it was written.
const ASK = /```ask\s*\n([\s\S]*?)\n```/
function questionsIn(text) {
  const block = ASK.exec(text)
  if (!block) return null
  try {
    const list = JSON.parse(block[1])
    const valid = Array.isArray(list) && list.length && list.every(q => typeof q.question === 'string' && Array.isArray(q.options) && q.options.every(o => typeof o === 'string'))
    return valid ? list.slice(0, 5) : null
  } catch { return null }
}
// In the conversation, the block reads as a plain list.
function readable(text) {
  const list = questionsIn(text)
  return list ? text.replace(ASK, () => list.map((q, i) => `**${i + 1}. ${q.question}**\n${q.options.join(' · ')}`).join('\n\n')) : text
}

let dismissed = '' // the questions the human closed or answered
function renderAsk() {
  const messages = state.session?.messages ?? []
  // Only the questions of the last answer: not once the human has written again.
  const since = messages.slice(messages.findLastIndex(m => m.who === 'user') + 1)
  const text = since.findLast(m => m.who === 'orchestrator' && questionsIn(m.text))?.text
  const list = text && !state.busy ? questionsIn(text) : null
  const key = list ? `${messages.length} ${text}` : ''
  const show = !!list && key !== dismissed
  $('ask').hidden = !show
  if (!changed('ask', show ? key : '') || !show) return
  const close = () => { dismissed = key; $('ask').hidden = true }
  const items = list.map((q, i) => {
    const type = q.multiple ? 'checkbox' : 'radio'
    // The first option is the recommended one.
    const boxes = q.options.map((option, j) => el('input', { type, name: `ask${i}`, value: option, checked: j === 0 }))
    const other = el('input', { type, name: `ask${i}`, value: '' })
    const own = el('input', { type: 'text', className: 'own', placeholder: 'Other: write your own answer' })
    own.oninput = () => { other.checked = !!own.value.trim() || (!q.multiple && other.checked) }
    const answer = () => [...boxes.filter(b => b.checked).map(b => b.value), ...(other.checked && own.value.trim() ? [own.value.trim()] : [])].join(', ')
    return { q, answer, node: el('fieldset', {}, el('legend', { textContent: `${i + 1}. ${q.question}` }),
      ...boxes.map(box => el('label', { className: 'option' }, box, el('span', { textContent: box.value }))),
      el('label', { className: 'option' }, other, own)) }
  })
  $('ask').replaceChildren(...items.map(i => i.node), el('div', { className: 'row' },
    el('button', { textContent: 'Send answers', onclick: () => {
      const answers = items.map((i, n) => `${n + 1}. ${i.q.question} → ${i.answer() || 'no preference'}`).join('\n')
      close()
      vscode.postMessage({ type: 'send', text: answers })
    } }),
    el('button', { className: 'alt', textContent: 'Dismiss', title: 'Answer in the message box instead', onclick: close })))
}

// One message of the conversation: the human, the orchestrator, or an agent talking on the forum.
// Like a terminal: what was run, then what came out. Clipped; a click shows all of it.
const unfolded = new Set()
function toolStep(m) {
  const row = (label, text) => el('div', { className: 'io' }, el('span', { textContent: label }), el('pre', {}, ...linked(text)))
  const box = el('div', { className: `step ${m.error ? 'error' : m.done ? 'done' : 'running'}${unfolded.has(m.id) ? ' all' : ''}` },
    el('div', { className: 'head' }, el('i'), el('b', { textContent: m.name }), el('span', { textContent: m.title ?? '' }), el('em', { textContent: m.author })),
    el('div', { className: 'box' }, row('IN', m.input), m.output ? row('OUT', m.output) : null))
  box.onclick = () => {
    if (String(getSelection())) return // selecting text is not a click
    unfolded.delete(m.id) || unfolded.add(m.id)
    box.classList.toggle('all')
  }
  return box
}

// What someone runs goes inside their own latest message: they say what they do, their console follows. Only the
// last actions show; the earlier ones are behind a line to click.
const SHOWN = 1
function conversation(messages) {
  const nodes = []
  let latest = new Map() // name -> { node, steps }
  for (const m of messages) {
    if (m.who === 'tool') {
      let mine = latest.get(m.author)
      if (!mine) {
        mine = { node: el('div', { className: `bubble INFO ${m.author === 'orchestrator' ? 'lead' : ''}` }, el('div', { className: `author t${color(m.author)}`, textContent: m.author })), steps: [] }
        nodes.push(mine.node)
        latest.set(m.author, mine)
      }
      mine.steps.push(m)
      continue
    }
    const node = chatMessage(m)
    nodes.push(node)
    if (m.who === 'user') latest.forEach((v, name) => { consoleOf(v); latest.delete(name) })
    else if (m.type !== 'REACTION') {
      const name = m.who === 'orchestrator' ? 'orchestrator' : m.author?.replace(/ \(.*\)$/, '')
      if (latest.has(name)) consoleOf(latest.get(name))
      latest.set(name, { node, steps: [] })
    }
  }
  latest.forEach(consoleOf)
  return nodes
}

function consoleOf({ node, steps }) {
  if (!steps.length) return
  const key = `more:${steps[0].id}`
  const earlier = steps.length - SHOWN
  const box = el('div', { className: 'console' })
  const fill = () => box.replaceChildren(
    ...(earlier > 0 ? [el('div', { className: 'earlier', textContent: unfolded.has(key) ? 'Hide earlier actions' : `${earlier} earlier action${earlier > 1 ? 's' : ''}…`, onclick: () => { unfolded.delete(key) || unfolded.add(key); fill() } })] : []),
    ...(unfolded.has(key) ? steps : steps.slice(-SHOWN)).map(toolStep))
  fill()
  node.append(box)
}

let resuming = null // the mission asked for, set at the click, before the host answers: a second click does nothing
// A conversation that has just been shown does not take a click on its resume button for a moment: a click aimed at what was under the pointer a moment before (the list of the history, a card that moves)
// can not start a mission. The button looks disabled during that moment; there is no confirmation box.
const ARM_MS = 600
let shownAt = 0
const armWait = () => Math.max(0, shownAt + ARM_MS - Date.now())
// From the click that opens another conversation until it is on screen, the one still shown takes no resume click: the history is closed at once, and a second click would land on it.
let opening = false
function openFromHistory(index) {
  opening = true
  vscode.postMessage({ type: 'historyResume', index })
  viewed = null; closeHistory()
  renderChat()
}
// The four things that can be under way, each with its own words: opening a conversation, preparing a resumption, a resumed engine with no agent yet, and execution (the usual line).
const step = () => opening ? 'opening' : resuming ? 'preparing' : state.phase?.step ?? null
const STEPS = { opening: 'Opening the conversation…', preparing: 'Preparing the resume of the mission — nothing runs yet…', starting: 'Mission resumed — waiting for its first agent to start (in HIVE this can take 30 s or more)…' }
const RESUMING = { preparing: '**Resuming** — the same mission is being prepared; nothing has started yet.', starting: '**Resuming** — the engine has started; no agent is at work yet.', running: '**Resumed** — an agent has started.' }
function chatMessage(m) {
  const asked = m.suspendedMission && (resuming === m.suspendedMission ? 'preparing' : state.phase?.mission === m.suspendedMission ? state.phase.step : null)
  // While it is being resumed the mission is not presented as suspended; the button stays where it was, disabled, so that nothing moves under the pointer.
  if (asked) return el('div', { className: 'msg orchestrator' }, ...markdown(RESUMING[asked]), el('div', { className: 'row' }, el('button', { textContent: asked === 'running' ? 'Resumed' : 'Resuming…', disabled: true })))
  if (m.who === 'orchestrator' && m.action?.type === 'resumeMission' && !state.busy) {
    // the label changes at the click itself, before anything is asked of the host: the person sees at once that the request was taken
    const button = el('button', { textContent: resuming ? 'Resuming…' : 'Resume this mission', disabled: resuming || opening || armWait() > 0, onclick: () => { if (resuming || opening || armWait() > 0) return; resuming = m.action.mission; button.disabled = true; button.textContent = 'Resuming…'; vscode.postMessage({ type: 'resumeMission', conversation: m.action.conversation, mission: m.action.mission }); renderChat() } })
    if (!resuming && !opening && armWait() > 0) setTimeout(() => { if (!resuming && !opening) button.disabled = false }, armWait())
    return el('div', { className: 'msg orchestrator' }, ...markdown(readable(m.text)), el('div', { className: 'row' }, button))
  }
  if (m.who !== 'agent') return el('div', { className: `msg ${m.who}` }, ...(m.who === 'orchestrator' ? markdown(readable(m.text)) : [m.text, ...(m.files ?? []).map(name => el('span', { className: 'file', textContent: `📎 ${name}` }))]))
  // A reaction looks like any message. It gets an emoji when the agent put none.
  if (m.type === 'REACTION' && !/^\p{Extended_Pictographic}/u.test(m.text)) m = { ...m, text: `💬 ${m.text}` }
  const name = m.author.replace(/ \(.*\)$/, '')
  const account = /\((.*)\)$/.exec(m.author)?.[1]
  const body = el('div', { className: 'msg' }, ...markdown(m.text.split('### Team protocol')[0].replace('### Team:', '### 👥').replace('### Members', '### Team')))
  return el('div', { className: `bubble ${m.type} ${name === 'orchestrator' ? 'lead' : ''}` },
    el('div', { className: `author t${color(name)}` }, name, account ? tag(account) : null, m.to ? ` → ${m.to}` : null),
    // The plan of a team is long: folded.
    m.text.startsWith('### Team:') ? el('details', {}, el('summary', { textContent: 'Plan of the team' }), body) : body,
    el('div', { className: 'meta' }, el('span', { textContent: TYPES[m.type.toLowerCase()] ?? m.type }), el('span', { textContent: m.time })))
}

function renderChat() {
  renderAsk()
  const messages = state.session?.messages ?? []
  const empty = state.config && !state.config.agents.length
  if (changed('chat', [messages, state.folder, empty, resuming, state.phase?.step, opening])) {
    const box = $('messages')
    // Agents talk often: do not pull down a reader who scrolled up.
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80 || messages.at(-1)?.who === 'user'
    box.replaceChildren(...(messages.length
      ? conversation(messages)
      : [el('p', { className: 'empty dim', textContent: empty ? 'Welcome. Add a provider in ⚙ Settings (subscription, API key or local server), then “Save”.' : state.folder ? 'The colony is ready: what do you want to build?' : 'Open a project folder to start.' })]))
    if (atEnd) box.scrollTop = box.scrollHeight
  }
  const request = state.session?.requests.at(-1)
  const running = request?.agents.filter(a => a.status === 'running') ?? []
  const under = step()
  $('working').hidden = !state.busy && !under
  const atWork = running.length ? `${running.map(a => a.name ?? a.id).join(', ')} at work` : ''
  const doing = request?.activity === 'Waiting for the team' && atWork ? '' : request?.activity
  $('workingText').textContent = STEPS[under] ?? (doing ? `${doing}…` : atWork || 'The orchestrator is thinking')
  $('send').title = under === 'preparing' || opening ? STEPS[under] : state.busy ? 'Comment while it works (Enter)' : 'Send (Enter)'
  $('stop').hidden = !state.busy || under === 'preparing'                  // nothing to stop yet
  $('send').disabled = !state.folder || under === 'preparing' || opening    // what is typed stays in the field
  $('reset').disabled = state.busy
}

function renderPicker() {
  const config = state.config
  if (!config) return
  const down = new Set((state.quotas?.list ?? []).filter(q => q.signedOut).map(q => q.id))
  const silent = id => state.health?.[id]?.ok === false
  const absent = a => state.clients?.[a.type]?.found === false
  if (changed('picker', [config.agents, [...down], config.agents.map(a => silent(a.id)), state.clients])) {
    $('model').replaceChildren(el('option', { value: '', textContent: 'Automatic (routing)' }), ...config.agents.filter(a => !a.disabled).map(a => el('option', { value: a.id, disabled: a.type === 'claude' || down.has(a.provider) || absent(a),
      textContent: `${a.id}${a.type === 'claude' ? ' (Claude subscription not available)' : absent(a) ? ' (client not installed)' : silent(a.id) ? ' (not responding)' : down.has(a.provider) ? ' (not signed in)' : a.cost === 'low' ? ' (light: not advised as orchestrator)' : ''}` })))
  }
  $('model').value = config.orchestrator.agent ?? ''
  // The reasoning levels depend on the model; some offer none to choose from.
  const chosen = config.agents.find(a => a.id === config.orchestrator.agent) ?? { id: '', type: 'claude' }
  const effort = config.orchestrator.effort
  const levels = state.efforts?.[chosen?.id]?.levels ?? (chosen?.type === 'openai' ? [] : ['low', 'medium', 'high'])
  if (changed('effort', [levels, effort])) {
    $('effort').replaceChildren(...(levels.length ? levels.map(l => el('option', { value: l, textContent: l })) : [el('option', { value: effort, textContent: 'default' })]))
  }
  $('effort').value = effort
  $('effort').title = levels.length ? 'Reasoning effort' : 'Reasoning effort: not adjustable for this model'
  $('model').disabled = state.busy
  $('effort').disabled = state.busy || !levels.length
  $('mode').value = config.orchestrator.mode ?? 'hive'
  $('mode').disabled = state.busy
  renderMode()
  renderPermissions()
}

// The levels come from the extension (vscode/permission-levels.json): the same texts for the menu and the consent dialog.
const permissionLevels = () => state.levels?.levels ?? []
function showPermissions(open) {
  $('permMenu').hidden = !open
  $('perm').setAttribute('aria-expanded', open)
  fitPermissions()
}
// The menu opens above the field: in a narrow view it is taller than the room there, so it takes that room and scrolls.
function fitPermissions() {
  const menu = $('permMenu')
  if (!menu.hidden) menu.style.maxHeight = `${Math.max(120, menu.parentElement.getBoundingClientRect().top - 14)}px`
}
window.addEventListener('resize', fitPermissions)
function renderPermissions() {
  const level = state.permissions ?? 'project'
  $('permText').textContent = permissionLevels().find(p => p.id === level)?.name ?? level
  $('perm').classList.toggle('danger', level === 'full')
  $('perm').disabled = state.busy
  if (state.busy) showPermissions(false)
  if (!changed('permissions', `${level}|${permissionLevels().length}`)) return
  $('permMenu').replaceChildren(el('div', { className: 'dim', textContent: 'What may the orchestrator and the agents do?' }),
    // What holds for the two wider levels is said once, above them, where it is seen before choosing.
    ...(state.levels ? [el('div', { className: 'dim note', textContent: `For Hybrid and Native access. ${state.levels.platform} ${state.levels.limit}` })] : []),
    ...permissionLevels().map(({ id, name, description }) => el('button', { className: `choice${id === 'full' ? ' danger' : ''}`, role: 'menuitemradio', ariaChecked: String(id === level), onclick: () => {
      showPermissions(false)
      if (id !== level) vscode.postMessage({ type: 'permissions', level: id })
    } }, el('b', { textContent: `${name}${id === level ? '  ✓' : ''}` }), el('span', { className: 'dim', textContent: description }))))
}
$('perm').onclick = e => { e.stopPropagation(); showModes(false); showPermissions($('permMenu').hidden) }
document.addEventListener('click', e => { if (!$('permMenu').contains(e.target)) showPermissions(false) })
document.addEventListener('keydown', e => { if (e.key === 'Escape') showPermissions(false) })

const BADGES = { planned: '', waiting: '', running: 'running', done: 'done', requested: '', interrupted: 'failed', refused: 'failed', error: 'failed' }
const short = n => n < 1000 ? `${n}` : n < 1e6 ? `${(n / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} k` : `${(n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 })} M`
// <usage-math> (tested on its own: scripts/ci/test-stats-usage.mjs)
// `in` is the FRESH input (what the cache did not supply), `cached` what the cache supplied, `written` what was written to the cache, `out` the output: the four are disjoint, as the engine reports them.
const total = list => list.reduce((t, u) => ({ in: t.in + u.in, cached: t.cached + (u.cached ?? 0), written: t.written + (u.written ?? 0), out: t.out + u.out, calls: t.calls + (u.calls ?? 0) }), { in: 0, cached: 0, written: 0, out: 0, calls: 0 })
// The engine's own weights (core/resources.mjs): fresh input 1, cache read 0.1, cache written 1, output 5.
const cost = u => Math.round(u.in + (u.cached ?? 0) * 0.1 + (u.written ?? 0) + u.out * 5)
const sum = u => u.in + (u.cached ?? 0) + (u.written ?? 0) + u.out
// The part of what was read that the cache supplied: never above 100 %.
const cacheShare = u => { const read = u.in + (u.cached ?? 0) + (u.written ?? 0); return read > 0 ? Math.round(100 * (u.cached ?? 0) / read) : null }
const spent = u => `${short(sum(u))} tokens (${short(u.in)} fresh${u.cached ? `, ${short(u.cached)} cached` : ''}${u.written ? `, ${short(u.written)} written to the cache` : ''} · ${short(u.out)} output)`
const mixOf = u => [['cache reads', Math.round((u.cached ?? 0) * 0.1)], ['fresh input', u.in], ['cache written', u.written ?? 0], ['output', u.out * 5]].map(([name, n], i) => [name, n, i]).filter(([, n]) => n > 0)
// </usage-math>
// What an agent is doing, told from the last command or file access it reported.
const DOING = [[/hive_check/, 'checking'], [/hive_done/, 'delivering'], [/(hive|forum)_(wait|listen|next)/, 'waiting for work'], [/(hive|forum)_/, 'talking'],
  [/^(read|grep|glob|list|ls)/i, 'reading'], [/^(write|edit|apply|file)/i, 'editing'], [/(bash|shell|exec|command)/i, 'running a command'], [/(search|fetch|web)/i, 'searching']]
function doing(name) {
  const last = (state.session?.messages ?? []).findLast(m => m.who === 'tool' && m.author === name)
  return last ? DOING.find(([pattern]) => pattern.test(last.name))?.[1] ?? 'working' : null
}
// Warnings sent to an agent that spent much on its task (forum/usage.mjs).
const warningsOf = name => (state.session?.messages ?? []).filter(m => m.who === 'agent' && m.to === name && /^⚠️ .* tokens (\(weighted\) on|pondérés sur) /.test(m.text)).length
const label = (text, kind = '') => el('span', { className: `label ${kind}`, textContent: text })

// An agent may run as several processes: their diagnoses are put together.
function diagnose(usage) {
  const list = usage.map(u => u.diag).filter(Boolean)
  if (!list.length) return null
  const calls = {}, files = {}
  for (const d of list) {
    for (const [kind, n] of Object.entries(d.calls)) calls[kind] = (calls[kind] ?? 0) + n
    for (const [file, chars] of Object.entries(d.files)) files[file] = (files[file] ?? 0) + chars
  }
  return { first: list[0].first, peak: Math.max(...list.map(d => d.peak)), calls, files, outputs: list.flatMap(d => d.outputs).sort((a, b) => b.chars - a.chars).slice(0, 3) }
}
// About four characters per token: an estimate.
const tokensOf = chars => Math.round(chars / 4)
// Rules of thumb that point at a likely cause, to be checked: the thresholds are chosen, not measured.
function hints(d) {
  const all = Object.values(d.calls).reduce((a, b) => a + b, 0)
  const coordination = (d.calls.talking ?? 0) + (d.calls.waiting ?? 0)
  const heavy = d.outputs.reduce((n, o) => n + tokensOf(o.chars), 0)
  return [
    d.first > 40000 ? `High fixed cost: ${short(d.first)} at the first call. Give the agent less to start with.` : null,
    d.peak > 60000 && d.peak > 3 * d.first ? `Context grew from ${short(d.first)} to ${short(d.peak)}. Smaller tasks, a fresh agent for each.` : null,
    heavy > 20000 ? `Large outputs: the ${d.outputs.length} longest hold about ${short(heavy)} tokens. Read excerpts, filter.` : null,
    all > 5 && coordination / all > 0.4 ? `${coordination} of ${all} tool calls are talking or waiting. Fewer agents or exchanges.` : null,
  ].filter(Boolean)
}
// What each agent row tells about the causes.
function why(usage) {
  const d = diagnose(usage)
  if (!d) return null
  const found = hints(d)
  const key = `why:${Object.keys(d.files).join()}:${d.first}`
  return el('details', { className: 'why', open: unfolded.has(key), ontoggle: e => { e.target.open ? unfolded.add(key) : unfolded.delete(key) } },
    el('summary', { textContent: found[0] ?? 'Diagnosis: nothing stands out' }),
    ...found.slice(1).map(text => el('div', { textContent: text })),
    d.first ? el('div', { className: 'dim', textContent: `context: first call ${short(d.first)}, largest ${short(d.peak)}` }) : null,
    el('div', { className: 'dim', textContent: `tool calls: ${Object.entries(d.calls).map(([kind, n]) => `${kind} ${n}`).join(', ')}` }),
    ...d.outputs.map(o => el('div', { className: 'dim', title: o.what, textContent: `≈ ${short(tokensOf(o.chars))} · ${o.name} ${o.what}` })))
}
// Files that several agents read: the same exploration paid twice or more.
function shared(agents) {
  const files = new Map()
  for (const a of agents) for (const [file, chars] of Object.entries(diagnose(Object.values(a.usage ?? {}))?.files ?? {})) {
    const f = files.get(file) ?? { readers: new Set(), chars: 0 }
    f.readers.add(a.name ?? a.id)
    f.chars += chars
    files.set(file, f)
  }
  const rows = [...files].filter(([, f]) => f.readers.size > 1).sort((a, b) => b[1].chars - a[1].chars).slice(0, 8)
  return rows.length ? panel('Files read by several agents', bars(rows.map(([file, f]) => [file, tokensOf(f.chars), `${f.readers.size} agents`]))) : null
}

function memberRow(a, name, usage, teamSpent) {
  const asleep = a.status === 'running' && (state.threads ?? []).some(t => t.waiting?.includes(name))
  const status = asleep ? 'waiting' : a.status
  const role = a.grade ? [a.role, GRADES[a.grade] ?? a.grade].filter(Boolean).join(' · ') : a.duty || a.task || ''
  const now = status === 'running' ? doing(name) : null
  const warned = warningsOf(name)
  const counted = total(usage)
  const used = usage.length ? cost(counted) : 0
  const seconds = a.started && a.ended ? (a.ended - a.started) / 1000 : null
  const measures = [counted.calls ? `${counted.calls} calls` : null, counted.calls ? `${short(Math.round(counted.in / counted.calls))} context` : null, seconds ? duration(seconds) : null].filter(Boolean).join(' · ')
  return el('div', { className: 'member', title: a.duty || a.task }, avatar(name),
    el('div', { className: 'who' },
      el('div', { className: 'line' }, el('b', { textContent: name }), tag(a.id), effortTag(a.effort)),
      el('div', { className: 'dim role', textContent: role }),
      now || warned ? el('div', { className: 'labels' }, now ? label(now) : null, warned ? label(`over budget${warned > 1 ? ` ×${warned}` : ''}`, 'warn') : null) : null,
      measures ? el('div', { className: 'numbers', textContent: measures, title: 'Model calls, mean input per call, duration' }) : null,
      el('progress', { className: 'share', max: Math.max(teamSpent, 1), value: used }),
      why(usage)),
    el('div', { className: 'stat' }, el('span', { className: `badge ${BADGES[status] ?? 'failed'}`, textContent: status }),
      el('div', { className: 'num', textContent: usage.length ? short(used) : '—', title: usage.length ? `Weighted cost. Raw: ${spent(counted)}` : 'tokens not measured' })))
}

// Everything spent on the team's missions, including members who left it.
function teamSpent(t) {
  return cost(total([...Object.values(t.usage).flat(), total(t.orchestrator)]))
}

// The first line of a request, without its Markdown marks.
const heading = text => text.trim().split('\n')[0].replace(/^#+\s*/, '').split(' ## ')[0]

// One card per team: relaunches on the same thread update it.
function renderTeam() {
  const teams = new Map()
  const requests0 = state.session?.requests?.[0]?.title
  for (const r of state.session?.requests ?? []) {
    // The team exists as soon as forum_team answers: members not launched yet show as "planned".
    const planned = (r.team ?? []).filter(m => m.name && !r.agents.some(a => (a.name ?? a.id) === m.name))
      .map(m => ({ id: m.agent, name: m.name, effort: m.effort, grade: m.grade, role: m.role, duty: m.duty, task: m.duty, status: 'planned' }))
    const members = [...r.agents, ...planned]
    if (!members.length) continue
    // One card per team; sub-agent and solo runs of the conversation share a single "Delegation" card.
    const key = r.squadThread ?? (r.mode === 'hive' ? 'hive' : 'delegation')
    const team = teams.get(key) ?? { missions: [], usage: {}, orchestrator: [] }
    teams.delete(key) // most recently active last
    teams.set(key, team)
    team.name = r.squad ?? (r.mode === 'hive' ? 'Hive' : team.name)
    if (!r.squadThread) team.unled = true
    if (!/^\d+\. .*→/.test(r.title)) team.missions.push(r.title)
    else if (!team.missions.length) team.missions.push(requests0 ?? r.title)
    team.members = r.squadThread ? members : [...(team.members ?? []), ...members] // a team: its current composition; delegation: every run
    for (const a of r.agents) (team.usage[a.name ?? a.id] ??= []).push(...Object.values(a.usage ?? {}))
    if (r.tokens) team.orchestrator.push(r.tokens)
  }
  $('teams').replaceChildren(...(teams.size ? [...teams.values()].reverse().map(t => {
    const all = teamSpent(t)
    return el('article', { className: 'team' },
      el('header', {},
        el('div', { className: 'title' }, el('h3', { textContent: t.name ?? 'Delegation' }),
          el('div', { className: 'dim mission', textContent: t.missions.length > 1 ? `${t.missions.length} missions · latest: ${heading(t.missions.at(-1))}` : heading(t.missions[0]) })),
        all && teams.size > 1 ? el('div', { className: 'chip', title: spent(total([...Object.values(t.usage).flat(), lead])) }, el('b', { textContent: short(all) }), el('span', { textContent: 'tokens' })) : null),
      // One row per named agent: copies of a model are separate agents.
      ...[...Map.groupBy(t.members, a => a.name ?? a.id).entries()].map(([name, runs]) => {
        const a = runs.find(c => c.status === 'running') ?? runs.at(-1)
        return memberRow(a, runs.length > 1 && !a.name ? `${name} ×${runs.length}` : name, t.usage[name] ?? [], all)
      }))
  }) : [el('p', { className: 'dim empty', textContent: 'No agent launched yet.' })]))
}

function renderStats() {
  const requests = state.session?.requests ?? []
  const agents = requests.flatMap(r => r.agents)
  const lead = total(requests.map(r => r.tokens).filter(Boolean))
  const workers = total(agents.flatMap(a => Object.values(a.usage ?? {})))
  const warned = (state.session?.messages ?? []).filter(m => m.who === 'agent' && /^⚠️ .* tokens (\(weighted\) on|pondérés sur) /.test(m.text)).length
  const tile = (value, name, title = '') => el('div', { className: 'figure', title }, el('b', { textContent: value }), el('span', { textContent: name }))
  const used = total([lead, workers])
  const tasks = Object.values(state.hives ?? {}).flatMap(h => h.tasks)
  $('summary').replaceChildren(...(sum(used) ? [
    tile(short(cost(used)), 'weighted cost', 'The engine’s weights: fresh input 1, cache read 0.1, written to the cache 1, output 5. The same number the budget counts.'),
    tile(short(sum(used)), 'raw tokens', 'Fresh input, cache reads, cache writes and output together.'),
    tile(cacheShare(used) === null ? '—' : `${cacheShare(used)} %`, 'from cache', 'The share of what was read that the cache supplied.'),
    ...(tasks.length ? [tile(`${tasks.filter(t => t.status === 'done').length}/${tasks.length}`, 'tasks verified'), tile(short(Math.round(cost(used) / Math.max(tasks.filter(t => t.status === 'done').length, 1))), 'cost per task')] : []),
    ...(warned ? [tile(`${warned}`, 'over budget')] : [])] : []))
  $('mix').replaceChildren(...[sum(used) ? panel('Where the cost goes', stack(mixOf(used))) : null].filter(Boolean))
  $('activity').replaceChildren(...[...activity(requests), shared(agents)].filter(Boolean))
  const project = state.projectUsage ?? { modes: [], models: [] }
  $('projectStats').replaceChildren(...[
    project.modes.length ? panel('Project, by mode', bars(project.modes.map(m => [MODES[m.mode] ?? m.mode, m.tokens, `${m.messages} msg · ${short(Math.round(m.tokens / m.messages))} each`]))) : null,
    project.models.length ? panel('Project, by model', bars(project.models.map(m => [m.model, m.tokens, `${m.runs} runs${m.warnings ? ` · ${m.warnings} over budget` : ''}`]))) : null].filter(Boolean))
}
// What each organisation did: the point of this view is to see how the agents worked, not only what they cost.
const count = (n, name) => el('div', { className: 'figure' }, el('b', { textContent: `${n}` }), el('span', { textContent: name }))
const counts = list => el('div', { className: 'counts' }, ...list.map(([name, n]) => count(n, name)))
function activity(requests) {
  const hives = Object.values(state.hives ?? {}).map(({ tasks, traces }) => panel('Hive activity',
    counts([['delivered', traces.delivered ?? 0], ['checks passed', traces.verified ?? 0], ['rejected', traces.rejected ?? 0],
      ['evaporated needs', traces.evaporated ?? 0], ['discoveries', traces.discovery ?? 0], ['dead ends', traces.deadend ?? 0],
      ['questions to the queen', traces.ask ?? 0], ['her decisions', traces.decision ?? 0]]),
    el('table', { className: 'tasks' }, el('tr', {}, ...['Need', 'Level', 'Author', 'Checked by', 'Rejected', 'State'].map(c => el('th', { textContent: c }))),
      ...tasks.map(t => el('tr', { title: t.title }, ...[t.id, t.level ?? 'medium', t.author ?? '—', t.checker ?? '—', `${t.rejected}`, t.status].map(c => el('td', { textContent: c })))))))
  // One panel for the Team missions of the conversation, counting the messages the engine recorded for them (whatever their thread is called).
  const squads = new Set(requests.filter(r => r.mode === 'squad').map(r => r.mission))
  const teams = squads.size ? (() => {
    const messages = (state.session?.messages ?? []).filter(m => m.who === 'agent' && squads.has(m.mission))
    const of = (...types) => messages.filter(m => types.includes(m.type)).length
    return [panel('Team activity', counts([['messages', messages.length], ['requests', of('TASK')], ['information', of('INFO')], ['proposals', of('PROPOSAL')], ['objections', of('OBJECTION')], ['questions', of('QUESTION')],
      ['decisions', of('DECISION')], ['blocked', of('BLOCKED')]]))]
  })() : []
  const delegated = requests.filter(r => r.mode === 'subagents').flatMap(r => r.agents)
  const solo = requests.filter(r => r.mode === 'agent')
  return [...hives, ...teams,
    ...(delegated.length ? [panel('Delegation activity', counts([['sub-agents', delegated.length], ['completed', delegated.filter(a => a.status === 'done').length], ['failed or refused', delegated.filter(a => !['done', 'running', 'requested'].includes(a.status)).length]]))] : []),
    ...(solo.length ? [panel('Solo activity', counts([['messages', solo.length], ['model calls', total(solo.map(r => r.tokens).filter(Boolean)).calls]]))] : [])]
}
const duration = s => s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`
const panel = (title, ...content) => el('article', { className: 'team chart' }, el('header', {}, el('div', { className: 'title' }, el('h3', { textContent: title }))), ...content)
// Widths are set from the script: the page forbids style attributes.
const sized = (node, property, share) => { node.style[property] = `${Math.max(share * 100, 1)}%`; return node }
function stack(parts) {
  const all = parts.reduce((n, [, v]) => n + v, 0) || 1
  return el('div', {}, el('div', { className: 'stack' }, ...parts.map(([, v, k], i) => sized(el('i', { className: `s${k ?? i}` }), 'width', v / all))),
    el('div', { className: 'legend' }, ...parts.map(([name, v, k], i) => el('span', {}, el('i', { className: `s${k ?? i}` }), `${name} ${short(v)} (${Math.round(100 * v / all)} %)`))))
}
const bars = rows => {
  const top = Math.max(...rows.map(r => r[1]), 1)
  return el('div', { className: 'bars' }, ...rows.sort((a, b) => b[1] - a[1]).map(([name, value, note]) => el('div', { className: 'meter' },
    el('div', { className: 'line' }, el('b', { textContent: name }), el('span', { className: 'dim', textContent: note }), el('span', { className: 'grow' }), el('span', { textContent: short(value) })),
    el('div', { className: 'track' }, sized(el('i'), 'width', value / top)))))
}
const MODES = { hive: 'Hive', squad: 'Team', subagents: 'Delegation', agent: 'Solo' }

// The detailed log: asked for when its view is opened, and again when a message is over.
$('logFile').onclick = () => vscode.postMessage({ type: 'openUsageLog' })
$('logCopy').onclick = () => vscode.postMessage({ type: 'copyUsageLog' })
let logged = []
$('logAgent').onchange = () => renderLog(logged)
function renderLog(lines) {
  logged = lines
  const chosen = $('logAgent').value
  const agents = [...new Set(lines.map(l => l.agent))]
  $('logAgent').replaceChildren(el('option', { value: '', textContent: 'All agents' }), ...agents.map(a => el('option', { value: a, textContent: a })))
  $('logAgent').value = agents.includes(chosen) ? chosen : ''
  const shown = lines.filter(l => !$('logAgent').value || l.agent === $('logAgent').value)
  $('usageLog').replaceChildren(shown.length ? el('table', { className: 'tasks actions' },
    el('tr', {}, ...['Time', 'Agent', 'Action', 'Cost', 'Context', 'Result'].map(c => el('th', { textContent: c }))),
    ...shown.map(l => el('tr', { title: `fresh ${short(l.in ?? 0)} · cached ${l.cached === null ? 'not separated' : short(l.cached ?? 0)} · written ${short(l.out ?? 0)}` },
      ...[new Date(l.at).toLocaleTimeString('en-GB'), l.agent, l.action, short(l.cost ?? 0), short((l.in ?? 0) + (l.cached ?? 0)), l.result ? `≈ ${short(l.result)}` : '—']
        .map((c, i) => el('td', { textContent: c, className: i === 2 ? 'action' : '' })))))
    : el('p', { className: 'dim', textContent: 'No action logged yet: a line is added at each model call.' }))
}

// History: the running conversation first, then archived ones (consult, resume, delete).
let viewed = null
const when = at => new Date(at).toLocaleString('en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
function missionsOf(st) {
  return st.requests.map(r => el('div', { className: 'mission-row' },
    el('div', { className: 'line' }, el('b', { textContent: r.title }), r.squad ? el('span', { className: 'model', textContent: r.squad }) : null),
    el('div', { className: 'dim role', textContent: r.agents.length ? r.agents.map(a => `${a.name ?? a.id} (${a.status})`).join(' · ') : 'no agent' })))
}
function renderHistory() {
  const st = state.session
  const cards = []
  if (st?.messages.length) {
    const tok = st.requests.reduce((t, r) => t + (r.tokens ? r.tokens.in + r.tokens.out : 0) + r.agents.reduce((n, a) => n + Object.values(a.usage ?? {}).reduce((m, u) => m + u.in + u.out, 0), 0), 0)
    cards.push(el('article', { className: 'hist now' },
      el('div', { className: 'ht' }, el('b', { textContent: st.messages.find(m => m.who === 'user')?.text.slice(0, 100) ?? 'Conversation' }), el('span', { className: 'badge running', textContent: 'running' })),
      el('div', { className: 'dim hm', textContent: `${st.requests.length} mission${st.requests.length > 1 ? 's' : ''} · ${short(tok)} tokens` }),
      el('div', { className: 'row' }, el('button', { className: 'alt', textContent: 'Open', onclick: () => closeHistory() }))))
  }
  ;(state.history ?? []).forEach((h, i) => { if (!h.removing) cards.push(el('article', { className: 'hist' },
    el('div', { className: 'ht' }, el('b', { textContent: h.title }), el('span', { className: 'dim when', textContent: when(h.at) })),
    el('div', { className: 'dim hm', textContent: `${h.missions} mission${h.missions > 1 ? 's' : ''}${h.squads.length ? ` · ${h.squads.join(', ')}` : ''} · ${short(h.tokens)} tokens` }),
    el('div', { className: 'row' },
      el('button', { className: 'alt', textContent: 'View', onclick: () => vscode.postMessage({ type: 'historyView', index: i }) }),
      el('button', { className: 'alt', textContent: 'Open', disabled: state.busy, onclick: () => openFromHistory(i) }),
      el('button', { className: 'ghost', textContent: '✕', title: 'Delete', onclick: () => vscode.postMessage({ type: 'historyDelete', index: i }) })))) })
  $('historyList').replaceChildren(...(cards.length ? cards : [el('p', { className: 'dim empty', textContent: 'Nothing archived yet. A conversation is archived when you start a new one (＋).' })]))
  $('chatTitle').textContent = st?.messages.find(m => m.who === 'user')?.text.slice(0, 60) ?? 'New conversation'
  $('histBtn').classList.toggle('on', !$('historyPanel').hidden)
  $('historyList').hidden = !!viewed
  $('historyDetail').hidden = !viewed
}
function showHistory(index, st) {
  viewed = index
  $('historyBody').replaceChildren(
    el('h3', { textContent: 'Missions' }), ...missionsOf(st),
    el('h3', { textContent: 'Messages' }),
    ...conversation(st.messages))
  renderHistory()
}
const closeHistory = () => { viewed = null; $('historyPanel').hidden = true; renderHistory() }
$('histBtn').onclick = () => { if (!$('chat').classList.contains('on')) { showTab('chat'); $('historyPanel').hidden = true }; if ($('historyPanel').hidden) { viewed = null; $('historyPanel').hidden = false; renderHistory() } else closeHistory() }
$('historyBack').onclick = () => { viewed = null; renderHistory() }
$('historyResume').onclick = () => { if (viewed !== null) openFromHistory(viewed) }

const SVG = 'http://www.w3.org/2000/svg'
// SVG attributes rather than inline styles, which the content security policy blocks.
function tube(w) {
  const used = Math.min(Math.max(w.used, 0), 100)
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 100 8')
  svg.setAttribute('preserveAspectRatio', 'none')
  for (const [cls, width] of [['track', 100], [`fill${used >= 90 ? ' hot' : used >= 70 ? ' warn' : ''}`, used]]) {
    const rect = document.createElementNS(SVG, 'rect')
    for (const [k, v] of Object.entries({ class: cls, x: 0, y: 0, width, height: 8, rx: 1 })) rect.setAttribute(k, v)
    svg.append(rect)
  }
  return el('div', { className: 'tube', title: `${w.label}: ${w.used}%${w.resets ? ` — reset ${w.resets}` : ''}` },
    el('span', { className: 'lab', textContent: w.label }), svg, el('span', { className: 'pct', textContent: `${w.used}%` }))
}

// A server answers if at least one of its models does.
function localState(provider) {
  const mine = (state.config?.agents ?? []).filter(a => a.provider === provider)
  // Only free chat-completions servers are probed; a paid or other-protocol API is assumed available.
  if (!mine.some(a => (a.api ?? 'openai-completions') === 'openai-completions' && a.cost === 'free')) return 'API'
  const tested = mine.map(a => state.health?.[a.id]).filter(Boolean)
  return !tested.length ? 'untested' : tested.some(h => h.ok) ? '● up' : '○ down'
}

function renderQuota() {
  $('refresh').disabled = state.loadingQuotas
  if (!changed('quota', [state.quotas, state.loadingQuotas, state.health])) return
  $('quotas').replaceChildren(...(state.loadingQuotas && !state.quotas ? [el('p', { className: 'dim', textContent: 'Checking the accounts…' })] : (state.quotas?.list ?? []).map(q =>
    el('div', { className: 'gauge', title: q.error ?? (q.local ?? q.plan ?? '') },
      el('div', { className: 'name', textContent: q.id }),
      el('div', { className: 'tubes' }, ...(q.windows ?? []).map(tube),
        q.windows?.length ? null : el('div', { className: 'dim state', textContent: q.api ? localState(q.id) : q.windows ? 'no usage reported' : q.closed ? 'subscription not available' : q.signedOut ? '⚠ not signed in' : '⚠ unavailable' }))))))
}

let wikiOn = false, wikiFor = null
$('wikiBtn').onclick = () => { wikiOn = !wikiOn; renderForum() }
function renderForum() {
  const threads = (state.threads ?? []).map(parseThread)
  const thread = threads.find(t => t.id === current)
  $('threads').hidden = !!thread
  $('conversation').hidden = !thread
  if (!thread) {
    current = null
    seen.bubbles = ''
    $('threads').replaceChildren(...(threads.length ? threads.map(t => {
      const last = t.entries.at(-1)
      return el('button', { className: 'thread', onclick: () => { current = t.id; renderForum() } }, avatar(t.title),
        el('div', { className: 'who' }, el('b', { textContent: t.title }),
          el('div', { className: 'dim', textContent: last ? `${last.author.replace(/ \(.*\)$/, '')}: ${last.body.replace(/[#*`\n]+/g, ' ')}` : '' })),
        el('span', { className: 'dim', textContent: last?.time ?? '' }))
    }) : [el('p', { className: 'empty dim', textContent: 'No discussion in this project.' })]))
    return
  }
  if (wikiFor !== thread.id) { wikiFor = thread.id; wikiOn = false }
  $('wikiBtn').hidden = !thread.board
  $('wikiBtn').classList.toggle('on', wikiOn && !!thread.board)
  renderPresence(thread)
  if ($('bubbles').dataset.thread !== thread.id) $('reply').value = ''
  $('threadTitle').textContent = thread.title
  $('threadMembers').textContent = thread.members.length ? thread.members.join(', ') : `${thread.entries.length} messages`
  if (!changed('bubbles', [thread, wikiOn])) return
  const box = $('bubbles')
  if (wikiOn && thread.board) { box.dataset.thread = thread.id; box.replaceChildren(el('div', { className: 'msg wiki' }, ...markdown(thread.board))); return }
  const first = box.dataset.thread !== thread.id
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60
  box.dataset.thread = thread.id
  let day = ''
  const efforts = effortsIn(thread)
  box.replaceChildren(...thread.entries.flatMap(e => {
    if (e.type === 'REACTION') return [el('div', { className: 'react' }, el('span', { className: 'e', textContent: [...e.body][0] }), el('span', { textContent: [...e.body].slice(1).join('').trim() }), el('span', { className: 'dim', textContent: e.time }))]
    const right = e.author === 'orchestrator' || e.author === 'human'
    const name = e.author.replace(/ \(.*\)$/, '')
    const account = /\((.*)\)$/.exec(e.author)?.[1]
    const bubble = el('div', { className: `bubble ${right ? 'right' : ''} ${e.type} ${name === 'orchestrator' ? 'lead' : ''}` },
      el('div', { className: `author t${color(name)}` }, name, tag(account ?? name), effortTag(efforts.get(name)), e.to ? ` → ${e.to}` : null),
      el('div', { className: 'msg' }, ...markdown(e.body.split('### Team protocol')[0].replace('### Team:', '### 👥').replace('### Members', '### Team'))),
      el('div', { className: 'meta' }, el('span', { textContent: TYPES[e.type.toLowerCase()] ?? e.type }), el('span', { textContent: e.time })))
    const separator = e.date !== day ? el('div', { className: 'day', textContent: e.date }) : null
    day = e.date
    return separator ? [separator, bubble] : [bubble]
  }))
  if (first || atEnd) box.scrollTop = box.scrollHeight
}

// Under a team's thread, while it runs: who is working and who is waiting, for whom.
function renderPresence(thread) {
  const running = !state.busy ? [] : (state.session?.requests ?? []).filter(r => r.squadThread === thread.id)
    .flatMap(r => r.agents).filter(a => a.status === 'running' && a.name)
  const names = [...new Set(running.map(a => a.name))]
  const working = names.filter(n => !thread.waiting.includes(n))
  const asleep = names.filter(n => thread.waiting.includes(n))
  const atWork = working.length ? `${working.join(', ')} at work`
    : state.busy && !asleep.length && state.session?.requests.at(-1)?.squadThread === thread.id ? 'The orchestrator is thinking' : ''
  const lines = [atWork, ...asleep.map(n => `${n} waiting${thread.waitsFor[n]?.length ? ` for ${thread.waitsFor[n].join(' and ')}` : ''}`)].filter(Boolean)
  const box = $('presence')
  box.hidden = !lines.length
  // The same cog as in the chat. Added once: rebuilding it at each refresh would restart its animation.
  if (!box.firstElementChild) box.append($('working').querySelector('.cog').cloneNode(true), el('div'))
  box.firstElementChild.classList.toggle('still', !atWork)
  box.lastElementChild.replaceChildren(...lines.map((text, i) => el('div', { className: i || !atWork ? 'dim' : '', textContent: text })))
}

// Roughly 4 characters per token.
const policySize = () => { $('policySize').textContent = `≈ ${Math.round($('policy').value.length / 4).toLocaleString('en-US')} tokens per call.` }
const setPolicy = text => { $('policy').value = text; policySize() }
$('policy').oninput = policySize
$('policySave').onclick = () => vscode.postMessage({ type: 'savePolicy', text: $('policy').value })
$('policyDefault').onclick = () => vscode.postMessage({ type: 'defaultPolicy' })

function field(object, key, label, options) {
  const input = options ? el('select', {}, ...options.map(([value, text]) => el('option', { value, textContent: text }))) : el('input')
  input.value = object[key] ?? ''
  input.oninput = () => { object[key] = input.value }
  return el('label', {}, label, input)
}

const openCards = new WeakSet()
const catalogs = new Map() // address -> { models } | { error } | { loading }

function fetchModels(p) {
  const address = (p.baseURL ?? '').trim()
  if (p.type !== 'openai' || !address || catalogs.has(address)) return
  catalogs.set(address, { loading: true })
  vscode.postMessage({ type: 'models', address, apiKeyEnv: p.apiKeyEnv, api: p.api })
}

function receiveModels({ address, baseURL, models, error }) {
  catalogs.set(address, error ? { error } : { models })
  if (baseURL && baseURL !== address) catalogs.set(baseURL, { models })
  let added = 0
  if (!error) for (const p of draft?.providers ?? []) if (p.type === 'openai' && [address, baseURL].includes((p.baseURL ?? '').trim())) added += adopt(p, models)
  renderSettings()
  if (added) vscode.postMessage({ type: 'save', config: draft }) // new models are usable (and selectable) at once
}

// Every model a provider serves becomes usable by the orchestrator; the level is guessed from the name.
const LOW = /mini|small|flash|lite|haiku|nano|instant|\b(1|3|7|8|9)b\b/i, HIGH = /opus|large|\bpro\b|reason|think|ultra|max|\bo[134]\b|r1|(70|120|235|405)b/i
const levelOf = (p, name) => !p.apiKeyEnv ? 'free' : HIGH.test(name) ? 'high' : LOW.test(name) ? 'low' : 'medium'
function adopt(p, names) {
  let count = 0
  const have = new Set(draft.models.filter(m => m.provider === p.id).map(m => m.model))
  // If the human already left some of this server's models out, new ones are not ticked behind their back.
  const restricted = draft.models.some(m => m.provider === p.id && m.worker === false)
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  for (const name of names.filter(n => !have.has(n)).slice(0, 25)) {
    const base = slug(`${p.id}-${name}`).slice(0, 26) || 'model'
    let id = base, n = 2
    while (draft.models.some(m => m.id === id)) id = `${base}-${n++}`
    draft.models.push({ id, provider: p.id, model: name, cost: levelOf(p, name), strengths: '', weaknesses: '', tasks: '', ...(restricted ? { worker: false } : {}) })
    count++
  }
  return count
}

// The ticked models are the only ones the orchestrator can build agents from (model.worker).
function providerModels(p) {
  const catalog = p.type === 'openai' ? catalogs.get((p.baseURL ?? '').trim()) : null
  const status = catalog?.loading ? ' — loading…' : catalog?.error ? ` — list unavailable (${catalog.error})` : ''
  const mine = draft.models.filter(m => m.provider === p.id)
  const title = el('span', { className: 'dim' })
  const count = () => { title.textContent = `${p.id} — ${mine.filter(m => m.worker !== false).length} of ${mine.length} for agents${status}` }
  const set = (m, on) => { if (on) delete m.worker; else m.worker = false; count() }
  // Saved at once: a selection waiting for “Save” would silently not apply.
  const keep = () => vscode.postMessage({ type: 'workers', workers: Object.fromEntries(mine.map(m => [m.id, m.worker !== false])) })
  const boxes = mine.map(m => {
    const box = el('input', { type: 'checkbox', className: 'check', checked: m.worker !== false })
    box.onchange = () => { set(m, box.checked); keep() }
    return { m, box }
  })
  const all = on => () => { for (const { m, box } of boxes) { box.checked = on; set(m, on) } keep() }
  count()
  return el('div', { className: 'group' },
    el('div', { className: 'head' }, title, el('span', { className: 'grow' }),
      mine.length > 1 ? el('button', { className: 'ghost', textContent: 'All', onclick: all(true) }) : null,
      mine.length > 1 ? el('button', { className: 'ghost', textContent: 'None', onclick: all(false) }) : null),
    el('div', { className: 'modelbox' }, ...(boxes.length ? boxes.map(({ m, box }) => el('label', { className: 'model' }, box, el('span', { textContent: m.model }), el('span', { className: 'dim', textContent: m.cost })))
      : [el('span', { className: 'dim', textContent: p.type === 'openai' ? '—' : 'Save to get its models' })])))
}

const check = (checked, onchange, text) => el('label', {}, el('input', { type: 'checkbox', className: 'check', checked, onchange: e => onchange(e.target.checked) }), ` ${text}`)

function card(object, title, list, ...content) {
  if (!object.id) openCards.add(object)
  const node = el('details', { className: 'card', open: openCards.has(object) }, el('summary', { textContent: title }), ...content.filter(Boolean),
    el('div', { className: 'row' }, el('button', { className: 'alt', textContent: 'Delete', onclick: () => { list.splice(list.indexOf(object), 1); renderSettings() } })))
  node.ontoggle = () => { node.open ? openCards.add(object) : openCards.delete(object) }
  return node
}

function providerCard(p) {
  const presets = state.presets ?? []
  const current = p.type !== 'openai' ? p.type ?? '' : (presets.find(t => t.baseURL && t.baseURL === p.baseURL)?.id ?? 'custom')
  const type = el('label', {}, 'Type', el('select', { onchange: e => {
    const v = e.target.value
    if (v === 'codex') { p.type = v; delete p.baseURL; delete p.apiKeyEnv; delete p.api; p.configDir ||= '~/.local/share/myrmind/codex-home'; p.id ||= v }
    else {
      const t = presets.find(x => x.id === v)
      p.type = 'openai'; delete p.configDir
      Object.assign(p, { api: t.api, baseURL: t.baseURL, apiKeyEnv: t.apiKeyEnv })
      if (!p.id) p.id = t.id
    }
    renderSettings()
  } }, el('option', { value: '', textContent: 'Choose…', disabled: true }), ...presets.map(t => el('option', { value: t.id, textContent: t.label })),
    p.type === 'claude' ? el('option', { value: 'claude', textContent: 'Claude Code (subscription, not available)', disabled: true }) : null, el('option', { value: 'codex', textContent: 'Codex (subscription)' })))
  type.querySelector('select').value = current
  let specific
  if (p.type === 'openai') {
    const protocol = field(p, 'api', 'Protocol', [['openai-completions', 'OpenAI compatible (chat completions)'], ['openai-responses', 'OpenAI Responses'], ['anthropic-messages', 'Anthropic Messages'], ['google-generative-ai', 'Google Gemini']])
    protocol.querySelector('select').onchange = e => { p.api = e.target.value; renderSettings() }
    const reasoning = field(p, 'reasoning', 'Reasoning level (low / medium / high)', [['', 'Automatic: detected on the server'], ['yes', 'Yes, this provider accepts it'], ['no', 'No']])
    const saved = !!p.apiKeyEnv && (state.savedKeys ?? []).includes(p.apiKeyEnv)
    const key = el('input', { type: 'password', autocomplete: 'off', value: p.key ?? '', placeholder: saved ? 'Saved. Paste a new one to replace it' : 'Paste your key (leave empty if none)' })
    key.oninput = () => { p.key = key.value }
    const billed = p.api === 'anthropic-messages' ? el('div', { className: 'dim', textContent: 'Claude through the API needs an Anthropic API key. The API is billed separately from a Claude subscription.' }) : null
    specific = [billed, protocol, reasoning, field(p, 'baseURL', 'API address (e.g. https://api.openai.com/v1 or http://localhost:11434)'), el('label', {}, 'API key', key),
      el('div', { className: 'dim', textContent: 'Kept on this computer, in a file only you can read, never in the configuration.' }),
      el('details', {}, el('summary', { className: 'dim', textContent: 'Advanced: variable name' }), field(p, 'apiKeyEnv', 'Environment variable holding the key, if you set it yourself'))]
  } else if (!p.type) specific = []
  // Nothing to fill in nor to sign in to: what was configured stays as it is.
  else if (p.type === 'claude') specific = [el('div', { className: 'failure', textContent: 'Claude through a subscription is not available in this version of MYRMIND. To use Claude, add a provider of type “Anthropic (API)” with an API key: the API is billed separately from a Claude subscription. This configuration and your files are kept.' })]
  else {
    const c = state.clients?.[p.type]
    specific = [c ? el('div', { className: c.found ? 'dim' : 'failure', textContent: c.found ? `This provider needs the ${c.name} client (installed).` : `This provider needs the ${c.name} client, which is not installed. In a terminal: ${c.install}` }) : null,
      c && !c.found ? el('div', {}, el('a', { href: c.url, textContent: `${c.name} installation page: ${c.url}` })) : null,
      field(p, 'configDir', 'Account folder (e.g. ~/.codex-work)'),
      el('div', { className: 'row' }, el('button', { className: 'alt', textContent: 'Sign in', onclick: () => vscode.postMessage({ type: 'login', id: p.id }) }))]
  }
  return card(p, p.id || 'New provider', draft.providers, field(p, 'id', 'Name (lowercase and dashes)'), type, ...specific)
}

const POLICIES = [['', 'Adaptive (the router weighs each step)'], ['first', 'First declared access'], ['multi', 'Spread over several accesses'], ['fixed', 'Only the model chosen in the chat']]
const MODALITIES = [['', 'Automatic (within the permission level)'], ['managed', 'Managed: MYRMIND carries out every step'], ['hybrid', 'Hybrid: a client uses its own tools in a read-only copy'], ['native', 'Native: a client uses its own tools in a writable copy']]
function renderExecution() {
  const o = state.config?.orchestrator ?? {}
  const pick = (list, value, key) => { const s = el('select', {}, ...list.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === (value ?? '') }))); s.onchange = () => vscode.postMessage({ type: 'execution', [key]: s.value }); return s }
  $('execution').replaceChildren(el('label', { className: 'dim', textContent: 'Choice of model' }), pick(POLICIES, o.routing, 'routing'),
    el('label', { className: 'dim', textContent: 'Kind of access' }), pick(MODALITIES, o.modality, 'modality'),
    ...(toolsMayRun(o.modality) && state.levels?.limit ? [el('p', { className: 'dim', id: 'toolsRisk', textContent: state.levels.limit })] : []))
}
/** True when a client may run its own tools with its login on this machine: Hybrid or Native chosen, or Automatic under a level that allows them. */
const toolsMayRun = modality => modality === 'hybrid' || modality === 'native' || (!modality && (state.permissions ?? 'project') !== 'project')

function renderMemory() {
  const box = $('memory')
  const st = state.storage
  const act = (action, args) => vscode.postMessage({ type: 'storage', action, args })
  const btn = (text, fn, alt) => el('button', { className: alt ? 'alt' : '', textContent: text, onclick: fn })
  const rows = []
  if ((state.folders ?? []).length > 1) {
    const pick = el('select', {}, ...state.folders.map(f => el('option', { value: f, textContent: f, selected: f === state.folder })))
    pick.onchange = () => vscode.postMessage({ type: 'selectFolder', folder: pick.value })
    rows.push(el('p', { textContent: 'Project:' }), pick)
  }
  if (!st) return void box.replaceChildren(...rows, el('p', { className: 'dim', textContent: 'Open a folder first.' }))
  const where = st.location ? `${st.location.mode === 'project' ? 'in the project' : 'outside the project'}: ${st.location.dir}` : 'not decided yet: you will be asked at the first message'
  rows.push(el('p', { textContent: `Data ${where}` }), el('p', { className: 'dim', textContent: 'Knowledge, history and resume are kept here. Nothing is created in the project without your answer.' }),
    el('div', { className: 'row' }, btn('Keep in the project (.myrmind/)', () => st.location?.mode === 'external' && st.health ? act('move', { to: 'project' }) : act('authorise', { choice: 'project' }), st.location?.mode === 'project'),
      btn('Keep outside the project', () => st.location?.mode === 'project' && st.health ? act('move', { to: 'external' }) : act('authorise', { choice: 'external' }), st.location?.mode === 'external')))
  if (st.identity?.duplicateOf) rows.push(el('p', { className: 'failure', textContent: 'This folder is a copy of a project that has its own memory: it gets a memory of its own, never the original’s.' }))
  if (st.legacy && st.location?.mode === 'external') rows.push(el('p', { className: 'dim', textContent: 'An earlier .myrmind/ is still in the project, untouched.' }), el('div', { className: 'row' }, btn('Copy it to the outside memory', () => act('adoptLegacy'), true)))
  if (st.candidates?.length) {
    const pick = el('select', {}, ...st.candidates.map(c => el('option', { value: c.id, textContent: `${c.name || c.id}${c.sameRemote ? ' · same remote' : c.sameFirstCommit ? ' · same first commit' : ''}` })))
    rows.push(el('p', { textContent: 'A memory no project claims any more:' }), pick, el('div', { className: 'row' }, btn('Link it to this project', () => act('relink', { from: pick.value, replace: false }), true)))
  }
  if (st.location) {
    const git = el('select', {}, ...[['private', 'share nothing'], ['share', 'share knowledge and configuration'], ['none', 'no rule (not recommended)']].map(([v, t]) => el('option', { value: v, textContent: t, selected: v === st.git })))
    git.onchange = () => act('git', { git: git.value })
    rows.push(el('p', { textContent: 'Git:' }), git)
    if (st.exposure?.exposed?.length) rows.push(el('p', { className: 'failure', textContent: `Warning: Git could commit private data: ${st.exposure.exposed.join(', ')}.` }))
    rows.push(el('div', { className: 'row' }, btn('Back up now', () => act('backup')), btn('Export knowledge (Markdown)', () => act('export')), btn('Import knowledge…', () => vscode.postMessage({ type: 'importFrom' }), true), btn('Ask again where to keep it', () => act('forget'), true)))
    if (st.backups?.length) {
      const list = el('select', {}, ...st.backups.map(b => el('option', { value: b.name, textContent: `${b.name} (${Math.round(b.bytes / 1024)} KB)` })))
      rows.push(el('p', { textContent: 'Restore a backup:' }), list, el('div', { className: 'row' }, btn('Restore', () => act('restore', { name: list.value }), true)))
    }
  }
  box.replaceChildren(...rows)
}

function renderSettings() {
  if (!draft) return
  const o = draft.orchestrator
  $('orchestrator').replaceChildren(o.agent ? `Model: ${o.agent} (${o.effort}), chosen in the chat.` : 'Model: chosen automatically for each step. Pick one in the chat to prefer it.')
  renderExecution()
  $('providers').replaceChildren(...draft.providers.map(providerCard))
  draft.models = draft.models.filter(m => draft.providers.some(p => p.id === m.provider))
  draft.providers.forEach(fetchModels)
  $('models').replaceChildren(...draft.providers.map(providerModels))
}

function renderSkills() {
  const skills = state.skills ?? []
  const n = state.skillCount
  if (!changed('skills', [skills, n])) return
  $('skillCount').textContent = n ? `${n.total} skills available to the agents: ${n.included} included, ${n.custom} of yours.` : ''
  $('skills').replaceChildren(...(skills.length ? skills.map(s => el('div', { className: 'head' },
    el('div', { className: 'grow' }, el('b', { textContent: s.name }), el('div', { className: 'dim', textContent: s.description })),
    el('button', { className: 'alt', textContent: 'Remove', onclick: () => vscode.postMessage({ type: 'removeSkill', name: s.name }) })))
    : [el('p', { className: 'dim', textContent: 'None yet.' })]))
}

// Without Node.js the engine cannot start: say so, and wait. Nothing else is installed by MYRMIND.
function renderSetup(text) {
  document.body.classList.add('needs-setup')
  $('setup').hidden = false
  $('setup').replaceChildren(el('h3', { textContent: 'MYRMIND needs Node.js' }), el('p', { className: 'failure', textContent: text }),
    el('div', { className: 'row' }, el('button', { textContent: 'Check again', onclick: () => vscode.postMessage({ type: 'ready' }) })))
}

window.addEventListener('message', ({ data }) => {
  if (data.type === 'models') return receiveModels(data)
  if (data.type === 'attached') { files = [...new Set([...files, ...data.files])]; return showFiles() }
  if (data.type === 'policy') return setPolicy(data.text)
  if (data.type === 'saved' && data.light) return   // an option changed: the state that follows is enough
  // the card is hidden, not taken out of the list: the indices the host holds stay valid until the state that follows replaces the list
  if (data.type === 'historyRemoved') { for (const c of state.history ?? []) if (c.id === data.id) c.removing = true; return renderHistory() }
  if (data.type === 'saved') {
    for (const p of draft?.providers ?? []) delete p.key
    catalogs.clear() // a server that refused without a key may answer now
    return renderSettings()
  }
  if (data.type === 'restore') { if (!$('input').value) { $('input').value = data.text; grow() } files = [...new Set([...files, ...(data.files ?? [])])]; return showFiles() }
  if (data.type === 'forumPosted') return ($('reply').value = '') // kept if the post failed
  if (data.type === 'copied') {
    $('logCopy').textContent = data.count ? `Copied (${data.count})` : 'Nothing to copy'
    return void setTimeout(() => { $('logCopy').textContent = 'Copy' }, 2000)
  }
  if (data.type === 'usageLog') return renderLog(data.lines)
  if (data.type === 'wikiPage') return showPage(data)
  if (data.type === 'historyView') return showHistory(data.index, data.state)
  if (data.type === 'resumeRefused') { resuming = null; return renderChat() }
  if (data.type === 'opened') { opening = false; return renderChat() }
  if (data.type !== 'state') return
  if (data.busy || data.phase) resuming = null   // an intermediate refresh does NOT re-enable the button: only a refusal, or a run that has started (the button is hidden while busy)
  document.body.classList.remove('needs-setup')
  $('setup').hidden = true
  if (data.problem) return renderSetup(data.problem)
  const finished = state.busy && !data.busy
  // Another conversation: its own log and wiki, not those shown so far.
  const other = state.session?.id !== data.session?.id
  state = data
  if (other) {
    opening = false
    shownAt = Date.now()
    page = null
    read.clear()
    $('wikiText').replaceChildren()
    renderLog([])
  }
  if ($('wiki').classList.contains('on')) renderWiki()
  if ((other || finished || data.busy) && $('log').classList.contains('on')) vscode.postMessage({ type: 'usageLog' })
  renderChat()
  renderPicker()
  renderTeam()
  renderStats()
  renderQuota()
  renderHistory()
  renderForum()
  renderSkills()
  renderMemory()
  if (data.config) renderExecution()
  if (data.policy && changed('policy', data.policy)) setPolicy(data.policy)
  // Rebuild the form only when the saved file changes, not on every refresh.
  // Ticking a model does not rebuild it: edits not saved yet stay in the form.
  if (data.config) $('lean').checked = data.config.orchestrator?.lean === true
  const { agents, models, ...rest } = data.config ?? {} // agents: derived from the models
  if (data.config && changed('config', [rest, models.map(({ worker, ...m }) => m), data.savedKeys])) {
    draft = JSON.parse(JSON.stringify(data.config))
    renderSettings()
  } else if (data.config && draft) {
    draft.orchestrator = data.config.orchestrator
  }
})
vscode.postMessage({ type: 'ready' })
