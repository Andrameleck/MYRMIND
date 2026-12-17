// The engine runs in its own Node process (app/cli.mjs); the extension only shows and forwards.
// This file: finding a Node recent enough, and the door to that process.
const vscode = require('vscode')
const { spawn, execFileSync } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')

const LOGINS = { codex: path.join(os.homedir(), '.local', 'share', 'myrmind', 'codex-home'), claude: path.join(os.homedir(), '.local', 'share', 'myrmind', 'claude-config') }

/** A node recent enough for node:sqlite. The extension host's own may not be. */
function findNode(wanted) {
  for (const file of [wanted, 'node'].filter(Boolean)) {
    try {
      const [major, minor] = execFileSync(file, ['-p', 'process.versions.node'], { encoding: 'utf8' }).trim().split('.').map(Number)
      if (major > 22 || (major === 22 && minor >= 13)) return file
    } catch {}
  }
  throw new Error('MYRMIND needs Node.js 22.13 or later (setting “curia.node”).')
}

/** Declared accesses, with the login directory MYRMIND keeps for itself when none is given. */
const accessesOf = list => (list ?? []).map(a => ({ ...a, ...(LOGINS[a.backend] && !a.loginDir ? { loginDir: LOGINS[a.backend] } : {}) }))

function call(node, engine, request, onEvent = () => {}) {
  const child = spawn(node, [path.join(engine, 'app', 'cli.mjs')], { env: { ...process.env, NODE_NO_WARNINGS: '1' } })
  const done = new Promise((resolve, reject) => {
    let buffer = ''
    let errors = ''
    let answered = false
    child.stdout.on('data', d => {
      const lines = (buffer += d).split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        let m
        try { m = JSON.parse(line) } catch { continue }
        if (m.type === 'result') { answered = true; resolve(m.result) } else if (m.type === 'error') { answered = true; reject(new Error(m.message)) } else onEvent(m)
      }
    })
    child.stderr.on('data', d => { if (process.env.MYRMIND_DEBUG) process.stderr.write(d); errors = (errors + d).slice(-2000) })
    child.on('error', reject)
    child.on('close', () => { if (!answered) reject(new Error(errors.trim() || 'the mission process ended without an answer')) })
  })
  child.stdin.on('error', () => {})
  child.stdin.write(`${JSON.stringify(request)}\n`)
  return { done, stop: () => child.kill('SIGTERM'), pause: () => child.kill('SIGUSR2') }
}

/** A setting of the extension. The first versions kept them under curia.experimental.*: they are still read, never the other way. */
function setting(vscode, key) {
  const now = vscode.workspace.getConfiguration('curia').inspect(key)
  const set = now && (now.globalValue ?? now.workspaceValue ?? now.workspaceFolderValue)
  if (set !== undefined) return set
  const old = vscode.workspace.getConfiguration('curia.experimental').inspect(key)
  return old && (old.globalValue ?? old.workspaceValue ?? old.workspaceFolderValue) !== undefined ? (old.globalValue ?? old.workspaceValue ?? old.workspaceFolderValue) : now?.defaultValue
}

module.exports = { findNode, accessesOf, call, setting }
