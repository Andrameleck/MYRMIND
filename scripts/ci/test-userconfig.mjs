// The user's configuration of the single core: providers, models, keys, permission levels, migration from the original
// extension. No model, no network. Run: node --test scripts/ci/test-userconfig.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.MYRMIND_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'myrmind-user-'))
const keys = await import('../../app/keys.mjs')
const uc = await import('../../app/userconfig.mjs')

const base = () => ({ orchestrator: { agent: 'local-m', effort: 'low', mode: 'squad' }, permissions: 'project',
  providers: [{ id: 'local', type: 'openai', baseURL: 'http://10.1.2.3:8080/v1', apiKeyEnv: 'LOCAL_KEY' }, { id: 'codex', type: 'codex', configDir: '~/.local/share/myrmind/codex-home' }],
  models: [{ id: 'local-m', provider: 'local', model: 'qwen', cost: 'free' }, { id: 'codex-sol', provider: 'codex', model: 'gpt-6.1-sol', cost: 'medium' }] })

test('a key typed in a form goes to the key store (owner only) and never into the configuration or to the interface', () => {
  const env = {}
  const config = base()
  config.providers[0].key = 'sk-abcdefghijklmnopqrstuvwxyz'
  const saved = uc.save(config, env)
  assert.equal(env.LOCAL_KEY, 'sk-abcdefghijklmnopqrstuvwxyz')
  assert.ok(!readFileSync(uc.configFile(), 'utf8').includes('sk-abc'), 'not in the configuration')
  assert.equal(saved.providers[0].key, undefined)
  assert.equal(statSync(keys.keysFile()).mode & 0o777, 0o600)
  assert.deepEqual(keys.listKeys(), [{ name: 'LOCAL_KEY', set: true }], 'names only')
  assert.ok(!JSON.stringify(keys.listKeys()).includes('sk-'))
  // a key can only be given as a name; a key pasted as a name or as a value is refused
  const bad = base(); bad.providers[0].apiKeyEnv = 'sk-abcdefghijklmnopqrstuvwxyz'
  assert.throws(() => uc.save(bad, env), /NAME|looks like a key/)
  const bad2 = base(); bad2.models[0].note = 'my key is sk-abcdefghijklmnopqrstuvwxyz'
  assert.throws(() => uc.save(bad2, env), /looks like a key/)
  assert.throws(() => keys.saveKey('A B', 'x'), /invalid variable name/)
  assert.throws(() => keys.saveKey('OK', 'two words'), /no spaces/)
  // loaded into an environment without overriding what is set
  const target = { LOCAL_KEY: 'from-shell' }
  keys.loadKeys(target)
  assert.equal(target.LOCAL_KEY, 'from-shell')
  keys.deleteKey('LOCAL_KEY', env)
  assert.deepEqual(keys.listKeys(), [])
})

test('the configuration becomes accesses; what cannot be offered safely is left out with its reason', () => {
  const config = base()
  config.providers.push({ id: 'anth', type: 'openai', baseURL: 'https://api.anthropic.com', api: 'anthropic-messages', apiKeyEnv: 'A_KEY' })
  config.models.push({ id: 'anth-m', provider: 'anth', model: 'sonnet', cost: 'high' }, { id: 'off', provider: 'local', model: 'x', disabled: true })
  const { accesses, skipped } = uc.accessesOf(uc.validate(config))
  assert.deepEqual(accesses.map(a => a.id), ['local-m', 'codex-sol', 'anth-m'])
  assert.deepEqual(accesses[0], { id: 'local-m', model: 'qwen', backend: 'openai', baseURL: 'http://10.1.2.3:8080/v1', apiKeyEnv: 'LOCAL_KEY', kind: 'local', dataLeaves: false, modalities: ['managed'] })
  assert.equal(accesses[2].api, 'anthropic-messages', 'the protocol travels with the access')
  assert.equal(accesses[1].loginDir, join(homedir(), '.local/share/myrmind/codex-home'))
  assert.equal(skipped.find(s => s.id === 'anth-m'), undefined)
  assert.equal(skipped.find(s => s.id === 'off').why, 'disabled')
  // a hosted API leaves the machine
  config.providers.push({ id: 'host', type: 'openai', baseURL: 'https://api.example.com/v1' })
  config.models.push({ id: 'host-m', provider: 'host', model: 'm', cost: 'low' })
  assert.equal(uc.accessesOf(config).accesses.find(a => a.id === 'host-m').dataLeaves, true)
})

test('permission levels never widen: managed only when in doubt, and a level only adds the modalities it always allowed', () => {
  assert.deepEqual(uc.modalitiesOf('project'), ['managed'])
  assert.deepEqual(uc.modalitiesOf('auto'), ['managed', 'hybrid'])
  assert.deepEqual(uc.modalitiesOf('full'), ['managed', 'hybrid', 'native'])
  for (const unknown of [undefined, null, '', 'root', 'FULL', 42]) assert.deepEqual(uc.modalitiesOf(unknown), ['managed'], String(unknown))
  const config = base()
  assert.deepEqual(uc.accessesOf(config).accesses[1].modalities, ['managed'])
  config.permissions = 'full'
  assert.deepEqual(uc.accessesOf(config).accesses[1].modalities, ['managed', 'hybrid', 'native'])
  delete config.permissions
  assert.deepEqual(uc.accessesOf(config).accesses[1].modalities, ['managed'], 'no level: the strictest')
  assert.throws(() => uc.validate({ ...base(), permissions: 'root' }), /permissions/)
})

test('the login used every day is never offered unless the person allows it for that provider', () => {
  const home = mkdtempSync(join(tmpdir(), 'myrmind-home-'))
  const config = base()
  // a provider pointing at the everyday login, directly or by a link
  mkdirSync(join(homedir(), '.codex'), { recursive: true })
  config.providers.push({ id: 'daily', type: 'codex', configDir: '~/.codex' })
  config.providers.push({ id: 'linked', type: 'codex', configDir: join(home, 'link') })
  symlinkSync(join(homedir(), '.codex'), join(home, 'link'))
  config.models.push({ id: 'daily-m', provider: 'daily', model: 'gpt' }, { id: 'linked-m', provider: 'linked', model: 'gpt' })
  let out = uc.accessesOf(config)
  assert.ok(!out.accesses.some(a => a.id === 'daily-m' || a.id === 'linked-m'))
  assert.match(out.skipped.find(s => s.id === 'daily-m').why, /every day/)
  assert.match(out.skipped.find(s => s.id === 'linked-m').why, /every day/, 'a link does not hide it')
  config.providers.find(p => p.id === 'daily').allowEveryday = true
  out = uc.accessesOf(config)
  assert.equal(out.accesses.find(a => a.id === 'daily-m').allowEveryday, true)
})

test('migration from the original file: copied, notes for what changes, the old file untouched, nothing overwritten', () => {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-legacy-'))
  const old = join(dir, 'providers.json')
  const legacy = { ...base(), providers: [...base().providers, { id: 'daily', type: 'codex', configDir: '~/.codex' }, { id: 'gem', type: 'openai', baseURL: 'https://x.example/v1', api: 'google-generative-ai', apiKeyEnv: 'G_KEY' }] }
  delete legacy.permissions
  writeFileSync(old, JSON.stringify(legacy))
  const before = readFileSync(old, 'utf8')
  process.env.MYRMIND_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'myrmind-user2-'))
  assert.equal(uc.load(), null)
  const done = uc.migrate([join(dir, 'missing.json'), old])
  assert.equal(done.migrated, true)
  assert.equal(done.from, old)
  assert.ok(done.notes.some(n => /everyday login/.test(n)))
  assert.ok(done.notes.some(n => /permissions: none was set, so 'project'/.test(n)), 'the strictest original default')
  const now = uc.load()
  assert.equal(now.providers.length, 4)
  assert.equal(now.permissions, 'project')
  assert.equal(readFileSync(old, 'utf8'), before, 'the original file is not touched')
  // a second migration changes nothing
  writeFileSync(old, JSON.stringify({ ...legacy, orchestrator: { agent: 'codex-sol', effort: 'high' } }))
  assert.equal(uc.migrate([old]).migrated, false)
  assert.equal(uc.load().orchestrator.effort, 'low')
  // a configuration from the future is not read
  writeFileSync(uc.configFile(), JSON.stringify({ ...now, version: 99 }))
  assert.throws(() => uc.load(), /newer MYRMIND/)
})

test('hostile configurations are refused with a clear message', () => {
  for (const [mutate, why] of [
    [c => { c.providers[0].id = 'Bad Id' }, /invalid identifier/],
    [c => { c.providers[1].id = 'local' }, /already used/],
    [c => { c.providers[0].baseURL = 'file:///etc/passwd' }, /address/],
    [c => { c.providers[0].api = 'carrier-pigeon' }, /protocol/],
    [c => { c.models[0].provider = 'ghost' }, /unknown provider/],
    [c => { c.models[0].cost = 'priceless' }, /usage level/],
    [c => { c.models[0].contextWindow = 100 }, /context size/],
    [c => { c.orchestrator.agent = 'nobody' }, /orchestrator/],
    [c => { c.orchestrator.effort = 'warp' }, /effort/],
    [c => { c.orchestrator.mode = 'swarm' }, /mode/],
    [c => { c.providers[1].configDir = '' }, /account folder/],
    [c => { c.providers[0].type = 'telepathy' }, /unknown type/],
  ]) { const c = base(); mutate(c); assert.throws(() => uc.validate(c), why) }
  assert.throws(() => uc.validate(null), /an object/)
  assert.ok(!existsSync(join(tmpdir(), 'nonexistent-myrmind')))
})

test('quotas are read from the clients themselves, without any model call and without exposing a login', async () => {
  const { chmodSync } = await import('node:fs')
  const { quotas, clientStatus } = await import('../../app/quota.mjs')
  const bin = mkdtempSync(join(tmpdir(), 'myrmind-bin-'))
  const log = join(bin, 'calls.log')
  // stand-ins of the two clients: a Codex app server and a Claude `-p /usage`
  writeFileSync(join(bin, 'codex'), `#!/usr/bin/env node
const fs = require('fs'); fs.appendFileSync(${JSON.stringify(log)}, 'codex ' + process.argv.slice(2).join(' ') + ' home=' + process.env.CODEX_HOME + '\\n')
require('readline').createInterface({ input: process.stdin }).on('line', l => { const m = JSON.parse(l)
  if (m.method === 'initialize') console.log(JSON.stringify({ id: 1, result: {} }))
  if (m.method === 'account/rateLimits/read') console.log(JSON.stringify({ id: 2, result: { rateLimits: { planType: 'plus', primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1800000000 }, secondary: { usedPercent: 83, windowDurationMins: 10080, resetsAt: 1800500000 } } } })) })`)
  writeFileSync(join(bin, 'claude'), `#!/usr/bin/env node
const fs = require('fs'); fs.appendFileSync(${JSON.stringify(log)}, 'claude ' + process.argv.slice(2).join(' ') + '\\n')
console.log(JSON.stringify({ type: 'result', result: 'Current session: 40% used · resets 5pm\\nCurrent week (all models): 91% used · 3 days elapsed · resets Mon' }))`)
  chmodSync(join(bin, 'codex'), 0o755); chmodSync(join(bin, 'claude'), 0o755)
  const saved = process.env.PATH
  process.env.PATH = `${bin}:${saved}`
  try {
    const login = mkdtempSync(join(tmpdir(), 'myrmind-login-'))
    const out = await quotas([{ id: 'c', type: 'codex', configDir: login }, { id: 'k', type: 'claude', configDir: login }, { id: 'api', type: 'openai', baseURL: 'http://x/v1' }, { id: 'gone', type: 'codex', configDir: join(login, 'nope') }])
    assert.deepEqual(out[0].windows.map(w => [w.label, w.used]), [['5 h', 12], ['week', 83]])
    assert.equal(out[0].plan, 'plus')
    assert.deepEqual(out[1].windows.map(w => [w.label, w.used]), [['5 h', 40], ['week', 91]])
    assert.deepEqual(out[2], { id: 'api', api: true, local: 'http://x/v1' })
    assert.equal(out[3].signedOut, true)
    assert.ok(!existsSync(join(login, 'nope')), 'a missing login folder is not created')
    const calls = readFileSync(log, 'utf8')
    assert.ok(!/exec|chat|run|-p (?!\/usage)/.test(calls.replace('app-server', '')), 'only the limits were asked')
    assert.ok(clientStatus().codex.found && clientStatus().claude.found)
    assert.ok(!JSON.stringify(out).includes(login), 'no path of a login in the answer')
  } finally { process.env.PATH = saved }
})

test('skills: the catalogue reaches every mode, an agent asks for a skill like a file, only catalogue names open anything', async () => {
  process.env.MYRMIND_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'myrmind-skills-'))
  const skills = await import('../../app/skills.mjs')
  const { createAgentAdapter } = await import('../../adapters/agent.mjs')
  const src = mkdtempSync(join(tmpdir(), 'myrmind-skill-src-'))
  mkdirSync(join(src, 'tidy-notes'))
  writeFileSync(join(src, 'tidy-notes', 'SKILL.md'), '---\nname: tidy-notes\ndescription: "Keeps notes short"\n---\nWrite one line per fact.\n')
  assert.equal(skills.add(join(src, 'tidy-notes')), 'tidy-notes')
  assert.throws(() => skills.add(join(src, 'missing')), /no SKILL.md/)
  mkdirSync(join(src, 'Bad Name')); writeFileSync(join(src, 'Bad Name', 'SKILL.md'), 'x')
  assert.throws(() => skills.add(join(src, 'Bad Name')), /invalid skill folder name/)
  assert.deepEqual(skills.list(), [{ name: 'tidy-notes', description: 'Keeps notes short' }])
  assert.match(skills.catalogue('tidy the notes'), /- tidy-notes: Keeps notes short/)
  assert.match(skills.text('tidy-notes') ?? '', /one line per fact/)
  for (const hostile of ['../x', '/etc/passwd', 'tidy-notes/../../x', '', 'Tidy', null]) assert.equal(skills.text(hostile), null, String(hostile))
  // the adapter: every call carries the catalogue, whatever the mode, and 'read' accepts skill:<name>
  const { fakeBackend } = await import('../../adapters/backends/fake.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-proj-')); writeFileSync(join(dir, 'a.txt'), 'x')
  const prompts = []
  const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
  const answers = [{ ...empty, read: ['skill:tidy-notes', 'skill:nope', 'skill:../x'] }, empty]
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer: o => { prompts.push(o.prompt); return answers.shift() } }) }, skills })
  for (const action of ['produce', 'explore']) {
    adapter.start({ activation: `act-${action}`, agent: 'a', task: 't', action, kind: 'cognitive', model: 'x', prompt: 'please tidy the notes', writeSet: ['./'], revision: 1, configuration: { group: 'x', modality: 'managed' } })
    let done = null
    while (!done) done = await adapter.next(Date.now() + 1000)
    if (action === 'produce') answers.push(empty)
  }
  assert.match(prompts[0], /Skills that may help[\s\S]*- tidy-notes: Keeps notes short/, 'the catalogue is in the first prompt')
  assert.match(prompts[1], /--- skill:tidy-notes\n[\s\S]*one line per fact/, 'asked like a file')
  assert.match(prompts[1], /--- skill:nope\n\(no such skill\)/)
  assert.match(prompts[1], /--- skill:\.\.\/x\n\(no such skill\)/)
  assert.ok(prompts.every(p => p.includes('tidy-notes')), 'every mode and action sees it when it bears on the request')
  // selective: an unrelated request carries nothing about skills, and at most six are ever listed
  assert.equal(skills.catalogue('rename the database column'), '')
  assert.equal(skills.catalogue(''), '')
  assert.ok(skills.catalogue('tidy notes').split('\n').length <= 7)
  skills.remove('tidy-notes')
  assert.deepEqual(skills.list(), [])
  // links: only links to our folders are ever replaced or removed
  const login = mkdtempSync(join(tmpdir(), 'myrmind-login-'))
  const { writeFileSync: w, symlinkSync: ln, lstatSync } = await import('node:fs')
  w(join(login, 'mine.txt'), 'user file')
  skills.add(join(src, 'tidy-notes'))
  const out = skills.linkInto(join(login, 'skills'))
  assert.equal(out.added >= 1, true)
  assert.ok(lstatSync(join(login, 'skills', 'tidy-notes')).isSymbolicLink())
  ln(src, join(login, 'skills', 'users-own-link'))
  skills.remove('tidy-notes'); skills.linkInto(join(login, 'skills'))
  assert.ok(!existsSync(join(login, 'skills', 'tidy-notes')), 'our link went with the skill')
  assert.ok(lstatSync(join(login, 'skills', 'users-own-link')).isSymbolicLink(), "the user's own link stays")
  assert.equal(readFileSync(join(login, 'mine.txt'), 'utf8'), 'user file')
})

test('profiles: usual roles, the user\'s own replace by id, invalid or secret-looking ones are never used, the sheet reaches planners only', async () => {
  process.env.MYRMIND_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'myrmind-prof-'))
  const profiles = await import('../../app/profiles.mjs')
  const base = profiles.roles()
  assert.deepEqual(base.map(r => r.id), ['explorer', 'architect', 'builder', 'critic', 'verifier', 'integrator'])
  profiles.save({ id: 'builder', name: 'Builder', when: 'code must be written', delivers: 'small commits' })
  profiles.save({ id: 'translator', name: 'Translator', when: 'text must change language', delivers: 'the text in French', never: 'touch the code' })
  const now = profiles.roles()
  assert.equal(now.length, 7)
  assert.equal(now.find(r => r.id === 'builder')?.delivers, 'small commits')
  for (const bad of [{ id: 'X', name: 'a', when: 'b', delivers: 'c' }, { id: 'ok-id', name: 'a', when: 'b' }, { id: 'ok-id', name: 'a', when: 'b', delivers: 'sk-abcdefghijklmnopqrstuvwx' }, { id: 'ok-id', name: 'a', when: 'b', delivers: 'c', model: 'gpt', rights: 'all' }, { id: 'ok-id', name: 'a', when: 'b', delivers: 'x'.repeat(400) }, null, []])
    assert.throws(() => profiles.save(bad), /profiles:|a profile/, JSON.stringify(bad)?.slice(0, 60))
  writeFileSync(profiles.file(), JSON.stringify({ version: 1, roles: [{ id: 'bad id' }, { id: 'fine', name: 'F', when: 'w', delivers: 'd' }] }))
  assert.deepEqual(profiles.roles().map(r => r.id).slice(-1), ['fine'])
  assert.equal(profiles.userProfiles().skipped.length, 1)
  profiles.remove('fine'); assert.throws(() => profiles.remove('fine'), /none of yours/)
  assert.match(profiles.sheet(), /^Usual roles[\s\S]*- explorer: when/)
  // planners get the sheet, workers do not
  const { fakeBackend } = await import('../../adapters/backends/fake.mjs')
  const { createAgentAdapter } = await import('../../adapters/agent.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-prof-p-')); writeFileSync(join(dir, 'a.txt'), 'x')
  const seen = {}
  const empty = { read: [], files: [], summary: 'ok', lesson: '', blocked: '', tasks: [] }
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer: o => { seen[o.prompt.includes('Usual roles') ? 'with' : 'without'] = true; return empty } }) }, profiles })
  for (const action of ['organize', 'produce']) {
    adapter.start({ activation: `a-${action}`, agent: 'a', task: action === 'organize' ? undefined : 't', action, kind: 'cognitive', model: 'x', prompt: 'p', writeSet: ['./'], revision: 1, configuration: { group: 'x', modality: 'managed' } })
    let done = null
    while (!done) done = await adapter.next(Date.now() + 1000)
  }
  assert.deepEqual(seen, { with: true, without: true })
})

test('orchestrator instructions and minimal-code rules: from the configuration, to planners and writers only, bounded', async () => {
  process.env.MYRMIND_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'myrmind-pol-'))
  const uc = await import('../../app/userconfig.mjs')
  const profiles = await import('../../app/profiles.mjs')
  assert.equal(profiles.workRules(), '')
  assert.doesNotMatch(profiles.sheet(), /Instructions of the user/)
  uc.save({ version: 1, orchestrator: { policy: 'Answer in French.', lean: true }, permissions: 'project', providers: [], models: [] })
  assert.match(profiles.sheet(), /Instructions of the user[\s\S]*Answer in French\.[\s\S]*Usual roles/)
  assert.match(profiles.workRules(), /lazy senior dev/i)
  assert.throws(() => uc.save({ version: 1, orchestrator: { policy: 'x'.repeat(6001) }, providers: [], models: [] }), /6000/)
  assert.throws(() => uc.save({ version: 1, orchestrator: { lean: 'yes' }, providers: [], models: [] }), /lean/)
})

test('quota exhaustion: the failure texts of the clients and APIs are recognised, talk about limits is not, and nothing takes over by itself', async () => {
  const { isLimit } = await import('../../adapters/backends/limit.mjs')
  for (const said of ['You’ve hit your usage limit. Try again at 2:58 PM.', "You've hit your session limit · resets 3pm", 'Rate limit reached', 'insufficient_quota', 'quota exceeded', 'HTTP 429 too many requests', "You're out of extra usage"])
    assert.ok(isLimit(said), said)
  for (const said of ['', null, undefined, 'exit 1', 'syntax error in file', 'deadline passed']) assert.ok(!isLimit(said), String(said))
  // a failed access halts the mission with its reason and asks nothing more of another one
  const { fakeBackend } = await import('../../adapters/backends/fake.mjs')
  const { createAgentAdapter } = await import('../../adapters/agent.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-lim-')); writeFileSync(join(dir, 'a.txt'), 'x')
  let calls = 0
  const out = { ask: async () => { calls++; throw Object.assign(new Error('claude: You have hit your usage limit'), { limit: isLimit('usage limit') }) } }
  const other = fakeBackend({ answer: () => { calls += 100; return { read: [], files: [], summary: 'x', lesson: '', blocked: '', tasks: [] } } })
  const adapter = createAgentAdapter({ workspace: dir, backends: { out, other } })
  adapter.start({ activation: 'a1', agent: 'a', task: 't', action: 'produce', kind: 'cognitive', model: 'out', prompt: 'p', writeSet: ['./'], revision: 1, configuration: { group: 'out', modality: 'managed' } })
  let done = null
  while (!done) done = await adapter.next(Date.now() + 1000)
  assert.equal(done.status, 'limit')
  assert.match(adapter.state.halted, /usage limit/)
  assert.equal(calls, 1, 'no other access was asked')
})

test('a session the client no longer has starts again once, without failing the access; any other failure is not retried', async () => {
  const { createAgentAdapter } = await import('../../adapters/agent.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-sess-')); writeFileSync(join(dir, 'a.txt'), 'x')
  const empty = JSON.stringify({ read: [], files: [], summary: 'ok', lesson: '', blocked: '', tasks: [] })
  const seen = []
  const make = message => ({ resume: true, ask: async o => { seen.push(o.session?.resume ? 'resume' : 'fresh'); if (o.session?.resume && message) throw new Error(message); return { text: empty, session: 'new-id', usage: { input: 1, output: 1 } } } })
  const run = async backend => {
    const sessions = new Map([['s1', 'old-id']])
    const adapter = createAgentAdapter({ workspace: dir, backends: { x: backend }, sessions })
    adapter.start({ activation: `a-${Math.random()}`, agent: 'a', task: 't', action: 'produce', kind: 'cognitive', model: 'x', prompt: 'p', writeSet: ['./'], revision: 1, session: { id: 's1', resume: true }, configuration: { group: 'x', modality: 'managed' } })
    let done = null
    while (!done) done = await adapter.next(Date.now() + 1000)
    return { done, sessions }
  }
  const lost = await run(make('No conversation found with session ID: old-id'))
  assert.equal(lost.done.status, 'ok'); assert.deepEqual(seen, ['resume', 'fresh']); assert.equal(lost.sessions.get('s1'), 'new-id')
  seen.length = 0
  const other = await run(make('exit 1: something else'))
  assert.equal(other.done.status, 'error'); assert.deepEqual(seen, ['resume'], 'one attempt only')
})

test('a provider created in the settings is never set aside by default, and when models are set aside the engine says why', async () => {
  const { spawnSync } = await import('node:child_process')
  const main = readFileSync(join(import.meta.dirname, '..', '..', 'vscode', 'media', 'main.js'), 'utf8')
  const line = main.split('\n').find(l => l.includes('p.configDir ||='))
  assert.ok(line, 'the settings fill in a default account folder')
  assert.doesNotMatch(line, /'~\/\.(codex|claude)'/, 'the default is MYRMIND\'s own login, never the everyday one')
  for (const dir of [...line.matchAll(/'(~\/[^']+)'/g)].map(m => m[1])) {
    const out = uc.accessesOf({ providers: [{ id: 'pp', type: 'codex', configDir: dir }], models: [{ id: 'mm', provider: 'pp', model: 'x' }] })
    assert.equal(out.accesses.length, 1, `${dir} is offered`)
  }
  // an everyday login without permission: the run is refused with the reason, not with a bare "no access declared"
  const cfgHome = mkdtempSync(join(tmpdir(), 'myrmind-user-'))
  const saved = process.env.MYRMIND_CONFIG_HOME
  process.env.MYRMIND_CONFIG_HOME = cfgHome
  uc.save({ version: 1, orchestrator: { agent: 'mm', mode: 'squad' }, permissions: 'project', providers: [{ id: 'pp', type: 'codex', configDir: '~/.codex' }], models: [{ id: 'mm', provider: 'pp', model: 'x' }] })
  const r = spawnSync(process.execPath, [join(import.meta.dirname, '..', '..', 'app', 'cli.mjs')], { input: JSON.stringify({ op: 'run', workspace: cfgHome, mode: 'agent', objective: 'x' }), encoding: 'utf8', env: { ...process.env, MYRMIND_CONFIG_HOME: cfgHome } })
  process.env.MYRMIND_CONFIG_HOME = saved
  assert.match(r.stdout + r.stderr, /every day/, 'the reason is given')
  assert.match(r.stdout + r.stderr, /mm \(/, 'the model set aside is named')
})
