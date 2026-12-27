// The operations on a project's memory, for the extension and the command line: what is decided, where it is, and what can
// be done with it. Every one of them acts only on an authorised location.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { adoptLegacy, adoptInternal, applyGitPolicy, candidates, choose, decision, ensureStore, externalDir, forget, gitExposure, legacy, locate, relink } from './storage.mjs'
import { backupStore, compareStores, listBackups, moveStore, readConfig, restoreStore, takeOver, verifyStore, writeConfig } from './store.mjs'
import { alone } from './activity.mjs'
import { exportKnowledge, importKnowledge } from './wiki.mjs'
import { open } from './mission.mjs'

/** What a person needs to know about the memory of this project. */
export function storageStatus(workspace) {
  const d = decision(workspace)
  const loc = locate(workspace)
  return {
    id: d.id, identity: { memory: d.id, copy: d.copy, duplicateOf: d.duplicate }, candidates: candidates(workspace), choice: d.choice, git: d.git, location: loc ? { mode: loc.mode, dir: loc.dir } : null, legacy: legacy(workspace),
    exposure: loc ? gitExposure(workspace) : null,
    backups: loc && existsSync(join(loc.dir, 'core.sqlite')) ? listBackups(loc.dir) : [],
    health: loc && existsSync(join(loc.dir, 'core.sqlite')) ? (() => { try { return verifyStore(loc.dir) } catch (e) { return { ok: false, error: String(/** @type {any} */ (e).message) } } })() : null,
    config: loc ? (() => { try { return readConfig(loc.dir) } catch { return null } })() : null,
  }
}

/** @param {string} workspace @param {string} op @param {any} [args] */
export function storageAction(workspace, op, args = {}) {
  switch (op) {
    case 'status': return storageStatus(workspace)
    case 'authorise': {
      choose(workspace, args.choice, { git: args.git })
      ensureStore(workspace)
      adoptInternal(workspace)
      return storageStatus(workspace)
    }
    // The folder of an already authorised location exists and is well formed; refused when nothing is authorised.
    case 'ensure': ensureStore(workspace); adoptInternal(workspace); return storageStatus(workspace)
    // 'ensure' when the decision is already taken, 'status' when the person still has to be asked: one process instead of two before every mission (#113).
    // `later` says that "later" was already answered in this session; without it that answer is asked again, and nothing is created.
    case 'ready': {
      const { choice } = decision(workspace)
      if (choice === 'project' || choice === 'external' || (choice === 'later' && args.later === true)) { ensureStore(workspace); adoptInternal(workspace) }
      return storageStatus(workspace)
    }
    case 'forget': forget(workspace); return storageStatus(workspace)
    case 'git': {
      choose(workspace, decision(workspace).choice ?? 'external', { git: args.git })
      applyGitPolicy(workspace)
      return storageStatus(workspace)
    }
    case 'backup': { const loc = need(locate(workspace)); return { file: backupStore(loc.dir, args.label ?? 'manual'), status: storageStatus(workspace) } }
    case 'restore': { const loc = need(locate(workspace)); return { health: restoreStore(loc.dir, args.name), status: storageStatus(workspace) } }
    case 'export': {
      const loc = need(locate(workspace))
      const engine = open(workspace)
      try { return exportKnowledge(engine.db, loc.dir, { all: args.all === true }) } finally { engine.close() }
    }
    case 'import': {
      const loc = need(locate(workspace))
      const engine = open(workspace)
      try { return importKnowledge(engine, args.from ?? join(loc.dir, 'knowledge')) } finally { engine.close() }
    }
    case 'move': {
      const from = need(locate(workspace))
      need(['project', 'external'].includes(args.to), 'move: to project or external')
      if (from.mode === args.to) throw new Error(`move: the data is already ${args.to}`)
      const to = args.to === 'project' ? join(workspace, '.myrmind') : externalDir(from.id)
      // Alone on the data from the first file read to the switch: no mission or operation can write meanwhile.
      return alone(from.dir, () => {
        const copied = moveStore(from.dir, to)
        choose(workspace, args.to)
        ensureStore(workspace)
        // The original is kept, whatever is asked: removal is disabled until validated (issue #45).
        return { ...copied, removed: false, ...args.removeOld === true ? { note: 'removing the original is disabled for now (issue #45): it is still there' } : {}, status: storageStatus(workspace) }
      })
    }
    case 'config': {
      const loc = need(locate(workspace))
      if (args.config !== undefined) writeConfig(loc.dir, args.config, { replaceDamaged: args.replaceDamaged === true })
      return readConfig(loc.dir)
    }
    case 'candidates': return candidates(workspace)
    case 'relink': return { id: relink(workspace, String(args.from), { replace: args.replace === true }), status: storageStatus(workspace) }
    // The data an earlier version left in the project, copied to the memory of this project (outside), verified, nothing removed.
    case 'adoptLegacy': {
      const found = need(legacy(workspace), 'storage: there is no earlier data in this project')
      const loc = need(locate(workspace))
      if (loc.mode === 'project') throw new Error('storage: the data already is in the project')
      ensureStore(workspace)
      return alone(loc.dir, () => {
        const copied = adoptLegacy(workspace)
        const database = found.core && !existsSync(join(loc.dir, 'core.sqlite')) ? takeOver(found.dir, loc.dir) : null
        ensureStore(workspace)
        // Not a faithful copy: what was already in the memory won. Every path that differs from the original is said.
        const differences = compareStores(found.dir, loc.dir).filter(d => d.path !== 'store.json')
        return { ...copied, database, identical: !differences.length, differences, status: storageStatus(workspace) }
      })
    }
    default: throw new Error(`unknown storage operation: ${op}`)
  }
}
function need(value, why = 'storage: no authorised location for the data of this project') {
  if (!value) throw new Error(why)
  return value
}
