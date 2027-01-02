// NO CALL LENDS A LOGIN ANY MORE (#61): Claude Code uses its own login folder (backends/claude.mjs). What is left here takes
// back the copies older versions may have left, at start (`recover`); `lend` stays only to build those states in tests.
//
// A login lent to a client for the length of one call (issue #131, invariant I1 of the #18/#61 design note):
// the client gets a copy to work with, and the copy is gone when the last call using it ends. Only the sessions stay.
// A token the client renewed goes back to the login folder it came from, so a rotation does not lose the login.
//
// The client, and the commands a model asks it to run, can WRITE in the config folder. So nothing read from there decides
// where MYRMIND writes: the record of a loan (who holds it, which login folder, what was lent) is kept outside the sandbox,
// in MYRMIND's own folder, and no link found in the config folder is followed. The mark left beside the copy only tells
// a lent copy from one the user already had.
//
// A loan is settled only when nothing runs in the folder: the last call has ended, and its sandbox with every process it
// started (own process namespace, dies with its parent). The checks on links are made then; they are no defence against a
// program writing there at the same moment, which a sandbox of MYRMIND can not be.
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, cpSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { home } from '../app/storage.mjs'

export const LOGIN_FILE = '.credentials.json'
/** Present in a client home while a login is lent. */
export const LOAN_MARK = '.myrmind-login-lent'
/** A mark without a record (written by 0.6.9 or 0.6.10) names no owner: it is taken for orphaned only past this age, far beyond the deadline of a call. */
export const OWNERLESS_AFTER_MS = 3600000

const ledgerRoot = () => join(home(), 'loans')
const ledgerOf = configDir => join(ledgerRoot(), `${createHash('sha256').update(configDir).digest('hex').slice(0, 32)}.json`)
const stat = path => { try { return lstatSync(path) } catch { return null } }
const isFile = path => stat(path)?.isFile() === true
const read = file => { try { return isFile(file) ? readFileSync(file) : null } catch { return null } }
const follow = file => { try { return readFileSync(file) } catch { return null } }   // the login folder is the user's: a link there is theirs
const digest = bytes => bytes === null ? null : createHash('sha256').update(bytes).digest('hex')
const usable = bytes => { if (!bytes?.length) return false; try { const v = JSON.parse(bytes.toString('utf8')); return !!v && typeof v === 'object' && Object.keys(v).length > 0 } catch { return false } }
const everyday = dir => { try { return realpathSync(dir) === realpathSync(join(homedir(), '.claude')) } catch { return false } }

/** When the process started, as the system tells it: a pid used again by another process does not pass for the owner. Null where it can not be told. */
const startOf = pid => { try { const s = readFileSync(`/proc/${pid}/stat`, 'utf8'); return s.slice(s.lastIndexOf(')') + 2).split(' ')[19] ?? null } catch { return null } }
const alive = holder => {
  try { process.kill(holder.pid, 0) } catch (e) { if (/** @type {any} */ (e).code === 'ESRCH') return false }
  const now = startOf(holder.pid)
  return holder.start === null || now === null || now === holder.start
}

/** One process at a time changes a loan. The work done under the lock takes milliseconds: an older lock was left by a process that died. */
function locked(configDir, work) {
  mkdirSync(ledgerRoot(), { recursive: true, mode: 0o700 })
  const lock = `${ledgerOf(configDir)}.lock`
  for (let tries = 0; ; tries++) {
    try { mkdirSync(lock); break } catch (e) {
      if (/** @type {any} */ (e).code !== 'EEXIST') throw e
      const held = stat(lock)
      if (held && Date.now() - held.mtimeMs > 30000) { try { rmdirSync(lock) } catch {} continue }
      if (tries > 3000) throw new Error('claude: the login loan is held by another process')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
    }
  }
  try { return work() } finally { try { rmdirSync(lock) } catch {} }
}

const record = configDir => { try { const r = JSON.parse(readFileSync(ledgerOf(configDir), 'utf8')); return r?.configDir === configDir && Array.isArray(r.holders) ? r : null } catch { return null } }
const keep = r => { const file = ledgerOf(r.configDir), tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(r), { mode: 0o600 }); renameSync(tmp, file) }

/** Ends a loan nobody holds any more: the renewed token goes home if it can, and the copy is removed in every case.
 *  `entry` is null for a mark without a record: the renewal is then judged by dates.
 *  @returns {{returned: boolean, lost: string | null}} `lost`: why a renewal could not be kept; the login it came from is unchanged. */
function settle(configDir, loginDir, entry) {
  const file = join(configDir, LOGIN_FILE), source = join(loginDir, LOGIN_FILE)
  let returned = false, lost = null
  // The client can put a link where its folder was: nothing is read nor removed through it.
  if (!stat(configDir)?.isDirectory()) {
    rmSync(configDir, { force: true })
    rmSync(ledgerOf(configDir), { force: true })
    return { returned, lost: 'the client folder is no longer a folder' }
  }
  try {
    const found = stat(file), copy = read(file), current = follow(source)
    if (copy === null) { if (found) lost = 'the copy is no longer a plain file' }
    else if (digest(copy) !== (entry ? entry.source : digest(current))) {
      const unchanged = entry ? digest(current) === entry.source : current !== null && statSync(file).mtimeMs > statSync(source).mtimeMs
      if (!usable(copy)) lost = 'the copy is damaged or empty'
      else if (!unchanged) lost = 'the login was changed meanwhile'
      else if (everyday(loginDir)) lost = 'the everyday login is never written'
      else {
        const tmp = `${source}.${process.pid}.tmp`
        try { writeFileSync(tmp, copy, { mode: 0o600 }); chmodSync(tmp, 0o600); renameSync(tmp, source); returned = true }
        catch (e) { rmSync(tmp, { force: true }); lost = `the login folder could not be written (${/** @type {any} */ (e).code ?? 'error'})` }
      }
    }
  } finally {
    rmSync(file, { force: true, recursive: true })
    rmSync(join(configDir, LOAN_MARK), { force: true, recursive: true })
    rmSync(ledgerOf(configDir), { force: true })
  }
  return { returned, lost }
}

/** Puts a copy of the login folder in the client's config folder. A copy that was there before this rule (no mark, no record)
 *  is the user's: it is used as it is, never touched. Calls that share a config folder share the copy.
 *  @returns what `giveBack` needs to take the loan back. */
export function lend(loginDir, configDir) {
  if (stat(configDir)?.isSymbolicLink()) rmSync(configDir)
  mkdirSync(configDir, { recursive: true, mode: 0o700 })
  return locked(configDir, () => {
    const mark = join(configDir, LOAN_MARK), file = join(configDir, LOGIN_FILE)
    let entry = record(configDir)
    const marked = !!stat(mark)
    if (stat(file) && !entry && !marked) return { legacy: true, loginDir, configDir }   // whatever it is (a link too): the user's
    const holder = { id: randomUUID(), pid: process.pid, start: startOf(process.pid) }
    const live = entry?.holders.filter(alive) ?? []
    if (live.length) {
      if (entry.loginDir !== loginDir) throw new Error('claude: this client folder is in use with another login')
      keep({ ...entry, holders: [...live, holder] })
      return { legacy: false, loginDir, configDir, holder: holder.id, recovered: null }
    }
    // Left by a call that was interrupted: taken back first (renewal kept, copy removed).
    const recovered = entry || marked ? settle(configDir, entry?.loginDir ?? loginDir, entry) : null
    const source = follow(join(loginDir, LOGIN_FILE))
    // The record and the mark come BEFORE the copy: an interruption from here on leaves a copy that is known to be lent.
    keep({ configDir, loginDir, source: digest(source), holders: [holder] })
    rmSync(mark, { force: true, recursive: true })
    writeFileSync(mark, '', { mode: 0o600, flag: 'wx' })
    cpSync(loginDir, configDir, { recursive: true, filter: (from, to) => {
      if (stat(to)?.isSymbolicLink()) rmSync(to)
      return !relative(loginDir, from).startsWith(LOGIN_FILE)   // the login itself is written below, never through what the client left
    } })
    rmSync(file, { force: true, recursive: true })
    if (source !== null) writeFileSync(file, source, { mode: 0o600, flag: 'wx' })
    return { legacy: false, loginDir, configDir, holder: holder.id, recovered }
  })
}

/** Takes the loan back. The copy stays while another live call holds it.
 *  @returns {{kept?: boolean, returned?: boolean, lost?: string | null}} */
export function giveBack(loan) {
  if (!loan || loan.legacy) return { kept: loan?.legacy === true }
  return locked(loan.configDir, () => {
    const entry = record(loan.configDir)
    if (!entry) return { returned: false, lost: null }
    const live = entry.holders.filter(h => h.id !== loan.holder && alive(h))
    if (live.length) { keep({ ...entry, holders: live }); return { kept: true } }
    return settle(loan.configDir, entry.loginDir, entry)
  })
}

/** The config folders that may hold a marked copy without a record: the kept client homes and the temporary ones of this user. */
function marked(tmp) {
  const found = []
  const list = dir => { try { return readdirSync(dir) } catch { return [] } }
  for (const project of list(join(home(), 'clients'))) for (const agent of list(join(home(), 'clients', project))) found.push(join(home(), 'clients', project, agent, 'config'))
  for (const name of list(tmp)) if (/^myrmind-claude-(?!run-)/.test(name)) {
    const s = stat(join(tmp, name))
    if (s?.isDirectory() && (!process.getuid || s.uid === process.getuid())) found.push(join(tmp, name, 'config'))
  }
  return found.filter(dir => stat(dir)?.isDirectory() && stat(join(dir, LOAN_MARK)))
}

/** At start: takes back the copies no live call holds. A copy lent to a running call, in this process or another, is left as it is.
 *  @param {{loginDirs?: string[], tmp: string, now?: number}} o loginDirs: the login folders of the declared Claude accesses, used for a mark that names none.
 *  @returns {{recovered: number, lost: {folder: string, why: string}[], pending: string[]}} */
export function recover({ loginDirs = [], tmp, now = Date.now() }) {
  const out = { recovered: 0, lost: /** @type {{folder: string, why: string}[]} */ ([]), pending: /** @type {string[]} */ ([]) }
  const told = (folder, done) => { out.recovered++; if (done.lost) out.lost.push({ folder, why: done.lost }) }
  let names = []
  try { names = readdirSync(ledgerRoot()).filter(n => n.endsWith('.json')) } catch {}
  for (const name of names) {
    let configDir
    try { configDir = JSON.parse(readFileSync(join(ledgerRoot(), name), 'utf8')).configDir } catch { continue }   // unreadable: left for the person, never guessed
    if (typeof configDir !== 'string' || ledgerOf(configDir) !== join(ledgerRoot(), name)) continue
    locked(configDir, () => {
      const entry = record(configDir)
      if (!entry || entry.holders.some(alive)) return
      if (!stat(configDir)?.isDirectory()) return rmSync(ledgerOf(configDir), { force: true })   // the folder is gone, and the copy with it
      told(configDir, settle(configDir, entry.loginDir, entry))
    })
  }
  for (const configDir of marked(tmp)) locked(configDir, () => {
    const mark = stat(join(configDir, LOAN_MARK))
    if (!mark || record(configDir) || now - mark.mtimeMs < OWNERLESS_AFTER_MS) return
    if (loginDirs.length !== 1) return void out.pending.push(configDir)   // which login it came from can not be told: the next call will
    told(configDir, settle(configDir, loginDirs[0], null))
  })
  return out
}
