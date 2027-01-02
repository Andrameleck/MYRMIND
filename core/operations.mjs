// What a task may need, kept apart on purpose (CORE p.4):
//   - capabilities: what the MODEL can do by itself ("code");
//   - native tools: what the provider's own client offers inside MYRMIND's sandbox ("tools" capability, only outside the managed modality);
//   - operations: what MYRMIND itself performs on behalf of the agent, whatever the provider (read, write, check, knowledge);
//   - permissions: the rights of the agent and of the mandate (`rights`, `writeSet`) which bound every operation, checked elsewhere;
//   - modality: which of the above a call really has (managed, hybrid, native).
// A task states the OPERATIONS it needs. A task is not refused because the client has no native tools when the engine does the operation.
// Nothing here widens a right: an operation offered is still bound by the permissions of the agent, the write set and the sandbox.

/** @typedef {'read'|'write'|'search'|'check'|'shell'|'network'|'knowledge.read'|'knowledge.write'|'external'} Operation */
export const OPERATIONS = ['read', 'write', 'search', 'check', 'shell', 'network', 'knowledge.read', 'knowledge.write', 'external']

/** The compatibility matrix: how each operation is carried out in each modality, or why it is not offered. `via` is who performs it. */
export const MATRIX = {
  read: { managed: { via: 'engine', note: 'the files the agent names in "read" are given to it, inside the read perimeter' }, hybrid: { via: 'native', note: 'the client reads a private copy' }, native: { via: 'native', note: 'the client reads a private copy' } },
  write: { managed: { via: 'engine', note: 'complete files proposed by the agent, kept inside the write set of the task' }, hybrid: { via: 'engine', note: 'the client proposes, the engine writes inside the write set' }, native: { via: 'engine', note: 'changes in a private copy, compared and kept inside the write set' } },
  search: { managed: null, hybrid: { via: 'native', note: 'the client searches its private copy' }, native: { via: 'native', note: 'the client searches its private copy' } },
  check: { managed: { via: 'engine', note: 'one command proposed by the agent, run by the engine on a copy in the sandbox, without network; the files it is declared to generate are brought into the project' }, hybrid: { via: 'engine', note: 'as managed, and the client may also run commands in its copy' }, native: { via: 'engine', note: 'as managed, and the client may also run commands in its copy' } },
  shell: { managed: null, hybrid: { via: 'native', note: 'commands in the client copy, in the sandbox, without network' }, native: { via: 'native', note: 'commands in the client copy, in the sandbox, without network' } },
  network: { managed: null, hybrid: null, native: null }, // the sandbox has no network: it is never offered, whatever the modality
  'knowledge.read': { managed: { via: 'engine', note: 'the wiki is built into the context by the engine' }, hybrid: { via: 'engine', note: 'as managed' }, native: { via: 'engine', note: 'as managed' } },
  'knowledge.write': { managed: { via: 'engine', note: 'claims and lessons are asserted by the engine from the answer' }, hybrid: { via: 'engine', note: 'as managed' }, native: { via: 'engine', note: 'as managed' } },
  external: { managed: null, hybrid: null, native: null }, // tools of other services are not offered in any modality
}

/** The operations a modality offers. @param {'managed'|'hybrid'|'native'} modality @returns {Operation[]} */
export const operationsOf = (/** @type {'managed'|'hybrid'|'native'} */ modality) => /** @type {Operation[]} */ (OPERATIONS.filter(o => !!MATRIX[o][modality]))

/** The matrix as lines, for the prompt of a planner: what is given, what is not. */
export function describeFor(/** @type {string} */ modality) {
  const given = operationsFor(modality), missing = OPERATIONS.filter(o => !/** @type {string[]} */ (given).includes(o))
  return { given, missing }
}

/** Which operations a task needs but a resource does not offer. @param {string[]} needed @param {{operations?: string[]}} resource */
export const missingOperations = (needed, resource) => (needed ?? []).filter(o => !(resource.operations ?? []).includes(o))
/** @param {string} modality @returns {Operation[]} */
export const operationsFor = modality => operationsOf(/** @type {any} */ (modality))
