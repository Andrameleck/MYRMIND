// A home of MYRMIND of its own for a test, and the consent a user would have given for a project.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.MYRMIND_HOME ??= mkdtempSync(join(tmpdir(), 'myrmind-home-'))
const { choose, ensureStore } = await import('../../../app/storage.mjs')
/** The user authorised the data of this project to live where `choice` says. */
export function authorise(workspace, choice = 'project', git = 'private') { choose(workspace, choice, { git }); return ensureStore(workspace) }
