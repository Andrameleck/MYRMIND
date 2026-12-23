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
   - path: as in the archive, NFC-normalised, `/` as separator; an absolute path, `..`, an empty segment, a leading `./` or a backslash **fails**; two entries with the same path **fail**;
   - order: by the UTF-8 bytes of the path;
   - text: for each file `"<SHA-256 hex of the content>␠␠<path>\n"`; the fingerprint is the SHA-256 of the concatenation (UTF-8);
   - no exclusion. The variant **`content-v1-without-build-json`** leaves out `extension/engine/build.json` only; it is always recorded under that name, next to the hash and content of `build.json` itself, and is **never presented as the content hash**.
   A change of method creates a new algorithm name; records keep the name they were made with.

## Rules checked (`check`)
- each record is well formed and its `id` matches its body;
- identifiers are unique; every `install`, `publish`, `verify` has a `build` record of the **same archive hash**;
- a `publish` of a `dirty` build is refused; an `install` reports the version of its build;
- `buildJson.value` agrees with the record (version, commit, dirty);
- with `--git <ref>`: each build commit must be an ancestor of `<ref>` (`git merge-base --is-ancestor`), that is, reachable and identifiable.

## Procedure (local; the person decides what to keep and commit)
```
node scripts/delivery/record.mjs hash dist/curia-X.Y.n.vsix                 # archive hash and both content fingerprints, nothing written
node scripts/delivery/record.mjs build dist/curia-X.Y.n.vsix --dir <dir>    # prints the build record and writes a NEW file in <dir>
node scripts/delivery/record.mjs event install --archive <sha256> --details '{"installedVersion":"X.Y.n","client":"code 1.x","userData":{"unchanged":true}}' --dir <dir>
node scripts/delivery/record.mjs check <dir> --git origin/dev
```
Where records are stored (for instance a `deliveries/` directory of the repository, or outside it) is a decision left open; nothing here creates or commits such a directory.

## Verified on existing artifacts (23 December 2026, records kept outside the repository)
| File | Version | Commit | Archive SHA-256 | `content-v1-without-build-json` |
|---|---|---|---|---|
| `curia-0.6.0-before-20261222224215.vsix` | 0.6.0 | `ed83389f…` | `b1260d2a…0b66f` (same as the copy retrieved from the gallery) | `046feec4…` |
| `curia-0.6.0.vsix` | 0.6.0 | `0b6ebfbb…` | `01bf5c35…3129` | `046feec4…` (**identical**) |
| `curia-0.6.1.vsix` | 0.6.1 | `e9d1c1f8…` | `70472a6e…4926` | `d2e97e76…` |
The two 0.6.0 archives differ **only** by `engine/build.json`, now shown by a deterministic method instead of a file comparison. All three commits are reachable from `origin/dev`. The historical contradiction about how 0.6.0 reached the gallery is **not resolved by these tools**; they record what an artifact is, not who published it.

## Limits
- ZIP64 and encrypted archives are refused; the reader trusts the central directory.
- The content fingerprint proves that two archives distribute the same files, not that the files are correct.
- `declared` and `authorisation` are statements; the tools check their presence, not their truth.
- Nothing prevents a person from deleting a record file; the immutability is detected (identifiers) and enforced against overwriting by the tools, and in practice by Git history when records are committed.
