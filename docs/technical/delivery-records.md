# Delivery records

Tools to describe **which artifact** was built, installed, published or verified, without ever rewriting what was recorded before. Code: `scripts/delivery/` (`zip.mjs`, `records.mjs`, `record.mjs`); tests: `scripts/ci/test-delivery-records.mjs`. Rationale and the historical 0.6.0 case: [docs/idees/tracabilite-livraisons-implementation-proposition.md](../idees/tracabilite-livraisons-implementation-proposition.md).

**What these tools do not do:** they do not build, install or publish anything, do not commit or push, do not write into the repository unless a directory is given, and do not change `scripts/deliver.sh` or the content of a VSIX. A record states facts; it grants no authorisation.

## Records
One JSON file per event, `<kind>-<id>.json`, `schema: "myrmind-delivery-record/1"`. `id` = first 16 hex digits of the SHA-256 of the canonical JSON (sorted keys, no spaces) of every other field, so a modified record no longer matches its identifier. A record is **never overwritten** (the file is created exclusively) and **never edited**: a later fact is a new record.

| Kind | What it says | Required |
|---|---|---|
| `build` | one archive built from one commit | `version`, `commit` (40 hex), `dirty`, `content` (`content-v1`), `contentWithoutBuildJson` (`content-v1-without-build-json`), `buildJson` (hash and parsed value), `archive` (file name only, bytes, number of files), `artifact.archiveSha256`; optional `declared` (tests, typecheck: **stated by the person, not verified**) |
| `install` | the archive was installed into a client | `installedVersion`, `client` (name and version), `userData.unchanged` (from the fingerprint before and after: [scripts/user-data.mjs](../../scripts/user-data.mjs)) |
| `publish` | the archive was published on a channel | `channel`, `authorisation` (reference to the explicit authorisation), optional identifier given by the channel |
| `verify` | a copy retrieved later was compared with the archive | `matches`, `method` |

Every record carries `artifact.archiveSha256`; events point to their build **only by this hash**. A version may have several builds (different archives); an archive may have several events.

## Two fingerprints, never confused
1. **`artifact.archiveSha256`**: SHA-256 of the whole `.vsix` file. It identifies one artifact and changes with any rebuild (timestamps, compression, `engine/build.json`).
2. **Content fingerprint, `content-v1`**: what the archive distributes, independent of compression and of the order of entries.
   - entries: every **file** (directories are ignored), content decompressed;
   - path: as in the archive, NFC-normalised, `/` as separator; an absolute path, an empty, `.` or `..` segment, a backslash or any **control character** (the line separator is a newline: a name containing one could forge a line) **fails**; two entries with the same path **fail**;
   - order: by the UTF-8 bytes of the path;
   - text: for each file `"<SHA-256 hex of the content>␠␠<path>\n"`; the fingerprint is the SHA-256 of the concatenation (UTF-8);
   - no exclusion. The variant **`content-v1-without-build-json`** leaves out `extension/engine/build.json` only; it is always recorded under that name, next to the hash and content of `build.json` itself, and is **never presented as the content hash**.
   The fingerprint covers **paths and decompressed contents only**: not the order of entries, the compression, dates, permissions or other ZIP metadata (the identity of the archive file is its own SHA-256). Refusing more invalid paths did not change the fingerprint of any accepted archive (checked on the three archives below). A change of method creates a new algorithm name; records keep the name they were made with, and an existing fingerprint is never re-interpreted with another method.

## Five different verifications (never confused)
1. **Structural validation** (`check`, `validateRecord`, `validateSet`): the record is well formed. It does **not** prove that the event happened.
2. **Artifact verification** (`verify-artifact <record> <vsix>`, `verifyArtifact`): the archive gives again the hashes, sizes and `build.json` the build record states. Shows that the record describes **this** archive; says nothing of its origin.
3. **Provenance verification** (`check --git <ref>`): the commit named by `build.json` is an ancestor of `<ref>`. It shows the commit exists in the history, **not** that the archive was built from it (`build.json` is written by the build itself).
4. **Installation verification**: that a client really holds that version is observed by the delivery procedure (`scripts/deliver.sh`) and only *stated* by an `install` record.
5. **Publication verification**: a `verify` record states that a retrieved artifact matched; the tools do not retrieve anything.
The registry is **not** a signature or attestation infrastructure: nothing is signed, a person can write a false record, and a textual `authorisation` does not prove that an authorisation exists.

## Rules checked by structural validation
- each record: schema, kind, **real** date (30 February or 25:00 are refused), SHA-256 and commit shapes, identifier matches the body, **no field outside the list of its kind**, bare archive file name (no directory);
- a build: `content.files` = `archive.entries`; `contentWithoutBuildJson.files` = `content.files − 1`; `excluded` is exactly `[extension/engine/build.json]`; the two fingerprints differ; `buildJson.value` agrees with version, commit, dirty;
- events: `details` can never redefine `schema`, `kind`, `createdAt`, `artifact` or `id` (refused when the record is made, and structural fields are written last);
- a set: unique identifiers; file names `<kind>-<id>.json` match the content; one build record per archive (several builds of one version are allowed); every `install`, `publish`, `verify` has a build of the **same archive hash** and is not dated before it; a `publish` of a `dirty` build is refused; the installed or published version equals the build's.

## ZIP reader (strict, scoped to a VSIX)
Supported: one disk, stored and deflated entries, UTF-8 or ASCII names, data descriptors, an archive comment. **Refused on purpose, with a message**: ZIP64, multi-disk archives, encryption, other compression methods, non-ASCII names not flagged UTF-8, invalid UTF-8, truncated or inconsistent structures (counts, offsets, central directory bounds, bytes no entry accounts for), local headers that disagree with the central directory, overlapping entries, wrong CRC-32 or sizes, duplicate names, ambiguous or absolute paths, control characters, more than 20 000 entries, an entry above 256 MiB or more than 1 GiB decompressed in all (checked against the declared size, and inflation is capped). It extracts nothing to disk. A library was not adopted: none is in the repository, a release-integrity tool should not add a dependency lightly, and the supported subset is small and covered by negative tests; this choice can be revisited (a maintained reader would replace `zip.mjs` behind the same function).

## Procedure (local; the person decides what to keep and commit)
```
node scripts/delivery/record.mjs hash dist/curia-X.Y.n.vsix                 # archive hash and both content fingerprints, nothing written
node scripts/delivery/record.mjs build dist/curia-X.Y.n.vsix --dir <dir>    # prints the build record and writes a NEW file in <dir>
node scripts/delivery/record.mjs event install --archive <sha256> --details '{"installedVersion":"X.Y.n","client":"code 1.x","userData":{"unchanged":true}}' --dir <dir>
node scripts/delivery/record.mjs check <dir> --git origin/dev
node scripts/delivery/record.mjs verify-artifact <dir>/build-<id>.json dist/curia-X.Y.n.vsix
```
Where records are stored: see *Two registries* below.

## Two registries
- **Public registry: `deliveries/` at the root of the repository.** Public, non-sensitive events only: `build`, `publish`, `verify` of public artifacts. Files are committed by a person after reading them (the structural validator accepting a record does not make it fit to publish), checked by `scripts/ci/test-deliveries.mjs` (structure, naming, allowed kinds, no private-looking string, a publication cites a reference of the form of a public GitHub URL: the form only, not the existence or validity of the authorisation). See [deliveries/README.md](../../deliveries/README.md).
- **Local registry: `~/.local/share/myrmind-deliveries/` on Linux.** For `install` events and the strictly necessary result of the user-data check, which never go into the repository. It may also hold **copies of build records**, so that it is valid by itself. It is **deliberately outside `~/.local/share/myrmind/`**: that folder is inside the scope fingerprinted by `scripts/user-data.mjs`, so writing there during a delivery would register as a change of the user's data. It is distinct from the public registry and from the engine's data. No existing data is moved and no migration is imposed.
  - **Location (implemented in `scripts/delivery/registry.mjs`; `node scripts/delivery/deliver-record.mjs where` prints it).** Order: (1) the override variable `MYRMIND_DELIVERIES_HOME`, which must be an absolute path; (2) the platform's user-data standard: Linux `$XDG_DATA_HOME/myrmind-deliveries` when `XDG_DATA_HOME` is an **absolute** path (a relative value is ignored, as the XDG Base Directory specification requires), else `~/.local/share/myrmind-deliveries`; macOS `~/Library/Application Support/myrmind-deliveries`; Windows `%LOCALAPPDATA%\myrmind-deliveries`; (3) if no reliable location exists (no home, no `LOCALAPPDATA`), an explicit failure: no guess. The engine's own resolution (`MYRMIND_HOME`) is neither read nor changed, and no data is moved. Only the Linux path is exercised by a real delivery; the other two are tested with fake environments.
  - **Where it may not be.** Never inside the repository, and never inside, around or equal to a folder covered by the data check: the list is **one shared definition**, `scripts/user-data-scope.mjs`, used by `scripts/user-data.mjs` and by the registry (engine data, the old `~/.config` folders, the VS Code stores, the `.myrmind` folders of the known projects; the scope of the check itself was not changed). A descendant, an ancestor and a path reached through a symbolic link are refused; only the path component `..` goes up, so a folder named `..example` is an ordinary name. If the registry of projects exists but cannot be read, the scope is incomplete and the command stops.
  - **Permissions.** Folders and files created now are `0700` / `0600` (POSIX, subject to the system honouring them). An existing folder is **never** changed, only reported when it is looser than owner-only. On Windows no mode is claimed: the inherited access rights of the per-user folder apply and are not checked here.
  - **Written by `scripts/deliver.sh`, step by step (no commit, no network).** Step 3, after the package content is verified and before the installation: `deliver-record.mjs build` (stops the delivery if it fails: nothing is installed yet). Step 7, after the installation, the installed version and the unchanged data are verified: `deliver-record.mjs install` (a failure there does not uninstall: the script reports the delivery **incomplete**, and the attempt stays unfinished until a regularisation names it). If the data comparison differs, the install event is recorded with `userData.unchanged: false` (a finding) and the delivery stops incomplete. Every write first requires a registry that is already sound, and reads it back after writing.
  - **Attempts, history and the current state.** `deliver.sh` makes a key for each run and, after the build record and BEFORE the installation, records an `attempt` (`deliver-record.mjs begin`). Its install event carries the same key (`notes.run`). So the registry can say, apart from each other: the **history** (every attempt of the archive with its outcome, never rewritten) and the **current attempt** (the latest one). An attempt with no install event of its run is `attempt-unfinished`, whether it was interrupted, failed before the installation, or failed after it and before the final record: **an older success is never a proof for a newer attempt.** If no attempt is recorded at all (older records), the latest install event is used. Same-second ties go to the worse outcome.
  - **States** (`deliver-record.mjs status`, exit 0 only for `complete`): `none` (no build record), `build-recorded` (no attempt begun), `attempt-unfinished`, `data-changed` (the latest event of the current attempt declares the data changed: a finding, never complete), `data-unverified` (installation declared, data not verified), `complete` (the latest event of the current attempt says the data is unchanged), `incomplete` (registry unsound). Within one attempt the latest event decides; two successful installations of one archive are two attempts and two install records, each its own.
  - **Automated finding or human declaration.** `userData.source` is `automated-fingerprint` (the script compared the fingerprints before and after) or `declared` (a person). The installed version number alone never says the data is unchanged: a regularisation must state `--user-data unchanged|changed|unverified`, `unverified` (recorded as `null`) is not complete. Status shows which source judged the data.
  - **Idempotence.** The same run key is the same attempt and the same install event (reused, "already-present"); another run is another attempt. A file of the same name with other content, or an unreadable one, stops. Records are never rewritten. The script computes one data result per run; a different one for the same run is an anomaly that stops. A person may declare again about the same attempt (a new finding): that is a new record and the earlier ones stay.
  - **Regularisation.** `deliver-record.mjs regularise --run <key>` records, for the attempt it names, a declaration based on a verification made elsewhere. It needs `--basis` (what was verified, and where), is marked `notes.origin: regularisation` and `userData.source: declared`, requires the build record and an attempt with that key (an old success cannot be used for another attempt), refuses an installed version that differs from the build, and builds and installs nothing. Retention: no record is deleted automatically.
  - **Identity across registries.** A record's identifier is derived from its own content, so a record **copied verbatim** (the same file) from one registry to the other keeps its identifier and its file name, and `check` accepts it in both. A rebuilt or re-dated record would be a different record. Verified by `test-delivery-records.mjs` (two temporary directories, fake archive).
  - **Local validation needs nothing else.** An `install` event is valid when the build record of the same archive is in the same directory: the local registry therefore holds a verbatim copy of the build record. No network access and no public registry are required, and an install event without its build copy is reported.
  - **Never recorded**: contents of user data, secret values, private paths beyond what is strictly needed. The `userData` field of an install event is a boolean computed from the before/after fingerprints, not a list of files.
- Historical records (the three 0.6.x archives) are in the public registry, marked `retrospective`, without construction date (none is established) and without any publication event.

## Verified on existing artifacts (23 December 2026, records kept outside the repository)
| File | Version | Commit | Archive SHA-256 | `content-v1-without-build-json` |
|---|---|---|---|---|
| `curia-0.6.0-before-20261222224215.vsix` | 0.6.0 | `ed83389f…` | `b1260d2a…0b66f` (same as the copy retrieved from the gallery) | `046feec4…` |
| `curia-0.6.0.vsix` | 0.6.0 | `0b6ebfbb…` | `01bf5c35…3129` | `046feec4…` (**identical**) |
| `curia-0.6.1.vsix` | 0.6.1 | `e9d1c1f8…` | `70472a6e…4926` | `d2e97e76…` |
The two 0.6.0 archives differ **only** by `engine/build.json`, now shown by a deterministic method instead of a file comparison. All three commits are reachable from `origin/dev`. The historical contradiction about how 0.6.0 reached the gallery is **not resolved by these tools**; they record what an artifact is, not who published it.

## Limits
- Records of the three archives were re-produced after the reader was hardened: same archive hashes and fingerprints; each build record matches its own archive and none of the others. All 95 archives of `dist/` are still read (none refused); historical archives were not modified, and 0.6.1 was not rebuilt or reinstalled.
- The reader is not a general ZIP library; its refusals are listed above.
- The content fingerprint proves that two archives distribute the same files, not that the files are correct.
- `declared` and `authorisation` are statements; the tools check their presence, not their truth.
- Nothing prevents a person from deleting a record file; the immutability is detected (identifiers) and enforced against overwriting by the tools, and in practice by Git history when records are committed.
