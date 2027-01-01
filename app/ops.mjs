// The operations of the panel that are not a mission: configuration, keys, quotas, skills, profiles, conversations,
// attachments. One door for the extension and a terminal (see cli.mjs). Nothing here returns a key or a credential.
import { homedir } from 'node:os'
import { join } from 'node:path'
import * as attachments from './attachments.mjs'
import * as backups from './backups.mjs'
import * as conversations from './conversations.mjs'
import { describe, open } from './mission.mjs'
import * as keys from './keys.mjs'
import * as logins from './logins.mjs'
import { listModels } from './models.mjs'
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as profiles from './profiles.mjs'
import * as quota from './quota.mjs'
import * as skills from './skills.mjs'
import * as userconfig from './userconfig.mjs'

const EMPTY = { version: userconfig.VERSION, orchestrator: {}, permissions: 'project', providers: [], models: [] }

/** @param {string} op @param {any} a @returns {Promise<any>} */
export async function operate(op, a = {}) {
  const workspace = a.workspace
  switch (op) {
    case 'config.get': {
      const config = userconfig.load() ?? EMPTY
      const { accesses, skipped } = userconfig.accessesOf(config)
      return { config, profile: userconfig.profileOf(config, a.approval), exists: !!userconfig.load(), accesses: accesses.map(x => ({ id: x.id, backend: x.backend, model: x.model, modalities: x.modalities ?? ['managed'] })), skipped,
        keys: keys.listKeys().map(k => k.name), clients: quota.clientStatus(), skills: skills.count(), permissions: userconfig.PERMISSIONS, modalities: userconfig.MODALITIES }
    }
    case 'config.save': userconfig.save(a.config); return operate('config.get')
    case 'config.migrate': return userconfig.migrate(Array.isArray(a.sources) ? a.sources.map(String) : [])
    case 'presets': return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'presets.json'), 'utf8'))
    case 'models.list': return listModels(a.address, a.apiKeyEnv, a.api)
    case 'logins.legacy': return { copies: logins.legacyCopies() }
    case 'logins.setAside': return logins.setAside(String(a.id))
    case 'logins.recover': return logins.recoverLoans(userconfig.claudeLogins(userconfig.load() ?? EMPTY))
    case 'backups.marked': return { backups: backups.marked(workspace) }
    case 'backups.delete': return backups.remove(workspace, String(a.mission), String(a.activation))
    case 'keys.save': keys.saveKey(String(a.name), String(a.value)); return { keys: keys.listKeys().map(k => k.name) }
    case 'keys.delete': keys.deleteKey(String(a.name)); return { keys: keys.listKeys().map(k => k.name) }
    case 'quotas': return quota.quotas((userconfig.load() ?? EMPTY).providers)
    case 'skills.list': return { skills: [...skills.sources()].map(([name, dir]) => ({ name, custom: dir.startsWith(skills.customDir()) })), mine: skills.list(), count: skills.count() }
    case 'skills.add': return { added: skills.add(String(a.folder)), count: skills.count() }
    case 'skills.remove': skills.remove(String(a.name)); return { count: skills.count() }
    case 'profiles.list': return { roles: profiles.roles(), skipped: profiles.userProfiles().skipped, own: profiles.userProfiles().roles.map(r => r.id) }
    case 'profiles.save': profiles.save(a.role); return operate('profiles.list')
    case 'profiles.remove': profiles.remove(String(a.id)); return operate('profiles.list')
    case 'conversations.list': {
      const list = conversations.list(workspace, { archived: !!a.archived })
      if (!a.summary || !list.length) return list
      // For the history: what each cost and which organisations it used.
      const engine = open(workspace)
      try {
        return list.map(c => {
          const seen = c.missions.map(m => { try { return describe(workspace, m, engine) } catch { return null } }).filter(Boolean)
          return { ...c, tokens: seen.reduce((n, m) => n + Number(m?.budget?.spent ?? 0), 0), modes: [...new Set(seen.map(m => m?.mode))] }
        })
      } finally { engine.close() }
    }
    case 'conversations.reset': return { kept: conversations.reset(workspace) }
    case 'conversations.damaged': return conversations.damaged(workspace)
    case 'conversations.get': return conversations.get(workspace, String(a.id))
    // A conversation with its missions as they are now, in one process (#113). A mission that can not be read is left out: the caller sees that the list is not whole.
    case 'conversations.shown': {
      const ids = conversations.get(workspace, String(a.id))?.missions ?? []
      if (!ids.length) return { ids, missions: [] }
      const engine = open(workspace)
      try { return { ids, missions: ids.map(m => { try { return describe(workspace, m, engine) } catch { return null } }).filter(Boolean) } } finally { engine.close() }
    }
    case 'conversations.profile': conversations.setProfile(workspace, String(a.id), String(a.profile)); return conversations.list(workspace)
    case 'conversations.rename': conversations.rename(workspace, String(a.id), a.title); return conversations.list(workspace)
    case 'conversations.archive': conversations.archive(workspace, String(a.id), a.value !== false); return conversations.list(workspace)
    case 'conversations.forget': conversations.forget(workspace, String(a.id)); return conversations.list(workspace)
    case 'conversations.import': return { added: conversations.importLegacy(workspace, a.history) }
    case 'steer': return conversations.steer(workspace, String(a.mission), a.text)
    case 'attachments.save': return attachments.save(workspace, a.files).map(({ name, kind, size }) => ({ name, kind, size }))
    case 'legacy.sources': return { sources: [join(homedir(), '.config', 'Code', 'User', 'globalStorage', 'andrameleck.curia', 'engine', 'config', 'providers.json')] }
    default: throw new Error(`unknown request: ${op}`)
  }
}
