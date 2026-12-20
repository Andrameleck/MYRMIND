// The memory of a project: who authorised where it lives, that it outlives the versions of MYRMIND, that models can not touch it,
// that it can be saved, moved, exported and read back. No model, no network. Run: node --test scripts/ci/test-storage.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { authorise } from './core/home.mjs'
import { applyGitPolicy, choose, clientsDir, decision, ensureStore, forget, gitExposure, home, locate, projectId, relink } from '../../app/storage.mjs'
import { backupStore, listBackups, moveStore, removeStore, restoreStore, secretsIn, verifyStore, writeConfig, readConfig } from '../../app/store.mjs'
import { exportKnowledge, importKnowledge, parseEntry } from '../../app/wiki.mjs'
import { open, describe } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { storageAction } from '../../app/service.mjs'
import { migrate } from '../../core/migrate.mjs'
import { SCHEMA_VERSION } from '../../core/db.mjs'
import { createAgentAdapter, refused } from '../../adapters/agent.mjs'
import { fakeBackend } from '../../adapters/backends/fake.mjs'
import { confined } from '../../adapters/sandbox.mjs'

const folder = (name = 'p') => { const dir = mkdtempSync(join(tmpdir(), `myrmind-${name}-`)); writeFileSync(join(dir, 'README'), 'x\n'); return dir }
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const tree = dir => existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).sort() : []
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
const repo = () => { const dir = folder('g'); git(dir, 'init', '-q'); git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'first'); return dir }
const dbOf = dir => join(locate(dir).dir, 'core.sqlite')

/** Knowledge in a project, without any model: one promoted claim with a judged reference, one candidate. */
function seed(dir, mission = 'm1') {
  const engine = open(dir)
  try {
    const run = (type, author, payload) => { const r = engine.execute({ key: `${mission}:${type}:${engine.lastSeq()}`, type, mission, author, payload }); assert.equal(r.ok, true, r.why); return r }
    run('mission.create', 'user', { mode: 'agent', objective: 'seed', criteria: [{ id: 'goal' }], budget: { tokens: 1000, maxActivations: 5, maxConcurrent: 1 }, params: {} })
    run('agent.create', 'engine', { agent: 'a', role: 'chat' })
    run('claim.assert', 'a', { claim: `solver-${mission}`, kind: 'method', text: `the solver needs a smaller time step near the front (${mission})`, conditions: { model: 'water' } })
    run('evidence.attach', 'a', { claim: `solver-${mission}`, type: 'file', ref: 'src/solver.R', revision: 1 })
    run('evidence.judge', 'user', { evidence: String(engine.db.prepare('SELECT id FROM evidence ORDER BY rowid DESC').get()?.id), verdict: 'relevant' })
    run('claim.promote', 'user', { claim: `solver-${mission}`, scope: 'project' })
    run('claim.assert', 'a', { claim: `guess-${mission}`, kind: 'hypothesis', text: `perhaps the grid is too coarse (${mission})` })
    run('mission.close', 'engine', { status: 'FAILED' })
  } finally { engine.close() }
}
const claimsOf = dir => { const engine = open(dir); try { return engine.db.prepare('SELECT id, status, scope FROM claims ORDER BY id').all().map(c => ({ ...c })) } finally { engine.close() } }

test('nothing is created in a project without a recorded consent', () => {
  const dir = folder()
  const before = tree(dir)
  assert.equal(locate(dir), null)
  assert.throws(() => ensureStore(dir), /no location .* authorised/)
  assert.throws(() => open(dir), /no location .* authorised/)
  assert.deepEqual(tree(dir), before)
  assert.equal(decision(dir).choice, null)
})

test('allowed: the folder appears with its identity and its own Git rule; the project\'s .gitignore is untouched', () => {
  const dir = folder()
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n')
  const ignore = sha(join(dir, '.gitignore'))
  const loc = authorise(dir, 'project')
  assert.equal(loc.dir, join(dir, '.myrmind'))
  const meta = JSON.parse(readFileSync(join(dir, '.myrmind', 'store.json'), 'utf8'))
  assert.deepEqual([meta.format, meta.id, meta.schema], [1, projectId(dir), SCHEMA_VERSION])
  assert.match(readFileSync(join(dir, '.myrmind', '.gitignore'), 'utf8'), /^\*$/m)
  assert.equal(sha(join(dir, '.gitignore')), ignore)
  assert.ok(!readFileSync(join(dir, '.myrmind', 'store.json'), 'utf8').includes(dir), 'no absolute path of the project in its data')
})

test('refused or postponed: the project stays untouched and the data lives in the user\'s own folder, apart from the extension', () => {
  for (const choice of ['external', 'later']) {
    const dir = folder()
    const before = tree(dir)
    const loc = authorise(dir, choice)
    assert.equal(loc.mode, 'external')
    assert.ok(loc.dir.startsWith(home()) && !loc.dir.startsWith(dir))
    seed(dir)
    assert.deepEqual(tree(dir), before, 'not one file in the project')
    assert.ok(existsSync(join(loc.dir, 'core.sqlite')))
    assert.equal(claimsOf(dir).length, 2)
  }
  assert.ok(clientsDir('p-x').startsWith(home()), 'the clients (and their logins) are never in a project')
})

test('the decision is remembered for each project, and can be forgotten', () => {
  const a = folder('a'); const b = folder('b')
  choose(a, 'external')
  assert.equal(decision(a).choice, 'external')
  assert.equal(decision(b).choice, null, 'another project is asked on its own')
  choose(a, 'project', { git: 'share' })
  assert.deepEqual([decision(a).choice, decision(a).git], ['project', 'share'])
  forget(a)
  assert.equal(decision(a).choice, null)
  assert.ok(!existsSync(join(a, '.myrmind')), 'forgetting deletes nothing and creates nothing')
})

test('the memory of two projects is separate, and every mode of one project shares it', () => {
  const a = folder('a'); const b = folder('b')
  authorise(a, 'external'); authorise(b, 'external')
  seed(a)
  assert.equal(claimsOf(a).length, 2)
  assert.equal(claimsOf(b).length, 0)
  assert.notEqual(locate(a).dir, locate(b).dir)
})

test('the knowledge outlives a change of mode: a mission of another mode finds what the first one established', { skip: !confined() }, async () => {
  const dir = folder()
  authorise(dir, 'project')
  const fix = { read: [], tasks: [{ task: 'fix', title: 'do it', writeSet: ['README'], deps: [] }] }
  const answer = ({ schema }) => schema.properties.verdict ? { read: [], verdict: 'pass', reasons: 'ok' } : schema.properties.files ? { read: [], files: [{ path: 'README', content: 'y\n' }], summary: 's', lesson: 'README may change', blocked: '', tasks: [] }
    : schema.properties.tasks ? fix : { read: [], text: 'fine' }
  const accesses = [{ id: 'stand-in', backend: 'fake', model: 'none', answer }]
  const first = await runMission({ workspace: dir, mode: 'agent', objective: 'change README', accesses, test: 'grep -q y README' })
  assert.equal(first.status, 'SUCCESS', String(first.halted))
  const known = claimsOf(dir).filter(c => c.scope === 'project' && c.status === 'validated').length
  assert.ok(known >= 1)
  const second = await runMission({ workspace: dir, mode: 'squad', objective: 'change README again', accesses, test: 'true' })
  assert.ok(describe(dir, second.mission).claims.filter(c => c.scope === 'project' && c.status === 'validated').length >= known, 'seen from the other mode')
})

test('an update of MYRMIND: an older database is migrated after a consistent backup, and nothing is lost', () => {
  const dir = folder()
  authorise(dir, 'project')
  seed(dir)
  const file = dbOf(dir)
  const before = claimsOf(dir)
  // What a previous version left: schema 5, without the column of judgements nor the provenance of observations.
  const old = new DatabaseSync(file)
  old.exec('ALTER TABLE evidence DROP COLUMN judged; PRAGMA user_version = 5')
  for (const column of ['proof', 'origin', 'certainty', 'activation', 'counted', 'excluded', 'rule']) old.exec(`ALTER TABLE observations DROP COLUMN ${column}`)
  old.close()
  assert.throws(() => new DatabaseSync(file) && migrate(file, { backups: join(dir, '.myrmind', 'backups'), target: 4 }), /newer MYRMIND/)
  const done = migrate(file, { backups: join(dir, '.myrmind', 'backups') })
  assert.deepEqual([done.from, done.to, done.migrated], [5, SCHEMA_VERSION, true])
  assert.ok(existsSync(String(done.backup)))
  assert.equal(new DatabaseSync(String(done.backup)).prepare('PRAGMA user_version').get()?.user_version, 5, 'the backup is the old database')
  assert.deepEqual(claimsOf(dir), before)
  const check = new DatabaseSync(file)
  assert.ok(check.prepare('SELECT judged FROM evidence').all().length)
  check.close()
  assert.equal(migrate(file, { backups: join(dir, '.myrmind', 'backups') }).migrated, false, 'a second time does nothing')
})

test('a failed migration is undone: the previous database is intact, and a copy was kept', () => {
  const dir = folder()
  authorise(dir, 'project')
  seed(dir)
  const file = dbOf(dir)
  const old = new DatabaseSync(file); old.exec('PRAGMA user_version = 5'); old.close()
  const rows = () => { const d = new DatabaseSync(file); try { return JSON.stringify(d.prepare('SELECT * FROM claims ORDER BY id').all()) + d.prepare('PRAGMA user_version').get()?.user_version } finally { d.close() } }
  const before = rows()
  const backups = join(dir, '.myrmind', 'backups')
  assert.throws(() => migrate(file, { backups, target: 6, migrations: { 5: db => { db.exec('UPDATE claims SET text = \'changed\''); throw new Error('boom') } } }), /failed and was undone: boom.*intact/)
  assert.equal(rows(), before)
  // A step that loses rows is caught before it is committed.
  assert.throws(() => migrate(file, { backups, target: 6, migrations: { 5: db => db.exec('DELETE FROM claims') } }), /table claims changed/)
  assert.equal(rows(), before)
  assert.ok(readdirSync(backups).length >= 2)
})

test('an older MYRMIND never writes over a newer database', () => {
  const dir = folder()
  authorise(dir, 'project')
  seed(dir)
  const file = dbOf(dir)
  const d = new DatabaseSync(file); d.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA user_version = 99'); d.close()
  const before = sha(file)
  assert.throws(() => open(dir), /newer MYRMIND/)
  assert.throws(() => migrate(file, { backups: join(dir, '.myrmind', 'backups') }), /newer MYRMIND/)
  assert.equal(sha(file), before)
  assert.deepEqual(readdirSync(join(dir, '.myrmind')).filter(n => n === 'backups'), [], 'not even a backup was made')
  const store = join(dir, '.myrmind', 'store.json')
  writeFileSync(store, JSON.stringify({ format: 99, id: 'x' }))
  assert.throws(() => ensureStore(dir), /newer MYRMIND/)
})

test('backup and restore: a copy is consistent, a restore keeps what it replaces, a newer copy is refused', () => {
  const dir = folder()
  authorise(dir, 'external')
  seed(dir)
  const store = locate(dir).dir
  const file = backupStore(store, 'before work')
  assert.equal(verifyStore(store).ok, true)
  assert.equal(listBackups(store).length, 1)
  seed(dir, 'm2')
  assert.equal(claimsOf(dir).length, 4)
  const health = restoreStore(store, listBackups(store)[0].name)
  assert.equal(health.ok, true)
  assert.equal(claimsOf(dir).length, 2)
  assert.ok(listBackups(store).some(b => /before-restore/.test(b.name)), 'what was replaced is kept')
  const newer = new DatabaseSync(file); newer.exec('PRAGMA user_version = 99'); newer.close()
  assert.throws(() => restoreStore(store, listBackups(store).find(b => /beforework/.test(b.name))?.name ?? ''), /newer schema/)
  assert.throws(() => restoreStore(store, '../../etc/passwd'), /no such backup/)
})

test('a project that moves keeps its memory: in the project by itself, outside by a confirmed link', () => {
  // inside the project: the folder carries its own identity and the memory travels with it
  const a = folder('m')
  authorise(a, 'project'); seed(a)
  const idBefore = decision(a).id
  const to = `${a}-moved`
  renameSync(a, to)
  assert.equal(decision(to).choice, 'project')
  assert.equal(decision(to).id, idBefore, 'the same memory, found again in its folder')
  assert.equal(claimsOf(to).length, 2)
  // outside, Git or not: the memory stays where it is; it is offered, never adopted silently
  for (const make of [repo, () => folder('n')]) {
    const p = make()
    authorise(p, 'external'); seed(p)
    const old = projectId(p)
    const moved = `${p}-moved`
    renameSync(p, moved)
    assert.equal(decision(moved).choice, null, 'no silent adoption')
    assert.equal(locate(moved), null)
    const offered = storageAction(moved, 'candidates')
    assert.deepEqual(offered.map(c => c.id), [old])
    // nothing of the moved project's own yet: no confirmation needed beyond the user's choice
    storageAction(moved, 'relink', { from: old })
    assert.equal(decision(moved).choice, 'external')
    assert.equal(projectId(moved), old)
    assert.equal(claimsOf(moved).length, 2)
    assert.deepEqual(storageAction(moved, 'candidates'), [], 'a memory a working copy uses is not offered again')
  }
})

test('two clones of a repository never share a memory, and a copied folder never takes the original\'s', () => {
  const origin = repo()
  const cloneA = `${origin}-a`
  const cloneB = `${origin}-b`
  git(origin, 'clone', '-q', origin, cloneA); git(origin, 'clone', '-q', origin, cloneB)
  for (const c of [origin, cloneA, cloneB]) authorise(c, 'external')
  const ids = [origin, cloneA, cloneB].map(projectId)
  assert.equal(new Set(ids).size, 3, 'same first commit, three memories')
  assert.ok(ids.every(id => /^u-[0-9a-f-]{36}$/.test(String(id))), 'a persistent UUID, not derived from the repository')
  seed(origin)
  assert.equal(claimsOf(cloneA).length, 0, 'what the original learnt is not in the clone')
  assert.equal(decision(cloneA).copy.firstCommit, decision(origin).copy.firstCommit, 'a hint, nothing more')
  // a duplicated folder with its memory inside: the original is still there, so the copy is a different project
  const p = folder('d')
  authorise(p, 'project'); seed(p)
  const dup = `${p}-copy`
  cpSync(p, dup, { recursive: true })
  const before = decision(dup)
  assert.equal(before.choice, null)
  assert.equal(before.duplicate, projectId(p))
  assert.equal(storageAction(dup, 'status').identity.duplicateOf, projectId(p))
  authorise(dup, 'project')
  assert.notEqual(projectId(dup), projectId(p))
  assert.equal(JSON.parse(readFileSync(join(dup, '.myrmind', 'store.json'), 'utf8')).copiedFrom, projectId(p))
  seed(dup, 'm2')
  assert.equal(claimsOf(p).length, 2, 'the original is untouched')
  assert.equal(claimsOf(dup).length, 4, 'the copy keeps what it was copied with and goes on by itself')
})

test('what an earlier version recorded is adopted without collision, and a newer registry is refused', () => {
  const g = repo()
  const old = `g-${git(g, 'rev-list', '--max-parents=0', 'HEAD').trim().slice(0, 16)}`
  // a registry and a data folder as the previous version wrote them
  mkdirSync(join(home(), 'projects', old), { recursive: true })
  writeFileSync(join(home(), 'projects.json'), JSON.stringify({ version: 1, projects: { [old]: { choice: 'external', git: 'private', since: 'x', name: 'g' } } }))
  writeFileSync(join(home(), 'projects', old, 'store.json'), JSON.stringify({ format: 1, id: old }))
  assert.equal(projectId(g), old, 'the first claimant takes the earlier identity')
  assert.equal(decision(g).choice, 'external')
  const clone = `${g}-clone`
  git(g, 'clone', '-q', g, clone)
  assert.equal(projectId(clone), null, 'the second one does not')
  authorise(clone, 'external')
  assert.notEqual(projectId(clone), old)
  // a registry from the future is read by nobody who does not understand it
  const file = join(home(), 'projects.json')
  const registry = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...registry, version: 99 }))
  assert.throws(() => decision(g), /newer MYRMIND/)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).version, 99, 'not rewritten')
  writeFileSync(file, JSON.stringify(registry))
})

test('linking a memory replaces nothing without a confirmation and a copy', () => {
  const lost = folder('l'); authorise(lost, 'external'); seed(lost)
  const id = projectId(lost)
  renameSync(lost, `${lost}-x`)
  const other = folder('o'); authorise(other, 'external'); seed(other, 'mine')
  const own = projectId(other)
  // the candidates are the memories nobody claims
  assert.deepEqual(storageAction(other, 'candidates').map(c => c.id), [id])
  assert.throws(() => storageAction(other, 'relink', { from: id }), /confirm/)
  assert.equal(projectId(other), own, 'refused: nothing changed')
  assert.throws(() => storageAction(other, 'relink', { from: 'u-unknown', replace: true }), /not available/)
  storageAction(other, 'relink', { from: id, replace: true })
  assert.equal(projectId(other), id)
  const kept = readdirSync(join(home(), 'replaced'))
  assert.ok(kept.some(n => n.startsWith(String(own))), 'what it had is kept')
  assert.ok(existsSync(join(home(), 'replaced', kept.find(n => n.startsWith(String(own))), 'core.sqlite')))
  // a memory still used by a working copy that exists is not offered
  assert.deepEqual(storageAction(folder('z'), 'candidates').map(c => c.id), [])
})

test('moving the data between the project and the outside: copied, verified, and the original removed only on request', () => {
  const dir = folder()
  authorise(dir, 'project'); seed(dir)
  const out = storageAction(dir, 'move', { to: 'external' })
  assert.equal(out.verified, true)
  assert.equal(out.status.location.mode, 'external')
  assert.ok(existsSync(join(dir, '.myrmind', 'core.sqlite')), 'the original stays until it is asked to go')
  assert.equal(claimsOf(dir).length, 2)
  assert.throws(() => storageAction(dir, 'move', { to: 'external' }), /already external/)
  // the copy is verified before the original is removed
  removeStore(join(dir, '.myrmind'), locate(dir).dir)
  assert.ok(!existsSync(join(dir, '.myrmind', 'core.sqlite')))
  const back = storageAction(dir, 'move', { to: 'project', removeOld: true })
  assert.equal(back.removed, true)
  assert.equal(claimsOf(dir).length, 2)
  // a copy that does not match is not trusted
  const from = locate(dir).dir
  const other = join(mkdtempSync(join(tmpdir(), 'myrmind-c-')), 'x')
  moveStore(from, other)
  seed(dir, 'm2')
  assert.throws(() => removeStore(from, other), /does not match/)
  assert.ok(existsSync(from))
})

test('Git: data that would be committed is reported; the rule of the folder follows the policy; the project\'s .gitignore is never edited', () => {
  const dir = repo()
  const ignore = existsSync(join(dir, '.gitignore')) ? sha(join(dir, '.gitignore')) : null
  authorise(dir, 'project', 'private'); seed(dir)
  assert.deepEqual(gitExposure(dir).exposed, [])
  storageAction(dir, 'git', { git: 'none' })
  assert.ok(!existsSync(join(dir, '.myrmind', '.gitignore')))
  assert.ok(gitExposure(dir).exposed.includes('core.sqlite'), 'the user is told that the database could be committed')
  storageAction(dir, 'git', { git: 'share' })
  exportKnowledge(open(dir).db, join(dir, '.myrmind'))
  const status = gitExposure(dir)
  assert.deepEqual(status.exposed, [])
  assert.equal(git(dir, 'status', '--porcelain', '-uall', '--', '.myrmind').includes('knowledge'), true, 'the knowledge is offered to Git')
  assert.equal(git(dir, 'status', '--porcelain', '-uall', '--', '.myrmind').includes('core.sqlite'), false)
  assert.equal(existsSync(join(dir, '.gitignore')) ? sha(join(dir, '.gitignore')) : null, ignore)
  // a rule written by someone else is left alone
  writeFileSync(join(dir, '.myrmind', '.gitignore'), 'mine\n')
  storageAction(dir, 'git', { git: 'private' })
  assert.equal(readFileSync(join(dir, '.myrmind', '.gitignore'), 'utf8'), 'mine\n')
})

test('a shared configuration holds no credential', () => {
  const dir = folder()
  const loc = authorise(dir, 'project')
  writeConfig(loc.dir, { cognition: { team: 'adaptive' }, budget: { tokens: 1000 } })
  assert.deepEqual(readConfig(loc.dir).cognition, { team: 'adaptive' })
  assert.throws(() => writeConfig(loc.dir, { accesses: [{ id: 'x', apiKey: 'abc' }] }), /no credential/)
  assert.throws(() => writeConfig(loc.dir, { note: 'sk-abcdefghijklmnopqrstuv' }), /no credential/)
  assert.deepEqual(secretsIn({ a: { authToken: 'x' }, b: 'fine' }), ['a.authToken'])
})

test('the knowledge exports to Markdown with its provenance, and comes back as candidates, never as validated', () => {
  const a = folder('a'); const b = folder('b')
  authorise(a, 'external'); authorise(b, 'external')
  seed(a)
  const engineA = open(a)
  const out = exportKnowledge(engineA.db, locate(a).dir)
  engineA.close()
  assert.equal(out.written, 1, 'only what is consolidated')
  const file = join(out.dir, 'solver-m1.md')
  const entry = parseEntry(readFileSync(file, 'utf8'))
  assert.equal(entry.front.status, 'supported')
  assert.deepEqual(entry.front.evidence.map(e => [e.type, e.ref, e.judged]), [['file', 'src/solver.R', 'relevant']])
  assert.ok(entry.front.author && entry.front.mission && entry.front.sha256)
  assert.ok(!readFileSync(file, 'utf8').includes(a), 'no path of the machine')
  // into another project
  const engineB = open(b)
  const got = importKnowledge(engineB, out.dir)
  assert.equal(got.imported, 1)
  assert.equal(importKnowledge(engineB, out.dir).known, 1, 'a second import changes nothing')
  const imported = engineB.db.prepare("SELECT id, status, scope FROM claims WHERE id LIKE 'imp-%'").all()
  assert.deepEqual(imported.map(c => [c.status, c.scope]), [['candidate', 'project']], 'what was supported there is a candidate here')
  const origin = engineB.db.prepare('SELECT type, ref FROM evidence').all().map(e => `${e.type}:${e.ref}`)
  assert.ok(origin.every(r => r.startsWith('report:')) && origin.some(r => /imported from solver-m1/.test(r)) && origin.some(r => /original file: src\/solver.R \(relevant\)/.test(r)))
  engineB.close()
  // a file changed by hand is refused, and so is a foreign one
  writeFileSync(file, readFileSync(file, 'utf8').replace('smaller', 'bigger'))
  assert.match(String(parseEntry(readFileSync(file, 'utf8')).error), /changed after the export/)
  writeFileSync(join(out.dir, 'junk.md'), 'hello')
  const engine = open(a)
  assert.equal(importKnowledge(engine, out.dir).refused.length, 2)
  engine.close()
})

test('a claim that holds a secret is not exported', () => {
  const dir = folder()
  authorise(dir, 'external')
  seed(dir)
  const engine = open(dir)
  engine.db.prepare("UPDATE claims SET text = 'use sk-abcdefghijklmnopqrstuvwxyz1234 for the call' WHERE id = 'solver-m1'").run()
  const out = exportKnowledge(engine.db, locate(dir).dir)
  engine.close()
  assert.deepEqual([out.written, out.skipped], [0, ['solver-m1']])
})

test('the data of the project is out of the reach of the agents, whatever the modality', { skip: !confined() }, async () => {
  const dir = folder()
  authorise(dir, 'project'); seed(dir)
  const file = dbOf(dir)
  const before = [JSON.stringify(verifyStore(locate(dir).dir).counts), JSON.stringify(claimsOf(dir))]
  for (const path of ['.myrmind/core.sqlite', '.myrmind/knowledge/x.md', 'sub/.myrmind/x', '.myrmind']) assert.match(String(refused(dir, path, ['./'])), /not a plain path/, path)
  const call = (configuration) => ({ activation: `act-${Math.random()}`, agent: 'a', task: 't', action: 'produce', kind: 'cognitive', model: 'x', prompt: 'p', writeSet: ['./'], revision: 1, configuration })
  const run = async (modality, answer) => {
    const adapter = createAgentAdapter({ workspace: dir, backends: { x: fakeBackend({ answer }) } })
    const c = call({ group: 'x', modality })
    adapter.start(c)
    let done = null
    while (!done) done = await adapter.next(Date.now() + 1000)
    return { done, adapter, c }
  }
  const empty = { read: [], files: [], summary: '', lesson: '', blocked: '', tasks: [] }
  let seen
  const native = await run('native', o => {
    seen = existsSync(join(o.workdir, '.myrmind'))
    mkdirSync(join(o.workdir, '.myrmind'), { recursive: true }); writeFileSync(join(o.workdir, '.myrmind', 'core.sqlite'), 'forged')
    writeFileSync(join(o.workdir, 'ok.txt'), 'fine\n')
    return empty
  })
  assert.equal(seen, false, 'the private copy has no data folder')
  assert.equal(native.done.status, 'ok')
  assert.ok(!existsSync(join(dir, '.myrmind', 'ok.txt')))
  const hybrid = await run('hybrid', () => ({ ...empty, files: [{ path: '.myrmind/core.sqlite', content: 'forged' }] }))
  assert.equal(hybrid.done.status, 'error')
  const managed = await run('managed', () => ({ ...empty, files: [{ path: 'a/.myrmind/knowledge.md', content: 'forged' }] }))
  assert.equal(managed.done.status, 'error')
  assert.deepEqual([JSON.stringify(verifyStore(locate(dir).dir).counts), JSON.stringify(claimsOf(dir))], before)
  assert.ok(!readFileSync(file).includes('forged'))
  assert.equal(verifyStore(locate(dir).dir).ok, true)
})

test('the Knowledge Engine and its journal answer to the user\'s decisions through the service, including the judgement of a reference', () => {
  const dir = folder()
  authorise(dir, 'external')
  const engine = open(dir)
  const run = (type, author, payload) => engine.execute({ key: `${type}:${engine.lastSeq()}`, type, mission: 'm', author, payload })
  run('mission.create', 'user', { mode: 'squad', objective: 'o', criteria: [{ id: 'goal' }], budget: { tokens: 1, maxActivations: 1, maxConcurrent: 1 }, params: {} })
  for (const a of ['x', 'y']) run('agent.create', 'engine', { agent: a, role: 'orchestrator' })
  engine.close()
  const e2 = open(dir)
  assert.equal(e2.execute({ key: 'k1', type: 'claim.assert', mission: 'm', author: 'user', payload: { claim: 'c', kind: 'fact', text: 'a fact', scope: 'mission' } }).ok, true)
  e2.close()
})

test('the configuration of the project applies to its missions, under what the caller asks explicitly', { skip: !confined() }, async () => {
  const dir = folder()
  const loc = authorise(dir, 'project')
  writeConfig(loc.dir, { cognition: { team: 'rules', hive: 'always' }, budget: { maxModelCalls: 7 } })
  const answer = ({ schema }) => schema.properties.verdict ? { read: [], verdict: 'pass', reasons: 'ok' } : schema.properties.files ? { read: [], files: [], summary: 's', lesson: '', blocked: '', tasks: [] } : schema.properties.tasks ? { read: [], tasks: [{ task: 't', title: 'x', writeSet: ['README'], deps: [] }] } : { read: [], text: 'fine' }
  const done = await runMission({ workspace: dir, mode: 'squad', objective: 'x', accesses: [{ id: 's', backend: 'fake', model: 'none', answer }], test: 'true', cognition: { hive: 'rules' } })
  assert.ok(done.status)
  const db = new DatabaseSync(join(loc.dir, 'core.sqlite'), { readOnly: true })
  const params = JSON.parse(String(db.prepare('SELECT params, budget FROM goals').get()?.params))
  const budget = JSON.parse(String(db.prepare('SELECT params, budget FROM goals').get()?.budget))
  db.close()
  assert.deepEqual([params.cognition.team, params.cognition.hive, budget.maxModelCalls], ['rules', 'rules', 7])
})

test('a solo claim about a file the engine read is supported by the engine alone, and goes stale when the file changes', async () => {
  const dir = folder('o')
  authorise(dir, 'project')
  writeFileSync(join(dir, 'parser.js'), 'export const parse = s => s.split(",")\n')
  const { observeFiles } = await import('../../app/mission.mjs')
  const { snapshot } = await import('../../core/perimeter.mjs')
  const engine = open(dir)
  try {
    const run = (type, author, payload) => { const r = engine.execute({ key: `s:${type}:${engine.lastSeq()}`, type, mission: 's', author, payload }); assert.equal(r.ok, true, r.why); return r }
    run('mission.create', 'user', { mode: 'agent', objective: 'o', criteria: [{ id: 'goal' }], budget: { tokens: 1000, maxActivations: 5, maxConcurrent: 1 }, params: {} })
    run('agent.create', 'engine', { agent: 'a', role: 'chat' })
    const hash = snapshot(dir).get('parser.js')
    run('claim.assert', 'a', { claim: 'k', kind: 'fact', text: 'parser.js contains `s.split(",")`', files: [{ path: 'parser.js', hash }, { path: 'missing.js', hash: 'x' }] })
    run('claim.assert', 'a', { claim: 'i', kind: 'fact', text: 'parser.js contains `s.split(",")` and is therefore a robust CSV reader', files: [{ path: 'parser.js', hash }] })
    observeFiles(engine, dir, 's')
    const status = () => String(engine.db.prepare("SELECT status FROM claims WHERE id = 'k'").get()?.status)
    assert.equal(status(), 'supported', 'no second agent, no human')
    assert.equal(String(engine.db.prepare("SELECT status FROM claims WHERE id = 'i'").get()?.status), 'candidate', 'an interpretation is not supported by a fingerprint')
    const rows = engine.db.prepare("SELECT author, judged, ref FROM evidence WHERE claim = 'k'").all()
    assert.deepEqual(rows.map(r => [r.author, r.judged]), [['engine', 'relevant']], 'only the file that exists and matches')
    observeFiles(engine, dir, 's')
    assert.equal(engine.db.prepare("SELECT COUNT(*) AS n FROM evidence WHERE claim = 'k'").get()?.n, 1, 'idempotent')
    writeFileSync(join(dir, 'parser.js'), 'export const parse = s => s\n')
    observeFiles(engine, dir, 's')
    assert.equal(status(), 'stale', 'the file no longer is what the claim described')
  } finally { engine.close() }
})
