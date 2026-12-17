// Verifies, without any call to a model, that the adapter the extension uses is ready for its first real validation.
// It reads the state of the machine and the project; it creates nothing and calls nothing.
// Run: NODE_NO_WARNINGS=1 node experiments/extension-adapter/preflight.mjs <project> [codex|claude]
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { decision, locate, clientsDir, projectId } from '../../app/storage.mjs'
import { confined } from '../../adapters/sandbox.mjs'
import { VERIFIED } from '../../adapters/backends/codex.mjs'

const [project, client = 'codex'] = process.argv.slice(2)
if (!project) { console.error('usage: preflight.mjs <project> [codex|claude]'); process.exit(2) }
const run = (cmd, args, env = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 15000 }); return r.error || r.status !== 0 ? `ERROR ${String(r.error ?? r.stderr ?? '').trim().slice(0, 120)}` : `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }
const login = join(homedir(), '.local', 'share', 'myrmind', client === 'codex' ? 'codex-home' : 'claude-config')
const checks = [
  ['sandbox (bubblewrap) works', confined()],
  ['project has an authorised memory', !!locate(project), `${decision(project).choice ?? 'not decided'}`],
  ['client is the verified version', client !== 'codex' || run('codex', ['--version']).includes(VERIFIED), client === 'codex' ? run('codex', ['--version']) : ''],
  ['login of its own exists (never the everyday one)', existsSync(join(login, client === 'codex' ? 'auth.json' : '.credentials.json')) || (client !== 'codex' && existsSync(login)), login],
  ['login answers', client === 'codex' ? /^\s*Logged in/i.test(run('codex', ['login', 'status'], { CODEX_HOME: login })) : /loggedIn|true/i.test(run('claude', ['auth', 'status'], { CLAUDE_CONFIG_DIR: login }))],
  ['client homes are outside the project', !clientsDir(projectId(project) ?? 'undecided').startsWith(`${project}/`)],
]
let ok = true
for (const [name, pass, note] of checks) { ok &&= !!pass; console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`) }
console.log(ok ? '\nReady for the protocol of docs/validation-adaptateur-extension.md (needs your budget validation).' : '\nNot ready.')
process.exit(ok ? 0 : 1)
