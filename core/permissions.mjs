// The level of a restriction is computed from what the adapter can really hold, never declared.
// `enforced` means: a process with an unconfined shell can not get around it, or there is no such shell.

/** @typedef {{shell: boolean, toolList: boolean, writeConfinement: 'worktree'|'workspace'|'none', readConfinement: boolean, resume?: boolean}} Capabilities */
/** @typedef {{level: 'enforced'|'advisory'|'unavailable', mechanism?: 'engine'|'os'|'client'|'detected'|'declared'}} Level */

/** @param {'state'|'write_paths'|'write_workspace'|'read'|'spawn_agent'} action @param {Capabilities} c @returns {Level} */
export function levelOf(action, c) {
  switch (action) {
    case 'state': // the engine's own guards hold only while its database is out of reach
      return !c.shell || (c.writeConfinement === 'worktree' && c.readConfinement)
        ? { level: 'enforced', mechanism: 'engine' } : { level: 'advisory', mechanism: 'engine' }
    case 'write_paths': // the files of a mandate
      return c.writeConfinement === 'worktree' ? { level: 'enforced', mechanism: 'os' } : { level: 'advisory', mechanism: 'detected' }
    case 'write_workspace':
      return c.writeConfinement !== 'none' ? { level: 'enforced', mechanism: 'os' } : { level: 'advisory', mechanism: 'detected' }
    case 'read':
      return c.readConfinement ? { level: 'enforced', mechanism: 'os' } : { level: 'advisory', mechanism: 'declared' }
    case 'spawn_agent':
      if (!c.toolList) return { level: 'unavailable' }
      return !c.shell ? { level: 'enforced', mechanism: 'client' } : { level: 'advisory', mechanism: 'client' }
    default:
      return { level: 'unavailable' }
  }
}

/** In strict mode, the rights that are not enforced. */
export const notEnforced = (required, capabilities) => required.filter(a => levelOf(a, capabilities).level !== 'enforced')
