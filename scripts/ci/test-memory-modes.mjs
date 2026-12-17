// The four modes of the earlier engine follow the same decisions about the memory as the new core: one question, one answer,
// one place. The extension's own code (vscode/memory.js, session.js) runs here against a stand-in for VS Code, and the
// real storage service in its own process. No model. Run: node --test scripts/ci/test-memory-modes.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import Module, { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { authorise } from './core/home.mjs'
import { decision, home } from '../../app/storage.mjs'

const root = resolve(fileURLToPath(import.meta.url), '../../..')
const require_ = createRequire(import.meta.url)
// A stand-in for the `vscode` module: the answers a person would give, in order, and what they were asked.
const asked = []
let answers = []
const fake = { window: { showInformationMessage: async (text, ...buttons) => { asked.push({ text, buttons }); return answers.shift() } }, workspace: { getConfiguration: () => ({ get: () => undefined }) } }
const load = Module._load
Module._load = function (request, ...rest) { return request === 'vscode' ? fake : load.call(this, request, ...rest) }
const { create } = require_('../../vscode/memory.js')
const session = require_('../../vscode/session.js')
const memory = create({ engine: () => root })

const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-old-')); writeFileSync(join(dir, 'README'), 'x\n'); return dir }
const earlier = dir => { mkdirSync(join(dir, '.myrmind', 'wiki', 'c1'), { recursive: true }); writeFileSync(join(dir, '.myrmind', 'wiki', 'c1', 'index.md'), '# Index\n- old\n'); writeFileSync(join(dir, '.myrmind', 'current'), '.myrmind/wiki/c1\n') }
const tree = dir => existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).sort() : []

test('the first message of any mode asks once; nothing is created in the project before the answer', async () => {
  const dir = project()
  answers = ['Autoriser']; asked.length = 0
  assert.deepEqual(tree(join(dir, '.myrmind')), [])
  const store = await memory.ensure(dir)
  assert.equal(asked.length, 1)
  assert.deepEqual(asked[0].buttons, ['Autoriser', 'Refuser', 'Plus tard'])
  assert.match(asked[0].text, /Créer \.myrmind\/ dans votre projet \?/)
  assert.equal(store.mode, 'project')
  assert.ok(existsSync(join(dir, '.myrmind', 'store.json')))
  // the same decision is the new core's: asked no more
  assert.equal((await memory.ensure(dir)).mode, 'project')
  assert.equal(asked.length, 1)
  assert.equal(decision(dir).choice, 'project')
})

test('a refusal sends the wiki outside, is not asked again, and nothing is ever recreated in the project', async () => {
  const dir = project()
  answers = ['Refuser']; asked.length = 0
  const store = await memory.ensure(dir)
  assert.equal(store.mode, 'external')
  assert.ok(!store.dir.startsWith(dir) && !store.dir.includes('.vscode'))
  assert.deepEqual(tree(join(dir, '.myrmind')), [], 'no folder in the project')
  await memory.ensure(dir); await memory.ensure(dir)
  assert.equal(asked.length, 1, 'not asked again')
  // a mode's turn: the session writes in the memory it is given, nowhere else
  const s = new session.Session(root, dir, null, () => {})
  assert.throws(() => s.send('hello', [], [], null), /no location/)
  assert.deepEqual(tree(join(dir, '.myrmind')), [])
  assert.equal(session.wikiDir('c1', store), join(store.dir, 'wiki', 'c1'))
  assert.deepEqual(session.wikiPages(dir, 'c1', null), [], 'no memory, no wiki to read')
})

test('"later" works like a refusal until the person decides, and is asked again once per session', async () => {
  const dir = project()
  answers = ['Plus tard', 'Autoriser']; asked.length = 0
  const first = await memory.ensure(dir)
  assert.equal(first.mode, 'external')
  assert.equal(decision(dir).choice, 'later')
  assert.deepEqual(tree(join(dir, '.myrmind')), [])
  await memory.ensure(dir)
  assert.equal(asked.length, 1, 'not asked twice in a session')
})

test('an existing .myrmind/ of an earlier version: asked whether to go on; on refusal a copy is offered and nothing is deleted', async () => {
  const dir = project(); earlier(dir)
  const before = tree(join(dir, '.myrmind'))
  answers = ['Refuser', 'Copier']; asked.length = 0
  const store = await memory.ensure(dir)
  assert.match(asked[0].text, /existe déjà/)
  assert.match(asked[1].text, /Copier les données existantes/)
  assert.equal(store.mode, 'external')
  assert.deepEqual(tree(join(dir, '.myrmind')), before, 'the original is intact and nothing is added to it')
  assert.equal(readFileSync(join(store.dir, 'wiki', 'c1', 'index.md'), 'utf8'), '# Index\n- old\n', 'copied, verified')
  // refused without the copy: nothing is written in the project and nothing is copied either
  const other = project(); earlier(other)
  answers = ['Refuser', 'Non']
  const kept = await memory.ensure(other)
  assert.ok(!existsSync(join(kept.dir, 'wiki')))
  assert.deepEqual(tree(join(other, '.myrmind')), tree(join(dir, '.myrmind')))
  // authorised: the existing folder is simply used
  const third = project(); earlier(third)
  answers = ['Autoriser']
  assert.equal((await memory.ensure(third)).mode, 'project')
  assert.ok(existsSync(join(third, '.myrmind', 'wiki', 'c1', 'index.md')))
})

test('a refused or unavailable memory fails with a clear message, never by writing elsewhere', async () => {
  const dir = project()
  answers = ['Refuser']
  const store = await memory.ensure(dir)
  // the wiki the engines write: only inside the memory they were told about
  const { wikiDir } = await import('../../forum/wikidir.mjs')
  process.env.MYRMIND_STORE = store.dir
  mkdirSync(join(store.dir, 'wiki', 'c9'), { recursive: true })
  writeFileSync(join(store.dir, 'current'), join(store.dir, 'wiki', 'c9'))
  assert.equal(wikiDir(dir)?.folder, join(store.dir, 'wiki', 'c9'))
  for (const hostile of ['../../etc', join(dir, 'src'), join(store.dir, 'wiki', '..', 'x'), join(store.dir, 'wiki', 'a b'), '']) {
    writeFileSync(join(store.dir, 'current'), hostile)
    assert.equal(wikiDir(dir), null, `refused: ${hostile}`)
  }
  delete process.env.MYRMIND_STORE
  assert.equal(wikiDir(dir), null, 'without a memory nothing is written')
  assert.ok(home().length > 0)
})

test('the scratch data of the earlier modes live in the memory already authorised, and an old .scratch/ is copied, never removed', async () => {
  const dir = project()
  mkdirSync(join(dir, '.scratch', 't1', 'issues'), { recursive: true })
  writeFileSync(join(dir, '.scratch', 't1', 'spec.md'), '# spec\n')
  writeFileSync(join(dir, '.scratch', 'usage.jsonl'), '{"mode":"squad"}\n')
  const before = tree(join(dir, '.scratch'))
  for (const [answer, mode] of [['Refuser', 'external'], ['Autoriser', 'project']]) {
    const d = mode === 'project' ? project() : dir
    if (mode === 'project') { mkdirSync(join(d, '.scratch'), { recursive: true }); writeFileSync(join(d, '.scratch', 'old.md'), 'x') }
    answers = [answer]; asked.length = 0
    const store = await memory.ensure(d)
    assert.equal(store.mode, mode)
    assert.equal(asked.length, 1, 'no second question')
    const scratch = session.scratchOf(d, store)
    assert.equal(scratch, join(store.dir, 'scratch'))
    assert.ok(existsSync(join(scratch, mode === 'project' ? 'old.md' : 't1/spec.md')), 'copied')
    assert.ok(existsSync(join(d, '.scratch')), 'the original stays')
    // new data go in the memory, not beside it
    const s = new session.Session(root, d, null, () => {})
    s.store = store; s.scratch = scratch
    s.logAction({ mode: 'squad' }, 'a', 'm', { tools: [], in: 1, out: 1 })
    assert.ok(existsSync(join(scratch, 'actions.jsonl')))
    assert.ok(!existsSync(join(d, '.scratch', 'actions.jsonl')))
    // attachments: where the agents can read them
    const [attached] = session.saveAttachments(d, [{ name: 'a.txt', data: Buffer.from('hi').toString('base64') }], store)
    assert.ok(existsSync(join(d, attached)) || existsSync(attached))
    assert.equal(mode === 'project', !attached.startsWith('/'), 'relative to the project inside it, absolute outside')
  }
  assert.deepEqual(tree(join(dir, '.scratch')), before, 'the original .scratch/ is untouched')
  assert.throws(() => session.saveAttachments(dir, [], null), /no location/)
})

test('the engines of the forum put their scratch folder in the memory, and in the project only when run by hand', async () => {
  const { scratchDir } = await import('../../forum/wikidir.mjs')
  const saved = process.env.MYRMIND_STORE
  process.env.MYRMIND_STORE = '/store/x'
  assert.equal(scratchDir('/proj'), '/store/x/scratch')
  delete process.env.MYRMIND_STORE
  assert.equal(scratchDir('/proj'), '/proj/.scratch')
  const { forumDir } = await import('../../forum/wikidir.mjs')
  process.env.MYRMIND_STORE = '/store/x'
  assert.equal(forumDir('/proj'), '/store/x/forum')
  delete process.env.MYRMIND_STORE
  assert.equal(forumDir('/proj'), '/proj/.forum')
  if (saved) process.env.MYRMIND_STORE = saved
})

test('the raw forum is private and lives in the memory; an old .forum/ is copied once and kept', async () => {
  const dir = project()
  mkdirSync(join(dir, '.forum', '.state'), { recursive: true })
  writeFileSync(join(dir, '.forum', 't1.md'), '# t1\n\n## [1] INFO — a\n\nraw talk\n')
  const before = tree(join(dir, '.forum'))
  answers = ['Refuser']; asked.length = 0
  const store = await memory.ensure(dir)
  assert.equal(asked.length, 1)
  assert.equal(readFileSync(join(store.dir, 'forum', 't1.md'), 'utf8'), readFileSync(join(dir, '.forum', 't1.md'), 'utf8'))
  assert.deepEqual(tree(join(dir, '.forum')), before)
  assert.deepEqual(tree(join(dir, '.myrmind')), [], 'refused: nothing in the project')
  // in the project: private by default, never shared by the Git policy
  const shared = project()
  answers = ['Autoriser']
  const inside = await memory.ensure(shared)
  const rules = readFileSync(join(shared, '.myrmind', '.gitignore'), 'utf8')
  assert.match(rules, /^\*$/m, 'nothing shared by default')
  await memory.action(shared, 'git', { git: 'share' })
  const rules2 = readFileSync(join(shared, '.myrmind', '.gitignore'), 'utf8')
  assert.ok(!/^!\/(forum|scratch|wiki|current)/m.test(rules2), 'raw discussions are not among what is shared')
  assert.ok(/!\/knowledge\//.test(rules2))
  assert.equal(inside.mode, 'project')
})

test('agents read and write the wiki through MYRMIND, with no permission outside the project', async () => {
  const { wikiRead, wikiWrite } = await import('../../forum/wikidir.mjs')
  const dir = project()
  answers = ['Refuser']
  const store = await memory.ensure(dir)
  mkdirSync(join(store.dir, 'wiki', 'c1'), { recursive: true })
  writeFileSync(join(store.dir, 'current'), join(store.dir, 'wiki', 'c1'))
  process.env.MYRMIND_STORE = store.dir
  try {
    assert.equal(wikiRead(dir, 'index.md'), '')
    wikiWrite(dir, 'decisions.md', '# Decisions\n\n- 2026-12-17 use SQLite (a)\n', 'replace', 'a')
    wikiWrite(dir, 'decisions.md', '- 2026-12-18 keep WAL (b)', 'append', 'b')
    assert.match(wikiRead(dir, 'decisions.md'), /use SQLite[\s\S]*keep WAL/)
    assert.match(wikiRead(dir, 'index.md'), /\[Decisions\]\(decisions\.md\)/)
    assert.match(readFileSync(join(store.dir, 'wiki', 'c1', 'log.md'), 'utf8'), /decisions\.md: .*\(a\)/)
    for (const bad of ['../x.md', 'a/b.md', '.hidden.md', 'x.txt', '', '/etc/passwd', 'a\0.md']) {
      assert.throws(() => wikiWrite(dir, bad, 'x'), /page/, `refused: ${JSON.stringify(bad)}`)
      assert.throws(() => wikiRead(dir, bad), /page/)
    }
    assert.throws(() => wikiWrite(dir, 'n.md', 'x'.repeat(20001)), /at most/)
    assert.throws(() => wikiWrite(dir, 'n.md', 'the key is sk-abcdefghijklmnopqrstuvwx'), /secret/)
    assert.throws(() => wikiWrite(dir, 'n.md', 'password = hunter2hunter2'), /secret/)
    assert.throws(() => wikiWrite(dir, 'n.md', 'x', 'delete'), /mode/)
    assert.ok(!existsSync(join(store.dir, 'wiki', 'c1', 'n.md')))
    assert.deepEqual(tree(join(dir, '.myrmind')), [], 'nothing in the project')
    // no wiki open: nothing is created
    writeFileSync(join(store.dir, 'current'), '')
    assert.throws(() => wikiWrite(dir, 'a.md', 'x'), /no wiki/)
  } finally { delete process.env.MYRMIND_STORE }
})

test('the forum server offers the wiki tools in every mode, and writes through them', async () => {
  const { spawnSync } = await import('node:child_process')
  const dir = project()
  answers = ['Refuser']
  const store = await memory.ensure(dir)
  mkdirSync(join(store.dir, 'wiki', 'c2'), { recursive: true })
  writeFileSync(join(store.dir, 'current'), join(store.dir, 'wiki', 'c2'))
  const call = (mode, ...requests) => spawnSync('node', [join(root, 'forum', 'server.mjs')], { cwd: dir, encoding: 'utf8', input: requests.map((r, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, ...r })).join('\n') + '\n',
    env: { ...process.env, MYRMIND_STORE: store.dir, FORUM_AGENT: 'a', HARNESS_MODE: mode }, timeout: 20000 }).stdout.split('\n').filter(Boolean).map(l => JSON.parse(l))
  for (const mode of ['squad', 'hive']) {
    const [list, write] = call(mode, { method: 'tools/list' }, { method: 'tools/call', params: { name: 'wiki_write', arguments: { page: `${mode}.md`, text: `# ${mode}\nhello` } } })
    assert.ok(list.result.tools.some(t => t.name === 'wiki_read') && list.result.tools.some(t => t.name === 'wiki_write'), mode)
    assert.match(write.result.content[0].text, /written/)
    assert.match(readFileSync(join(store.dir, 'wiki', 'c2', `${mode}.md`), 'utf8'), /hello/)
  }
  // the raw discussions went to the memory, not to the project
  call('squad', { method: 'tools/call', params: { name: 'forum_list', arguments: {} } })
  assert.ok(!existsSync(join(dir, '.forum')) && !existsSync(join(dir, '.scratch')) && !existsSync(join(dir, '.myrmind')))
})
