// NOT OFFERED: claudeBackend refuses (../claude-access.mjs, #61). The rest is kept for the day Anthropic approves it.
// The Claude client on a subscription, inside its sandbox. Built from its documented options and tested with a stand-in
// only: no real call has verified it yet.
//   managed: no tool at all. native / hybrid: its tools, in a private copy of the project, inside our sandbox.
import { existsSync, mkdirSync, mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { lend, giveBack } from '../login-loan.mjs'
import { CLAUDE_SUBSCRIPTION_OFFERED, CLAUDE_SUBSCRIPTION_CLOSED } from '../claude-access.mjs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import { clientArgs, run, confined } from '../sandbox.mjs'
import { proxy } from '../provider.mjs'
import { isLimit } from './limit.mjs'

const HOSTS = ['api.anthropic.com:443', 'platform.claude.com:443', 'claude.ai:443']

const lostRenewal = why => `claude: a login renewed by the client was not kept (${why}); the original login is unchanged. Sign in again if calls fail.`

/** The arguments of one call, for the tests. */
export function claudeArgs({ model, effort, modality, schema, session }) {
  const sessions = session?.resume && session.provider ? ['--resume', session.provider] : session ? ['--session-id', session.provider ?? randomUUID()] : ['--no-session-persistence']
  const tools = modality === 'managed' ? ['--tools', ''] : ['--permission-mode', 'bypassPermissions', '--disallowedTools', 'Task,Agent']
  return ['-p', '--output-format', 'json', ...tools, '--safe-mode', '--strict-mcp-config', '--setting-sources', '', ...sessions,
    '--model', model, ...(effort ? ['--effort', effort] : []), '--json-schema', JSON.stringify(schema)]
}

/** @param {{model: string, effort?: string, loginDir: string, binary?: string, homeDir?: string, test?: {upstream: (socket: string) => Promise<{close(): void}>}}} config
 *  loginDir: a CLAUDE_CONFIG_DIR. homeDir: where sessions are kept to be resumed. */
export function claudeBackend({ model, effort, loginDir, binary, homeDir, test }) {
  if (!CLAUDE_SUBSCRIPTION_OFFERED) throw new Error(CLAUDE_SUBSCRIPTION_CLOSED)
  if (!confined()) throw new Error('claude: this access needs the Linux sandbox (bubblewrap)')
  if (!test && !existsSync(join(loginDir, '.credentials.json'))) throw new Error(`claude: no login in ${loginDir}. Run: CLAUDE_CONFIG_DIR=${loginDir} claude auth login`)
  const found = binary ?? (process.env.PATH ?? '').split(':').map(d => join(d, 'claude')).find(existsSync)
  if (!found) throw new Error('claude: client not found on the PATH')
  const file = realpathSync(found)
  return {
    resume: !!homeDir,
    /** @param {{prompt: string, schema: any, signal?: AbortSignal, timeoutMs?: number, modality?: string, workdir?: string, session?: {resume: boolean, provider?: string}, onWarning?: (text: string) => void}} o */
    async ask({ prompt, schema, signal, timeoutMs = 300000, modality = 'managed', workdir, session, onWarning }) {
      const kept = homeDir && session
      const home = kept ? homeDir : mkdtempSync(join(tmpdir(), 'myrmind-claude-'))
      mkdirSync(join(home, 'config'), { recursive: true })
      const tmp = mkdtempSync(join(tmpdir(), 'myrmind-claude-run-'))
      const socket = join(tmp, 'provider.sock')
      const provider = test ? await test.upstream(socket) : await proxy(socket, [], HOSTS)
      const started = Date.now()
      let loan = null
      try {
        // The login is lent for this call only: the client may renew it in its copy, never in the user's own directory, and the
        // copy is taken back in the finally below, so no login stays in the kept sessions (issue #131).
        if (!test) loan = lend(loginDir, join(home, 'config'))
        if (loan?.recovered?.lost) onWarning?.(lostRenewal(loan.recovered.lost))
        // ANTHROPIC_API_KEY is not in the sandbox's environment: the paid API can not be used by mistake.
        const done = await run(clientArgs({ home, socket, workspace: workdir ? { path: workdir, writable: modality === 'native' } : null,
          binds: [['--ro-bind', dirname(file), '/opt/client']], env: { CLAUDE_CONFIG_DIR: '/sandbox/home/config', ...(test ? { ANTHROPIC_BASE_URL: 'http://127.0.0.1:8080' } : {}) },
          command: `/opt/client/${basename(file)}`, args: claudeArgs({ model, effort, modality, schema, session }) }),
        { input: prompt, timeoutMs, onStart: kill => signal?.addEventListener('abort', kill) })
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
        // A renewal that can not be kept is said, never silent; it must not replace the answer or the error of the call.
        try { const back = giveBack(loan); if (back.lost) onWarning?.(lostRenewal(back.lost)) }
        catch (e) { onWarning?.(`claude: the login lent for this call could not be taken back (${/** @type {any} */ (e).code ?? 'error'}); it is retried at the next start`) }
        provider.close()
        rmSync(tmp, { recursive: true, force: true })
        if (!kept) rmSync(home, { recursive: true, force: true })
      }
    },
  }
}
