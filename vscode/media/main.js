// The view of MYRMIND. It shows what the extension sends ("state") and sends back what the person asks; it keeps no key and
// decides nothing. The page is the same in the sidebar and in the tab.
const vscode = acquireVsCodeApi()
const $ = id => document.getElementById(id)
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text ?? '', ...props })
const button = (text, onclick, alt) => el('button', text, { onclick, className: alt ? 'alt' : '' })
const send = m => vscode.postMessage(m)
const num = n => n === null || n === undefined ? '—' : Number(n).toLocaleString('en')
const chip = text => el('span', text, { className: 'chip' })

let state = { missions: [], conversations: [], current: [], config: null, running: false }
let tab = 'chat'
let attached = []
let live = []
let detailTab = 'tasks'
let detailMission = null
let draft = null // configuration being edited
let extra = { quotas: null, skills: null, profiles: null }
let editing = null

const PERMISSIONS = {
  project: ['Project only', 'The agents work in a copy of the project; MYRMIND applies the changes. Nothing else is reachable.'],
  auto: ['Approve for me', 'As “project only”, and the clients of your subscriptions may read the project with their own tools (hybrid).'],
  full: ['Full access', 'The clients act with their own tools in a private copy (native). The widest level: pick it only for projects you trust.'],
}
const NOTES = { agent: 'One agent decides and does; you validate, or a test does.', subagents: 'An orchestrator does small things itself and hands over parallel work.', squad: 'An orchestrator creates posts, assigns, reinforces and arbitrates.', hive: 'No orchestrator: peers perceive, choose and organise themselves.' }

// ---- tabs ----
function show(id) {
  tab = id
  for (const s of document.querySelectorAll('main > section')) s.classList.toggle('on', s.id === id)
  for (const b of document.querySelectorAll('nav [data-tab]')) b.classList.toggle('on', b.dataset.tab === id)
  $('histBtn')?.classList.toggle('on', id === 'history')
  if (id === 'settings') { draft ??= structuredClone(state.config?.config ?? {}); send({ type: 'skills' }); send({ type: 'profiles' }); renderSettings() }
  if (id === 'history') renderHistory()
  if (id === 'stats') renderDetail()
  if (id === 'wiki') renderMemory()
}
for (const b of document.querySelectorAll('nav [data-tab]')) b.onclick = () => show(b.dataset.tab)
$('reset').onclick = () => { send({ type: 'newConversation' }); live = []; attached = []; show('chat') }
$('histBtn').onclick = () => show(tab === 'history' ? 'chat' : 'history')

// ---- chat ----
const running = on => { $('send').title = on ? 'Send to the mission (Enter)' : 'Send (Enter)'; $('stop').hidden = !on; $('pause').hidden = !on; $('working').hidden = !on; $('mode').disabled = on; $('test').disabled = on }
function taskCard(m, t) {
  const card = el('div', null, { className: 'card' })
  card.append(el('strong', `${t.id} · ${t.state}${t.revision > 1 ? ` · attempt ${t.revision}` : ''}`), el('p', t.title))
  if (t.report) card.append(el('p', t.report))
  for (const a of t.artifacts.filter(a => a.includes('@'))) { const file = a.slice(0, a.lastIndexOf('@')); card.append(el('a', file, { onclick: () => send({ type: 'open', path: file }) }), el('span', ' ')) }
  const decide = (action, note) => send({ type: 'decide', mission: m.mission, decision: { action, task: t.id, note } })
  if (!m.status && !state.running) {
    const note = el('input', null, { placeholder: 'Note (reason, answer, or what you checked)', className: 'wide' })
    if (['review', 'parked'].includes(t.state)) card.append(note, button('Accept', () => decide('accept', note.value)), button('Refuse', () => decide('refuse', note.value), true))
    else if (t.state === 'waiting' && t.question) card.append(el('p', t.question), note, button('Answer', () => note.value && decide('answer', note.value)))
    else if (t.state === 'waiting' && t.notice) card.append(el('p', t.notice, { className: 'error' }), note, button('Reopen', () => note.value && decide('reopen', note.value)))
  }
  return card
}
function missionBlock(m) {
  const box = el('div', null, { className: 'msg' })
  box.append(el('div', m.objective.split('\n\nEarlier in this conversation:')[0].split('\n\nAttached by the user.')[0], { className: 'msg user' }))
  const reply = el('div', null, { className: 'reply' })
  reply.append(chip(m.mode === 'agent' ? 'Solo' : m.mode === 'subagents' ? 'Delegation' : m.mode === 'squad' ? 'Team' : 'Hive'), chip(m.status ?? 'open'))
  const b = m.budget
  if (b) reply.append(el('span', ` ${num(b.spent)} tokens · ${b.calls} call${b.calls === 1 ? '' : 's'}`, { className: 'dim' }))
  for (const t of m.tasks) reply.append(taskCard(m, t))
  if (!m.status && !state.running) reply.append(button('Resume', () => send({ type: 'resume', mission: m.mission })), button('Close mission', () => send({ type: 'decide', mission: m.mission, decision: { action: 'stop' } }), true))
  box.append(reply)
  return box
}
function renderChat() {
  const box = $('messages')
  box.replaceChildren()
  const c = state.conversation
  $('chatTitle').textContent = c ? c.title : ''
  if (c?.legacy) {
    box.append(el('p', 'Earlier conversation, read only (kept from the previous version).', { className: 'dim' }))
    for (const x of c.legacy.messages) box.append(el('div', x.text, { className: x.who === 'user' ? 'msg user' : 'msg' }))
    return
  }
  if (!state.current?.length && !live.length) return void box.append(el('div', null, { className: 'empty' }), el('p', state.folder ? 'Describe what should be done, choose how the agents organise, and send.' : 'Open a folder to start.', { className: 'dim empty' }))
  for (const m of state.current ?? []) box.append(missionBlock(m))
  if (state.running && live.length) { const log = el('pre', live.slice(-40).join('\n'), { className: 'live' }); box.append(log) }
  box.scrollTop = box.scrollHeight
}
function renderAttached() {
  const box = $('attached')
  box.hidden = !attached.length
  box.replaceChildren(...attached.map((a, i) => el('span', `${a.kind === 'image' ? '🖼 ' : ''}${a.name} `, { className: 'chip' })).map((c, i) => { c.append(el('a', '×', { onclick: () => { attached.splice(i, 1); renderAttached() } })); return c }))
}
function submit() {
  const text = $('input').value.trim()
  if (!text) return
  $('error')?.remove()
  if (state.running) { send({ type: 'steer', text }); $('input').value = ''; return }
  live = []
  send({ type: 'start', mode: $('mode').value, objective: text, test: $('test').value.trim(), conversation: state.conversation && !state.conversation.legacy ? state.conversation.id : undefined, attach: attached.map(a => a.name) })
  $('input').value = ''; attached = []; renderAttached()
}
$('send').onclick = submit
$('input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }
$('input').oninput = () => { $('input').style.height = 'auto'; $('input').style.height = `${Math.min(200, $('input').scrollHeight)}px` }
$('pause').onclick = () => send({ type: 'pause' })
$('stop').onclick = () => send({ type: 'stop' })
$('attach').onclick = () => send({ type: 'attach' })
$('mode').onchange = () => { $('mode').title = NOTES[$('mode').value] }

// Drag and drop and paste: files from outside arrive as data, files from the explorer as addresses.
const readFiles = files => Promise.all([...files].slice(0, 10).map(f => new Promise(done => { const r = new FileReader(); r.onload = () => done({ name: f.name || 'pasted', data: String(r.result).split(',')[1] ?? '' }); r.readAsDataURL(f) })))
const drop = async e => {
  e.preventDefault()
  const uris = (e.dataTransfer?.getData('text/uri-list') ?? '').split(/\r?\n/).filter(u => u && !u.startsWith('#'))
  if (e.dataTransfer?.files?.length) send({ type: 'attachData', files: await readFiles(e.dataTransfer.files) })
  else if (uris.length) send({ type: 'attachUris', uris })
}
for (const target of [document.body]) { target.ondragover = e => e.preventDefault(); target.ondrop = drop }
$('input').onpaste = async e => { if (e.clipboardData?.files?.length) { e.preventDefault(); send({ type: 'attachData', files: await readFiles(e.clipboardData.files) }) } }

// Permissions: the level the person grants; the engine never goes beyond it.
function permissionMenu() {
  const menu = $('permMenu')
  menu.hidden = !menu.hidden
  menu.replaceChildren(...Object.entries(PERMISSIONS).map(([id, [name, why]]) => { const b = el('button', null, { className: 'ghost menuItem' }); b.append(el('b', name), el('span', ` — ${why}`, { className: 'dim' })); b.onclick = () => { menu.hidden = true; savePermissions(id) }; return b }))
}
function savePermissions(level) { const config = structuredClone(state.config?.config ?? {}); config.permissions = level; send({ type: 'saveConfig', config }) }
$('perm').onclick = permissionMenu

// ---- history ----
function renderHistory() {
  const box = $('historyList'); box.replaceChildren()
  const list = $('showArchived').checked ? state.archived ?? [] : state.conversations ?? []
  if (!list.length) return void box.append(el('p', 'No conversation yet.', { className: 'dim' }))
  for (const c of list) {
    const card = el('div', null, { className: 'card' })
    const title = editing === c.id ? el('input', null, { value: c.title, className: 'wide' }) : el('a', c.title, { onclick: () => { send({ type: 'openConversation', id: c.id }); show('chat') } })
    if (editing === c.id) title.onkeydown = e => { if (e.key === 'Enter') { send({ type: 'rename', id: c.id, title: title.value }); editing = null } if (e.key === 'Escape') { editing = null; renderHistory() } }
    card.append(title, el('div', `${new Date(c.at).toLocaleString()} · ${c.legacy ? `${c.legacy.missions} request(s), earlier version` : `${c.missions.length} mission(s)`}`, { className: 'dim' }))
    card.append(button('Open', () => { send({ type: 'openConversation', id: c.id }); show('chat') }), button('Rename', () => { editing = c.id; renderHistory() }, true), button(c.archived ? 'Restore' : 'Archive', () => send({ type: 'archive', id: c.id, value: !c.archived }), true), button('Remove', () => send({ type: 'forget', id: c.id }), true))
    box.append(card)
  }
}
$('showArchived').onchange = renderHistory

// ---- details of a mission ----
const table = (head, rows) => {
  const t = el('table'), h = el('tr'), b = el('tbody')
  for (const x of head) h.append(el('th', x))
  t.append(el('thead')); t.firstChild.append(h)
  for (const r of rows) { const tr = el('tr'); for (const c of r) tr.append(el('td', c ?? '')); b.append(tr) }
  t.append(b); return t
}
const bar = (value, max) => { const d = el('div', null, { className: 'meter' }); d.append(el('div')); d.firstChild.style.width = `${Math.min(100, max ? 100 * value / max : 0)}%`; return d }
function organisation(o) {
  if (!o) return null
  const box = el('div', null, { className: 'card' })
  box.append(el('strong', { solo: 'Solo', delegation: 'Delegation', team: 'Team', hive: 'Hive' }[o.kind]))
  if (o.kind === 'delegation') box.append(el('p', `${o.workers} sub-agents · batches: ${o.batches.map(b => `${b.id} ${b.state} (${b.tasks.join(', ')})`).join('; ') || 'none'}`, { className: 'dim' }))
  if (o.kind === 'team') { box.append(el('p', `${o.members} members`, { className: 'dim' })); for (const d of o.decisions) box.append(el('p', `Arbitrated: ${d.question} → ${d.selected}${d.dissent?.length ? ` (dissent: ${d.dissent.join('; ')})` : ''}`)) }
  if (o.kind === 'hive') box.append(el('p', `${o.awake} awake · ${o.dormant} dormant · target ${o.target ?? '—'} · ${o.intents} individual decisions by a model`, { className: 'dim' }))
  for (const n of o.notes ?? []) box.append(el('p', `${n.kind}${n.task ? ` ${n.task}` : ''}: ${n.text}`, { className: n.kind === 'refused' ? 'error' : 'dim' }))
  return box
}
function renderDetail() {
  const missions = state.current ?? []
  const pick = $('detailMission'); pick.replaceChildren(...missions.map(m => el('option', `${m.status ?? 'open'} · ${m.objective.slice(0, 50)}`, { value: m.mission, selected: m.mission === detailMission })))
  pick.onchange = () => { detailMission = pick.value; renderDetail() }
  const m = missions.find(x => x.mission === detailMission) ?? missions.at(-1)
  const tabs = [['tasks', 'Agents & tasks'], ['messages', 'Communications'], ['knowledge', 'Knowledge'], ['resources', 'Resources']]
  $('detailTabs').replaceChildren(...tabs.map(([id, name]) => el('button', name, { className: `ghost${id === detailTab ? ' on' : ''}`, onclick: () => { detailTab = id; renderDetail() } })))
  const box = $('detail'); box.replaceChildren()
  if (!m) return void box.append(el('p', 'No mission selected.', { className: 'dim' }))
  if (detailTab === 'tasks') {
    const org = organisation(m.organisation); if (org) box.append(org)
    box.append(table(['Agent', 'Role', 'State', 'Post / profile', 'Model', 'Doing', 'Holds', 'Calls'], m.agents.map(a => [a.id, a.role, a.state, a.position, a.model ?? 'by routing', a.doing, a.holds.join(', '), a.calls])))
    box.append(el('h4', 'Tasks'), table(['Task', 'State', 'Attempt', 'By', 'Files', 'Title'], m.tasks.map(t => [t.id, t.state, t.revision, t.producer, t.writeSet.join(', '), t.title])))
  } else if (detailTab === 'messages') {
    if (!m.messages.length) box.append(el('p', 'No message between agents yet.', { className: 'dim' }))
    const threads = new Map()
    for (const x of m.messages) threads.set(x.thread, [...(threads.get(x.thread) ?? []), x])
    for (const [name, list] of threads) { const card = el('div', null, { className: 'card' }); card.append(el('strong', name), chip(`${list.length}`)); for (const x of list) card.append(el('p', `${x.from} → ${x.to} · ${x.intent}${x.expired ? ' (expired)' : ''}: ${x.content}`)); box.append(card) }
  } else if (detailTab === 'knowledge') {
    box.append(el('p', 'A claim stays a candidate until a proof supports it; only proofs and the rules of validation raise it.', { className: 'dim' }))
    for (const c of m.claims) {
      const card = el('div', null, { className: 'card' }); card.append(chip(c.status), chip(c.kind), chip(c.scope), el('span', ` ${c.text}`))
      for (const e of c.evidence ?? []) {
        const line = el('div', `${e.type}: ${e.ref} — ${e.author}${e.judged ? ` — ${e.judged}` : ''} — shows: ${e.extent}`, { className: 'dim' })
        if (['file', 'source'].includes(e.type) && !e.judged) line.append(button('Relevant', () => send({ type: 'judge', mission: m.mission, evidence: e.id, verdict: 'relevant' })), button('Not relevant', () => send({ type: 'judge', mission: m.mission, evidence: e.id, verdict: 'irrelevant' }), true))
        card.append(line)
      }
      box.append(card)
    }
  } else {
    const b = m.budget
    box.append(el('p', `Tokens (weighted): ${num(b.spent)} spent + ${num(b.reserved)} reserved of ${num(b.limit)}`), bar(b.spent + b.reserved, b.limit))
    box.append(el('p', `Model calls: ${b.calls}${b.maxModelCalls ? ` of ${b.maxModelCalls}` : ''} · running: ${b.running} of ${b.maxConcurrent} at once`), bar(b.calls, b.maxModelCalls ?? 0))
    box.append(el('p', `Measured by source: ${Object.entries(m.measures.sources).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}. Missing values stay unknown, nothing is estimated silently.`, { className: 'dim' }))
    for (const [enc, t] of Object.entries(m.measures.tokens)) box.append(el('p', `${enc}: input ${num(t.input?.value ?? t.input?.known)} · output ${num(t.output?.value ?? t.output?.known)}`))
    const head = ['Time', 'Call', 'Agent', 'Action', 'Task', 'Configuration', 'State', 'In', 'Cached', 'Out', 'Charged', 'ms']
    const rows = m.activations.map(a => [a.at ? a.at.slice(11, 19) : '—', a.id, a.agent, a.action, a.task, a.resource, a.state, num(a.input), num(a.cached), num(a.output), a.charged === null ? '—' : `${num(a.charged)}${a.measured ? '' : ' (est.)'}`, num(a.ms)])
    box.append(table(head, rows), button('Copy the table', () => navigator.clipboard?.writeText([head, ...rows].map(r => r.join('\t')).join('\n')), true))
  }
}

// ---- memory of the project ----
function renderMemory() {
  const box = $('memory'); box.replaceChildren()
  const st = state.storage
  box.append(el('h3', 'Memory of this project'))
  if ((state.folders ?? []).length > 1) {
    const pick = el('select'); for (const f of state.folders) pick.append(el('option', f, { value: f, selected: f === state.folder })); pick.onchange = () => send({ type: 'selectFolder', folder: pick.value })
    box.append(el('p', 'Project: '), pick)
  }
  if (!st) return void box.append(el('p', 'Open a folder first.', { className: 'dim' }))
  const act = (action, args) => send({ type: 'storage', action, args })
  const where = st.location ? `${st.location.mode === 'project' ? 'in the project' : 'outside the project'}: ${st.location.dir}` : 'not decided yet — you will be asked at the first mission'
  box.append(el('p', `Data ${where}`), el('p', 'Knowledge, history and resume are kept here, independent of MYRMIND\'s version, models and organisation. Nothing is created in the project without your answer.', { className: 'dim' }))
  box.append(button('Keep in the project (.myrmind/)', () => st.location && st.location.mode === 'external' && st.health ? act('move', { to: 'project' }) : act('authorise', { choice: 'project' }), st.location?.mode === 'project'),
    button('Keep outside the project', () => st.location && st.location.mode === 'project' && st.health ? act('move', { to: 'external' }) : act('authorise', { choice: 'external' }), st.location?.mode === 'external'), button('Ask me again', () => act('forget'), true))
  if (st.identity?.duplicateOf) box.append(el('p', 'This folder is a copy of a project that has its own memory: it will get a memory of its own, never the original\'s.', { className: 'error' }))
  if (st.legacy && st.location?.mode === 'external') box.append(el('p', 'An earlier .myrmind/ is still in the project, untouched.', { className: 'dim' }), button('Copy it to the outside memory', () => act('adoptLegacy'), true))
  if (st.location) box.append(el('p', `Identity: memory ${st.identity?.memory ?? '—'}; this working copy ${st.identity?.copy?.path ?? ''}.`, { className: 'dim' }))
  if (st.candidates?.length) {
    const pick = el('select'); for (const c of st.candidates) pick.append(el('option', `${c.name || c.id}${c.sameRemote ? ' · same remote' : c.sameFirstCommit ? ' · same first commit' : ''}`, { value: c.id }))
    box.append(el('p', 'A memory no project claims any more (the project moved or was restored): '), pick, button('Link it to this project', () => act('relink', { from: pick.value, replace: false }), true))
  }
  if (st.location) {
    box.append(el('p', 'Git: '))
    const git = el('select'); for (const [v, t] of [['private', 'share nothing'], ['share', 'share knowledge and configuration'], ['none', 'no rule (not recommended)']]) git.append(el('option', t, { value: v, selected: st.git === v })); git.onchange = () => act('git', { git: git.value })
    box.append(git, el('span', ' (the project\'s own .gitignore is never edited)', { className: 'dim' }))
    if (st.exposure?.exposed?.length) box.append(el('p', `Warning: Git could commit private data: ${st.exposure.exposed.join(', ')}.`, { className: 'error' }))
    if (st.health) box.append(el('p', `Database: schema ${st.health.schema}, integrity ${st.health.integrity ?? st.health.error}.`, { className: 'dim' }))
    box.append(button('Back up now', () => act('backup')), button('Export knowledge (Markdown)', () => act('export')), button('Import knowledge…', () => send({ type: 'importFrom' }), true), button('Export as PDF', () => send({ type: 'wikiExport' }), true))
    if (st.backups.length) { const list = el('select'); for (const b of st.backups) list.append(el('option', `${b.name} (${Math.round(b.bytes / 1024)} KB)`, { value: b.name })); box.append(el('p', 'Restore a backup: '), list, button('Restore', () => act('restore', { name: list.value }), true)) }
  }
}

// ---- settings ----
function field(obj, key, props = {}) { const i = el('input', null, { value: obj[key] ?? '', ...props }); i.oninput = () => { obj[key] = i.value === '' ? undefined : i.value }; return i }
function choice(obj, key, options) { const s = el('select'); for (const o of options) s.append(el('option', o || '(default)', { value: o, selected: (obj[key] ?? '') === o })); s.onchange = () => { obj[key] = s.value || undefined; renderSettings() }; return s }
function renderSettings() {
  const box = $('settingsBody'); box.replaceChildren()
  if (!draft) return
  draft.providers ??= []; draft.models ??= []; draft.orchestrator ??= {}
  const saved = state.config?.keys ?? []
  box.append(el('h3', 'Permissions'), el('p', 'What the agents may do. MYRMIND never goes beyond the level you choose, and never raises it by itself.', { className: 'dim' }))
  for (const [id, [name, why]] of Object.entries(PERMISSIONS)) { const label = el('label'); const r = el('input', null, { type: 'radio', name: 'perm', checked: (draft.permissions ?? 'project') === id }); r.onchange = () => { draft.permissions = id }; label.append(r, el('b', ` ${name}`), el('span', ` — ${why}`, { className: 'dim' })); box.append(label, el('br')) }

  box.append(el('h3', 'Providers'), el('p', 'Accounts and servers that give access to models. A key is stored apart from the project and the configuration; only its name is shown.', { className: 'dim' }))
  draft.providers.forEach((p, i) => {
    const card = el('div', null, { className: 'card' })
    card.append(field(p, 'id', { placeholder: 'id' }), choice(p, 'type', ['codex', 'claude', 'openai']))
    if (p.type === 'openai') {
      card.append(el('br'), field(p, 'baseURL', { placeholder: 'http(s)://server/v1', className: 'wide' }), el('br'), field(p, 'apiKeyEnv', { placeholder: 'name of the key (e.g. CURIA_LOCAL_KEY)' }),
        field(p, 'key', { type: 'password', placeholder: saved.includes(p.apiKeyEnv) ? 'key stored — type to replace' : 'key (stored apart, never shown)', autocomplete: 'off' }))
    } else card.append(el('br'), field(p, 'configDir', { placeholder: 'account folder (a login of MYRMIND\'s own: ~/.local/share/myrmind/codex-home)', className: 'wide' }))
    card.append(el('br'), button('Remove', () => { draft.providers.splice(i, 1); draft.models = draft.models.filter(m => m.provider !== p.id); renderSettings() }, true))
    box.append(card)
  })
  box.append(button('+ Provider', () => { draft.providers.push({ id: `provider-${draft.providers.length + 1}`, type: 'codex' }); renderSettings() }, true))

  box.append(el('h3', 'Models'), el('p', 'Each model becomes an access the agents can use.', { className: 'dim' }))
  draft.models.forEach((m, i) => {
    const card = el('div', null, { className: 'card' })
    card.append(field(m, 'id', { placeholder: 'id' }), choice(m, 'provider', draft.providers.map(p => p.id)), field(m, 'model', { placeholder: 'model name' }), choice(m, 'cost', ['', 'free', 'low', 'medium', 'high']), field(m, 'contextWindow', { type: 'number', placeholder: 'context (tokens)' }),
      el('br'), field(m, 'strengths', { placeholder: 'strengths', className: 'wide' }), field(m, 'weaknesses', { placeholder: 'weaknesses', className: 'wide' }), el('br'),
      el('label', null, {}), button('Remove', () => { draft.models.splice(i, 1); renderSettings() }, true))
    const off = el('input', null, { type: 'checkbox', checked: !!m.disabled }); off.onchange = () => { m.disabled = off.checked || undefined }; card.append(off, el('span', ' disabled'))
    box.append(card)
  })
  box.append(button('+ Model', () => { draft.models.push({ id: `model-${draft.models.length + 1}`, provider: draft.providers[0]?.id ?? '', model: '' }); renderSettings() }, true))
  const skipped = state.config?.skipped ?? []
  if (skipped.length) box.append(el('p', `Not offered: ${skipped.map(s => `${s.id} (${s.why})`).join('; ')}`, { className: 'error' }))

  box.append(el('h3', 'Instructions for the agents'), el('p', 'Read by whoever organises the work; they never widen a right or a budget.', { className: 'dim' }))
  const policy = el('textarea', null, { rows: 6, value: draft.orchestrator.policy ?? '', spellcheck: false }); policy.oninput = () => { draft.orchestrator.policy = policy.value || undefined }
  const lean = el('input', null, { type: 'checkbox', checked: draft.orchestrator.lean === true }); lean.onchange = () => { draft.orchestrator.lean = lean.checked || undefined }
  box.append(policy, el('br'), lean, el('span', ' Write as little code as possible (rules by Ponytail)'))
  box.append(el('div', null, { className: 'row' }), button('Save', () => send({ type: 'saveConfig', config: draft })), button('Revert', () => { draft = structuredClone(state.config?.config ?? {}); renderSettings() }, true), el('span', '', { id: 'saved', className: 'ok' }))

  box.append(el('h3', 'Quotas'), el('p', 'Read from your clients, without any model call.', { className: 'dim' }), button('Read the quotas', () => send({ type: 'quotas' }), true))
  const q = el('div', null, { id: 'quotas' }); box.append(q); if (extra.quotas) renderQuotas(q)
  const clients = state.config?.clients ?? {}
  for (const [type, c] of Object.entries(clients)) if (!c.found) box.append(el('p', `${c.name} is not installed: ${c.install}`, { className: 'dim' }))

  box.append(el('h3', 'Your skills'), el('p', 'Instructions the agents can follow, in addition to the included ones. A skill is a folder with a SKILL.md file; yours replaces an included one with the same name.', { className: 'dim' }))
  const sk = extra.skills
  if (sk) { box.append(el('p', `${sk.count.total} skills (${sk.count.included} included, ${sk.count.custom} yours)`)); for (const s of sk.skills.filter(s => s.custom)) { const row = el('div', null, { className: 'row' }); row.append(el('span', s.name), button('Remove', () => send({ type: 'removeSkill', name: s.name }), true)); box.append(row) } }
  box.append(button('+ Add a skill', () => send({ type: 'addSkill' }), true))

  box.append(el('h3', 'Agent profiles'), el('p', 'The roles agents are built from. Yours replace the usual ones with the same id; a profile describes a post and grants no right.', { className: 'dim' }))
  const pr = extra.profiles
  if (pr) {
    for (const r of pr.roles) { const row = el('div', null, { className: 'card' }); row.append(el('strong', r.id), el('span', ` ${r.name} — ${r.when}`, { className: 'dim' })); if (pr.own.includes(r.id)) row.append(button('Remove', () => send({ type: 'removeProfile', id: r.id }), true)); box.append(row) }
    for (const s of pr.skipped) box.append(el('p', `Ignored: ${s.id} (${s.problems.join('; ')})`, { className: 'error' }))
    const role = { id: '', name: '', when: '', delivers: '' }
    const form = el('div', null, { className: 'card' }); form.append(field(role, 'id', { placeholder: 'id' }), field(role, 'name', { placeholder: 'name' }), el('br'), field(role, 'when', { placeholder: 'when to use it', className: 'wide' }), field(role, 'delivers', { placeholder: 'what it delivers', className: 'wide' }), field(role, 'never', { placeholder: 'what it never does', className: 'wide' }), el('br'), button('Save profile', () => send({ type: 'saveProfile', role: Object.fromEntries(Object.entries(role).filter(([, v]) => v)) })))
    box.append(form)
  }
  box.append(el('p', 'Mission limits, routing, sessions and the organisation settings are in the VS Code settings (search “MYRMIND”).', { className: 'dim' }))
}
function renderQuotas(box) {
  box.replaceChildren()
  for (const q of extra.quotas) {
    const card = el('div', null, { className: 'card' }); card.append(el('strong', q.id))
    if (q.api) card.append(el('p', 'API: no subscription window.', { className: 'dim' }))
    else if (q.error) card.append(el('p', q.error, { className: 'dim' }))
    else for (const w of q.windows ?? []) { card.append(el('p', `${w.name ?? w.label ?? 'window'}: ${w.used ?? w.percent ?? '?'}% used${w.resets ? ` · resets ${w.resets}` : ''}`), bar(Number(w.used ?? w.percent ?? 0), 100)) }
    box.append(card)
  }
}

// ---- messages from the extension ----
function render() {
  running(state.running)
  $('problem').hidden = !state.problem; $('problem').textContent = state.problem ?? ''
  const p = state.config?.config?.permissions ?? 'project'
  $('permText').textContent = PERMISSIONS[p]?.[0] ?? p
  $('perm').title = `${PERMISSIONS[p]?.[1] ?? ''} Click to change.`
  if (!$('test').value && state.test) $('test').value = state.test
  if (!$('mode').title) $('mode').title = NOTES[$('mode').value]
  const first = (state.current ?? []).at(-1)?.mission
  if (!detailMission || !(state.current ?? []).some(m => m.mission === detailMission)) detailMission = first ?? null
  renderChat()
  if (tab === 'history') renderHistory()
  if (tab === 'stats') renderDetail()
  if (tab === 'wiki') renderMemory()
  if (tab === 'settings') { draft ??= structuredClone(state.config?.config ?? {}); renderSettings() }
}
window.addEventListener('message', ({ data }) => {
  const error = text => { $('error')?.remove(); $('messages').append(el('div', text, { id: 'error', className: 'msg error' })) }
  if (data.type === 'state') { state = data; render() }
  if (data.type === 'error') error(data.message)
  if (data.type === 'notice') { $('notice').hidden = false; $('notice').textContent = data.message; $('notice').onclick = () => { $('notice').hidden = true } }
  if (data.type === 'running') { state.running = true; running(true) }
  if (data.type === 'paused') error('Paused: the mission is open, press Resume.')
  if (data.type === 'attached') { attached.push(...data.files); renderAttached() }
  if (data.type === 'steered') { live.push(`you → ${data.text}`); renderChat() }
  if (data.type === 'saved') { draft = null; if ($('saved')) $('saved').textContent = ' saved' }
  if (data.type === 'quotas') { extra.quotas = data.quotas; if (tab === 'settings') renderSettings() }
  if (data.type === 'skills') { extra.skills = data; if (tab === 'settings') renderSettings() }
  if (data.type === 'profiles') { extra.profiles = data; if (tab === 'settings') renderSettings() }
  if (data.type === 'event') {
    const e = data.event
    live.push(e.type === 'journal' ? [e.event, e.agent, e.task, e.detail].filter(Boolean).join(' · ') : [e.type, e.task, e.summary ?? e.why ?? (e.pass === undefined ? '' : e.pass ? 'passed' : 'failed')].filter(Boolean).join(' · '))
    renderChat()
  }
})
send({ type: 'ready' })
