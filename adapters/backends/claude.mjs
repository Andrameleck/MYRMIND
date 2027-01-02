// The official Claude Code client, unmodified, on the user's own subscription (../claude-access.mjs, #61). Built from its
// documented options and tested with a stand-in only: no real call has verified it yet.
// Managed only: no tool at all. The client runs in our sandbox with its login folder (CLAUDE_CONFIG_DIR) bound in, so it
// alone reads and renews its login; MYRMIND neither opens, copies nor stores it. The sessions of an agent stay in the
// project's client home, mounted over the `projects` folder of the login folder.
import { existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { assertClaudeModality, claudeAccess, claudeLoginProblem } from '../claude-access.mjs'
import { homedir, tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import { clientArgs, run, confined } from '../sandbox.mjs'
import { proxy } from '../provider.mjs'
import { isLimit } from './limit.mjs'

const HOSTS = ['api.anthropic.com:443', 'platform.claude.com:443', 'claude.ai:443']

const clientFile = () => (process.env.PATH ?? '').split(':').map(d => join(d, 'claude')).find(existsSync) ?? null
const everyday = dir => { try { return realpathSync(dir) === realpathSync(join(homedir(), '.claude')) } catch { return false } }
/** A client may have left something else where a folder was: nothing is mounted through a link. */
const ownFolder = path => {
  let found = null
  try { found = lstatSync(path) } catch {}
  if (found && !found.isDirectory()) throw new Error(`claude: ${path} is not a folder; it is left as it is`)
  mkdirSync(path, { recursive: true, mode: 0o700 })
  return path
}

/** Why no call can be made on this machine, or null. */
export const claudeUnavailable = () => !confined() ? 'claude: this access needs the Linux sandbox (bubblewrap)' : !clientFile() ? 'claude: Claude Code is not installed or not on the PATH' : null

/** The arguments of one call, for the tests. */
export function claudeArgs({ model, effort, schema, session }) {
  const sessions = session?.resume && session.provider ? ['--resume', session.provider] : session ? ['--session-id', session.provider ?? randomUUID()] : ['--no-session-persistence']
  return ['-p', '--output-format', 'json', '--tools', '', '--safe-mode', '--strict-mcp-config', '--setting-sources', '', ...sessions,
    '--model', model, ...(effort ? ['--effort', effort] : []), '--json-schema', JSON.stringify(schema)]
}

/** @param {{model: string, effort?: string, loginDir: string, allowEveryday?: boolean, allowBilled?: boolean, binary?: string, homeDir?: string, test?: {upstream: (socket: string) => Promise<{close(): void}>}}} config
 *  allowBilled: the person allows calls billed per use, or whose billing is unknown.
 *  loginDir: a CLAUDE_CONFIG_DIR, owned by Claude Code. homeDir: where sessions are kept to be resumed. */
export function claudeBackend({ model, effort, loginDir, allowEveryday = false, allowBilled = false, binary, homeDir, test }) {
  if (!confined()) throw new Error('claude: this access needs the Linux sandbox (bubblewrap)')
  const found = binary ?? clientFile()
  if (!found) throw new Error('claude: Claude Code is not installed or not on the PATH')
  const file = realpathSync(found)
  let told = false
  return {
    resume: !!homeDir,
    /** @param {{prompt: string, schema: any, signal?: AbortSignal, timeoutMs?: number, modality?: string, session?: {resume: boolean, provider?: string}, onWarning?: (text: string) => void}} o */
    async ask({ prompt, schema, signal, timeoutMs = 300000, modality = 'managed', session, onWarning }) {
      assertClaudeModality(modality)
      if (!existsSync(loginDir)) throw new Error(claudeLoginProblem({ loggedIn: false }) ?? '')
      if (!allowEveryday && everyday(loginDir)) throw new Error('claude: the everyday login is not used unless you allow it')
      const kept = homeDir && session
      const home = kept ? homeDir : mkdtempSync(join(tmpdir(), 'myrmind-claude-'))
      const tmp = mkdtempSync(join(tmpdir(), 'myrmind-claude-run-'))
      let provider = null
      try {
        const projects = (ownFolder(join(home, 'config')), ownFolder(join(home, 'config', 'projects')))
        const socket = join(tmp, 'provider.sock')
        provider = test ? await test.upstream(socket) : await proxy(socket, [], HOSTS)
        // The environment of the sandbox is built from nothing; the host's API key is added only as said below.
        /** @type {Record<string, string>} */
        let keys = {}
        const client = (args, input, limit) => run(clientArgs({ home, socket,
          binds: [['--ro-bind', dirname(file), '/opt/client'], ['--bind', realpathSync(loginDir), '/sandbox/claude'], ['--bind', projects, '/sandbox/claude/projects']],
          env: { CLAUDE_CONFIG_DIR: '/sandbox/claude', ...(test ? { ANTHROPIC_BASE_URL: 'http://127.0.0.1:8080' } : {}) },
          command: `/opt/client/${basename(file)}`, args }),
        { input, timeoutMs: limit, env: keys, onStart: kill => signal?.addEventListener('abort', kill) })
        // Asked before every call: the person may have signed in another way since the last one.
        const ask = async () => { try { return JSON.parse((await client(['auth', 'status'], '', 60000)).stdout) } catch { return null } }
        let status = await ask()
        // An API key of the environment is used only when billed use is allowed AND the folder has no sign-in of its own:
        // it never takes the place of a subscription.
        if (status && !status.loggedIn && allowBilled && process.env.ANTHROPIC_API_KEY) { keys = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY }; status = await ask() }
        const problem = claudeLoginProblem(status, allowBilled)
        if (problem) throw new Error(problem)
        const access = claudeAccess(status)
        if (access && access.mode !== 'subscription' && !told) { told = true; onWarning?.(`claude: ${access.text}; you allowed it for this provider`) }
        const started = Date.now()
        const done = await client(claudeArgs({ model, effort, schema, session }), prompt, timeoutMs)
        let answer = null
        try { answer = JSON.parse(done.stdout) } catch {}
        const u = answer?.usage
        const usage = { durationMs: Date.now() - started, source: 'measured', ...(u ? { input: u.input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0,
          cacheWrite: u.cache_creation_input_tokens ?? 0, output: u.output_tokens ?? 0 } : {}) }
        if (done.code !== 0 || !answer || answer.is_error) {
          const said = String(answer?.result ?? (done.timedOut ? 'deadline passed' : `exit ${done.code}`))
          throw Object.assign(new Error(`claude: ${said.slice(0, 200)}`), { usage: u ? usage : null, limit: isLimit(said) })
        }
        return { text: answer.structured_output ? JSON.stringify(answer.structured_output) : answer.result, raw: done.stdout, usage, session: answer.session_id }
      } finally {
        provider?.close()
        rmSync(tmp, { recursive: true, force: true })
        if (!kept) rmSync(home, { recursive: true, force: true })
      }
    },
  }
}
