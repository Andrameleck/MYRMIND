# Public delivery records

One JSON file per **public, non-sensitive** event about a distributed artifact (the VSIX): `build`, `publish`, `verify`. Each record identifies the artifact by the SHA-256 of its archive and carries the canonical content fingerprints, the commit, the clean/dirty state of the tree and the public build information. Format, algorithms, levels of verification and limits: [docs/technical/delivery-records.md](../docs/technical/delivery-records.md).

## What belongs here, what does not
- **Here**: builds, public publications (channel and the **public** reference of the authorisation when one exists), verifications of public artifacts.
- **Not here** (never): local installations, checks on the user's data, anything with a personal name, a local path, an identifier, a secret or an operational detail. These go to the **local registry** (see the technical page), outside the repository.
- Records are **never rewritten**; a correction is a new record. Files are named `<kind>-<id>.json` and the name is checked against the content.
- A record accepted by the structural validator is **not** thereby fit to publish: a person reads it before it is committed. `test-deliveries.mjs` checks structure, naming, allowed kinds and the absence of private-looking strings; it does not replace that reading. The scan for private-looking strings is a heuristic that complements the reading; it can miss a private value and flag a harmless one.
- A publication record cites a reference to its authorisation. The test checks that the reference **looks like** a public GitHub URL; that does **not** show that the authorisation exists, was given by the right person or covers this artifact.
- The registry is expected to grow: the tests require that the directory exists and holds at least one record, not a fixed number.
- Nothing here is produced or committed automatically.

## Historical records (created after the fact)
The three records present were created on 24 December 2026 from the archives kept in `dist/`: the two 0.6.0 archives (the one replaced by the rebuild of 22 December, and the one that followed) and 0.6.1. Their `declared` field says `retrospective: true`. The **construction date is not established** (`build.json` carries none): `builtAt` is null and the file modification time of the local copy is given as such, not as a build date. The two 0.6.0 archives share the same `content-v1-without-build-json` fingerprint and differ by `engine/build.json` only.

**No publication record exists for 0.6.0.** What is known about how 0.6.0 reached the gallery is contradictory in the project's own notes and is **not resolved here**: no authorisation is invented and no person is credited with the publication without evidence.
