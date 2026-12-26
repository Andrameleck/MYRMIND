// A login lent to a client for the length of one call (issue #131, invariant I1 of the #18/#61 design note):
// the client gets a copy to work with, and the copy is gone when the call ends. Only the sessions stay.
// A token the client renewed goes back to the login folder it came from, so a rotation does not lose the login.
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const LOGIN_FILE = '.credentials.json'
/** Present in a client home while a login is lent: tells a copy left by an interrupted call from one the user already had. */
export const LOAN_MARK = '.myrmind-login-lent'

const read = file => { try { return readFileSync(file) } catch { return null } }
const usable = bytes => { if (!bytes?.length) return false; try { const v = JSON.parse(bytes.toString('utf8')); return !!v && typeof v === 'object' && Object.keys(v).length > 0 } catch { return false } }
const everyday = dir => { try { return realpathSync(dir) === realpathSync(join(homedir(), '.claude')) } catch { return false } }

/** Puts a copy of the login folder in the client's config folder. A copy that was there before this rule (no mark) is the
 *  user's: it is used as it is, never touched. Returns what is needed to take the loan back. */
export function lend(loginDir, configDir) {
  mkdirSync(configDir, { recursive: true, mode: 0o700 })
  const mark = join(configDir, LOAN_MARK), file = join(configDir, LOGIN_FILE)
  if (existsSync(file) && !existsSync(mark)) return { legacy: true, loginDir, configDir, before: null }
  // A copy with a mark is left by a call that was interrupted: it is taken back first (renewal kept, copy removed).
  if (existsSync(file) && existsSync(mark)) giveBack({ legacy: false, loginDir, configDir, before: null, orphan: true })
  const source = read(join(loginDir, LOGIN_FILE))
  cpSync(loginDir, configDir, { recursive: true })
  writeFileSync(mark, '', { mode: 0o600 })
  return { legacy: false, loginDir, configDir, before: source }
}

/** Takes the loan back: the renewed token goes home if the client changed it and nobody else did meanwhile; the copy is removed. */
export function giveBack(loan) {
  if (!loan || loan.legacy) return { kept: loan?.legacy === true }
  const file = join(loan.configDir, LOGIN_FILE), source = join(loan.loginDir, LOGIN_FILE)
  let returned = false
  try {
    const copy = read(file), current = read(source)
    const unchanged = loan.orphan
      ? current !== null && copy !== null && statSync(file).mtimeMs > statSync(source).mtimeMs
      : (current === null && loan.before === null) || (current !== null && loan.before !== null && current.equals(loan.before))
    if (copy !== null && usable(copy) && unchanged && !(current && current.equals(copy)) && !everyday(loan.loginDir)) {
      const tmp = `${source}.${process.pid}.tmp`
      writeFileSync(tmp, copy, { mode: 0o600 }); chmodSync(tmp, 0o600); renameSync(tmp, source)
      returned = true
    }
  } finally {
    rmSync(file, { force: true })
    rmSync(join(loan.configDir, LOAN_MARK), { force: true })
  }
  return { returned }
}
