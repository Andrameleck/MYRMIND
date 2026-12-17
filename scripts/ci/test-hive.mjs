// The swarm with scripted agents: real hive tools, no model.
import assert from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

Object.assign(process.env, { HIVE_WAIT_S: '1', HIVE_GRACE_S: '1', HIVE_BUDGET: '1000', HARNESS_EVENTS: '' })
delete process.env.FORUM_CANNOT_RUN
delete process.env.HARNESS_FULL
const { hiveTools } = await import('../../forum/hive.mjs')
const { locked } = await import('../../forum/lock.mjs')

const cwd = mkdtempSync(join(tmpdir(), 'hive-'))
const dir = join(cwd, '.forum')
process.env.MYRMIND_STORE = join(cwd, '.myrmind')
mkdirSync(join(cwd, '.myrmind', 'wiki', 'c1'), { recursive: true })
writeFileSync(join(cwd, '.myrmind', 'current'), '.myrmind/wiki/c1\n')
const tools = who => hiveTools({ dir, agent: who, locked })
const call = (t, name, args) => Promise.resolve().then(() => t[name][2](args))
const queen = tools('orchestrator'), ant = tools('claude')
const create = async (needs, extra = {}) => /opened thread (\S+)/.exec(await call(queen, 'hive_create', { title: 't', goal: 'g', done_when: 'd', needs, ...extra }))[1]
const state = id => JSON.parse(readFileSync(join(cwd, '.myrmind', 'scratch', id, 'hive.json'), 'utf8'))
const need = (id, n) => state(id).tasks.find(t => t.id === n)
const build = (title, file, over = {}) => ({ title, caste: 'builder', files: [file], criteria: ['works'], ...over })

// Cascade: a delivery raises a check, a rejection raises a repair, the repair is checked again.
let id = await create([build('a', 'a.js')])
const bob = { hive: id, as: 'bob' }, vic = { hive: id, as: 'vic' }
assert.match(await call(ant, 'hive_next', { ...bob, caste: 'builder', model: 'x-haiku' }), /build-1/)
assert.match(await call(ant, 'hive_take', { ...bob, need: 'build-1' }), /NEED build-1 \[builder\]/)
await assert.rejects(call(ant, 'hive_done', { ...bob, need: 'build-1', summary: 's', needs: Array(4).fill(build('n', 'n.js')) }), /at most 3/)
writeFileSync(join(cwd, 'a.js'), '1')
await call(ant, 'hive_done', { ...bob, need: 'build-1', summary: 'wrote a', needs: [build('b', 'b.js', { after: ['build-1'] })] })
// The author never checks its own work, and what is built on it waits for the check.
assert.match(await call(ant, 'hive_next', bob), /^WAIT/)
assert.match(await call(ant, 'hive_next', { ...vic, caste: 'verifier', model: 'x-haiku' }), /verify-1/)
await call(ant, 'hive_take', { ...vic, need: 'verify-1' })
await assert.rejects(call(ant, 'hive_check', { ...vic, need: 'verify-1', verdict: 'pass', evidence: 'ok' }), /needs "ran"/)
const probes = ['"" -> ""', '1 -> throws', 'é -> e', 'ß -> ss', 'a b -> a-b']
await assert.rejects(call(ant, 'hive_check', { ...vic, need: 'verify-1', verdict: 'pass', evidence: 'ok', ran: 'node --test', probes: probes.slice(1) }), /needs "probes"/)
await call(ant, 'hive_check', { ...vic, need: 'verify-1', verdict: 'fail', evidence: 'empty input crashes' })
assert.equal(need(id, 'repair-1').of, 'build-1')
assert.match(readFileSync(join(cwd, '.myrmind/wiki/c1', `hive-${id.slice(11)}-build-1.md`), 'utf8'), /Unconfirmed/)
// A builder with nothing of its caste changes role.
assert.match(await call(ant, 'hive_next', bob), /Nothing for a builder[\s\S]*repair-1/)
await call(ant, 'hive_take', { ...bob, need: 'repair-1' })
await call(ant, 'hive_done', { ...bob, need: 'repair-1', summary: 'fixed' })
await call(ant, 'hive_next', vic)
await call(ant, 'hive_take', { ...vic, need: 'verify-2' })
await call(ant, 'hive_check', { ...vic, need: 'verify-2', verdict: 'pass', evidence: '3 pass', ran: 'node --test', probes })
assert.equal(need(id, 'build-1').status, 'done')
assert.equal(need(id, 'build-2').status, 'open')
assert.match(readFileSync(join(cwd, '.myrmind/wiki/c1', `hive-${id.slice(11)}-build-1.md`), 'utf8'), /Confirmed by vic/)

// Two failures call for a stronger model.
await call(ant, 'hive_next', bob)
await call(ant, 'hive_take', { ...bob, need: 'build-2' })
await call(ant, 'hive_done', { ...bob, need: 'build-2', summary: 'b' })
for (const [check, repair] of [['verify-3', 'repair-2'], ['verify-4', 'repair-3']]) {
  await call(ant, 'hive_next', vic)
  await call(ant, 'hive_take', { ...vic, need: check })
  await call(ant, 'hive_check', { ...vic, need: check, verdict: 'fail', evidence: 'still wrong' })
  if (repair === 'repair-2') {
    await call(ant, 'hive_next', bob)
    await call(ant, 'hive_take', { ...bob, need: repair })
    await call(ant, 'hive_done', { ...bob, need: repair, summary: 'again' })
  }
}
assert.equal(need(id, 'repair-3').level, 'medium')
await assert.rejects(call(ant, 'hive_take', { ...bob, need: 'repair-3' }), /not open to you/)
await new Promise(r => setTimeout(r, 1100))
assert.match(await call(queen, 'hive_watch', { hive: id }), /LAUNCH one more agent with a medium model, caste repairer/)

// Evaporation: what an agent raised and others keep leaving aside goes away.
id = await create([{ title: 'look', caste: 'explorer' }, build('k1', 'k1.js'), build('k2', 'k2.js'), build('k3', 'k3.js')])
const eve = { hive: id, as: 'eve' }, max = { hive: id, as: 'max' }
await call(ant, 'hive_next', { ...eve, caste: 'explorer' })
await call(ant, 'hive_take', { ...eve, need: 'explore-1' })
await call(ant, 'hive_done', { ...eve, need: 'explore-1', summary: 'found', needs: [{ title: 'nice to have', caste: 'explorer' }] })
for (const k of ['build-1', 'build-2', 'build-3']) {
  // The explorer's idea is offered to a builder who has nothing left of its own only: offer it by hand.
  const s = state(id); s.agents.max = { seen: 0, tier: 1, last: Date.now(), offered: ['explore-2', k] }; writeFileSync(join(cwd, '.myrmind', 'scratch', id, 'hive.json'), JSON.stringify(s))
  await call(ant, 'hive_take', { ...max, need: k })
  await call(ant, 'hive_done', { ...max, need: k, summary: 'ok' })
}
assert.equal(need(id, 'explore-2').status, 'evaporated')

// Budget: past it the swarm waits and the queen decides.
const events = join(cwd, 'events.jsonl')
writeFileSync(events, `${JSON.stringify({ event: 'usage', instance: 'bob', key: 'k', in: 5000 })}\n`)
process.env.HARNESS_EVENTS = events
id = await create([build('c', 'c.js')], { budget: 10 })
assert.match(await call(ant, 'hive_next', { hive: id, as: 'bob', caste: 'builder' }), /build-1/)
assert.equal(state(id).budget, 1000) // the queen cannot go below the floor
assert.match(await call(queen, 'hive_watch', { hive: id }), /^BUDGET/)
assert.match(await call(ant, 'hive_next', { hive: id, as: 'bob' }), /^WAIT/)
await call(queen, 'hive_decide', { hive: id, text: 'stop here', stop: true, close: true })
assert.match(await call(ant, 'hive_next', { hive: id, as: 'bob' }), /^HIVE DONE/)

// With full access the program runs the test itself: a failing delivery costs no verifier.
process.env.HARNESS_FULL = '1'
process.env.HARNESS_EVENTS = ''
id = await create([build('d', 'd.js', { test: 'node -e "process.exit(1)"' })])
await call(ant, 'hive_next', { hive: id, as: 'bob', caste: 'builder' })
await call(ant, 'hive_take', { hive: id, as: 'bob', need: 'build-1' })
assert.match(await call(ant, 'hive_done', { hive: id, as: 'bob', need: 'build-1', summary: 'd' }), /test fails/)
assert.deepEqual(state(id).tasks.map(t => t.kind), ['build', 'repair'])

rmSync(cwd, { recursive: true, force: true })
console.log('PASS hive')
