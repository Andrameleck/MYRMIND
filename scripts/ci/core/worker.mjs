// A separate process for the concurrency and crash tests. It only ever kills itself.
import { createEngine } from '../../../core/engine.mjs'
import { simulate } from '../../../sim/run.mjs'

const [task, path, name, extra] = process.argv.slice(2)
const die = () => process.kill(process.pid, 'SIGKILL')

if (task === 'race') {
  const engine = createEngine({ path })
  await new Promise(r => setTimeout(r, Math.max(0, Number(extra) - Date.now()))) // all start together
  const run = (type, payload) => engine.execute({ key: `${name}:${type}:${payload.task ?? payload.activation}`, type, mission: 'm', author: 'engine', payload })
  const got = []
  for (let i = 1; i <= 6; i++) {
    if (!run('task.lease', { task: `t${i}`, agent: name }).ok) continue
    const started = run('activation.start', { activation: `${name}-t${i}`, agent: name, task: `t${i}`, action: 'produce', model: 'x', estimate: 100 })
    got.push({ task: `t${i}`, started: started.ok, why: started.why })
  }
  process.stdout.write(JSON.stringify(got))
} else if (task === 'crash-commit') {
  // Dies inside the transaction, after the events and projections were written.
  const engine = createEngine({ path, hooks: { beforeCommit: c => { if (c.key === 'doomed') die() } } })
  engine.execute({ key: 'doomed', type: 'agent.create', mission: 'm', author: 'engine', payload: { agent: 'ghost', role: 'peer' } })
} else if (task === 'crash-run') {
  // Dies during a mission, right after the n-th call was recorded or sent.
  let n = 0
  const hook = () => { if (++n === Number(extra)) die() }
  await simulate('hive', { seed: 3 }, { path, faults: { [name]: hook } })
}
