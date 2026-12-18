// A SOLO mission that hangs inside its second attempt, so that the test can kill the process there (an interruption, not a pause).
import { runMission } from '../../../app/mission.mjs'
const [, , dir, mission] = process.argv
const CASES = [[2, 3, 5], [0, 0, 0], [-1, 1, 0], [10, 5, 15]]
const sumSh = (mask, n) => `# attempt ${n}\ncase "$1 $2" in\n${CASES.map(([a, b, w], i) => `"${a} ${b}") echo ${mask[i] ? w : 99};;`).join('\n')}\nesac\n`
const checkJs = `const { execSync } = require('node:child_process'); let pass = 0, fail = 0
for (const [a, b, w] of ${JSON.stringify(CASES)}) { let got; try { got = Number(execSync('sh sum.sh ' + a + ' ' + b).toString().trim()) } catch { got = NaN }; if (got === w) pass++; else { fail++; console.log('not ok - case ' + a + ' ' + b) } }
console.log('# pass ' + pass); console.log('# fail ' + fail); process.exit(fail ? 1 : 0)\n`
let n = 0
await runMission({ workspace: dir, mission, mode: 'agent', objective: 'make sum.sh add', approval: 'never', routing: { policy: 'fixed', fixed: 'm1.low' }, modality: 'managed',
  accesses: [{ id: 'm1', backend: 'fake', model: 'm', effort: 'low', modalities: ['managed'], answer: async o => {
    if (!/To change files, give in "files"/.test(o.prompt)) return { read: [], verdict: 'pass', reasons: 'ok', text: 'ok' }
    n++
    if (n === 2) await new Promise(() => {})
    return { read: [], files: [{ path: 'sum.sh', content: sumSh([true, false, false, false], n) }, { path: 'check.js', content: checkJs }], summary: 'done', lesson: '', blocked: '', tasks: [], check: 'node check.js' }
  } }] })
