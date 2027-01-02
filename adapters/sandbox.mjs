// Confinement of the processes MYRMIND starts, enforced by the kernel through bubblewrap (Linux). Nothing of the host is
// visible but the system directories, read-only, and what is bound here by name. No network at all: a client reaches its
// provider through one unix socket, whose other end only accepts the hosts it is given.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const base = ['--unshare-all', '--die-with-parent', '--new-session', '--clearenv', '--ro-bind', '/usr', '/usr',
  '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
  '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', ...['/etc/alternatives', '/etc/R', '/etc/ssl'].filter(existsSync).flatMap(p => ['--ro-bind', p, p])]

export const confined = () => process.platform === 'linux' && existsSync('/usr/bin/bwrap')

/** A project's tests reach their own server by the name `localhost`. In an empty sandbox that name does not resolve (the resolver queries a DNS that
 *  is not there: EAI_AGAIN), which is a fault of the sandbox, not of the project. Two read-only files give it the answer a machine gives, and nothing
 *  else: `localhost` is 127.0.0.1, resolved from the hosts file only. No network is added and no other name resolves. */
export const LOCALHOST_FILES = { hosts: '127.0.0.1 localhost\n', 'nsswitch.conf': 'hosts: files\n' }
let resolverDir = ''
export function resolverFiles() {
  if (!resolverDir || !existsSync(join(resolverDir, 'hosts'))) {
    resolverDir = mkdtempSync(join(tmpdir(), 'myrmind-resolver-'))
    for (const [name, text] of Object.entries(LOCALHOST_FILES)) { writeFileSync(join(resolverDir, name), text); chmodSync(join(resolverDir, name), 0o444) }
  }
  return ['--ro-bind', join(resolverDir, 'hosts'), '/etc/hosts', '--ro-bind', join(resolverDir, 'nsswitch.conf'), '/etc/nsswitch.conf']
}

/** Runs a command on a throwaway copy of the project: no secret, no network, no home, and the project is not touched; `localhost` resolves. */
export const testsArgs = (copy, command) => [...base, ...resolverFiles(), '--bind', copy, '/sandbox/ws', '--chdir', '/sandbox/ws',
  '--setenv', 'PATH', '/usr/local/bin:/usr/bin', '--setenv', 'HOME', '/tmp', '--setenv', 'LANG', 'C.UTF-8', ...command]

/** A client that talks to a provider: a private home, an empty directory to work in, and the socket out.
 *  workspace: a directory the client works in, writable or not; else an empty one.
 *  @param {{home: string, socket: string, binds?: string[][], env?: Record<string, string>, command: string, args?: string[], workspace?: {path: string, writable: boolean}|null}} o */
export function clientArgs({ home, socket, binds = [], env = {}, command, args = [], workspace = null }) {
  const start = `socat TCP-LISTEN:8080,bind=127.0.0.1,reuseaddr,fork UNIX-CONNECT:/sandbox/provider.sock & sleep 0.3; exec ${command} "$@"`
  return [...base, '--bind', home, '/sandbox/home', ...(workspace ? [workspace.writable ? '--bind' : '--ro-bind', workspace.path, '/sandbox/ws'] : ['--dir', '/sandbox/ws']), '--bind', socket, '/sandbox/provider.sock', ...binds.flatMap(([mode, from, to]) => [mode, from, to]),
    ...Object.entries({ HOME: '/sandbox/home', PATH: '/usr/local/bin:/usr/bin', HTTPS_PROXY: 'http://127.0.0.1:8080', LANG: 'C.UTF-8', ...env }).flatMap(([k, v]) => ['--setenv', k, v]),
    '--chdir', '/sandbox/ws', '/usr/bin/sh', '-c', start, 'client', ...args]
}

/** One confined process, killed with all its children at the deadline. env: variables the process is to receive that must not
 *  appear in its command line (a key); nothing else of the host's environment reaches it.
 *  @param {string[]} args @param {{input?: string, timeoutMs?: number, onStart?: (kill: () => void) => void, env?: Record<string, string>}} [options] */
export function run(args, { input = '', timeoutMs = 60000, onStart, env } = {}) {
  return new Promise(resolve => {
    // bwrap is started with nothing but `env`, so keeping it (no --clearenv) passes exactly that.
    const clear = env && Object.keys(env).length ? args.indexOf('--clearenv') : -1
    const child = spawn('/usr/bin/bwrap', args.filter((_, i) => i !== clear || clear < 0), { detached: true, env: env ?? {} })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const kill = () => { try { process.kill(-Number(child.pid), 'SIGKILL') } catch { child.kill('SIGKILL') } }
    const timer = setTimeout(() => { timedOut = true; kill() }, timeoutMs)
    child.stdout.on('data', d => { stdout += d })
    child.stderr.on('data', d => { stderr += d })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    onStart?.(kill)
    child.on('error', e => { stderr += String(e) })
    child.on('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr, timedOut }) })
  })
}
