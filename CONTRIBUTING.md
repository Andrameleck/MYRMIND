# Contributing

MYRMIND is an experimental project maintained by one person. Contributions are welcome as issues and pull requests; the maintainer decides what is merged. The permanent rules of the repository are in [AGENTS.md](AGENTS.md) (French) and apply to every contributor, human or tool.

## Workflow
- One branch per issue, named `<issue number>-<subject>`, created from `dev`; pull requests go to **`dev`** and are linked to their issue. `main` is changed only at the maintainer's explicit request.
- Commit messages describe the change. No intermediate version number in branch names, commit messages or pull request titles; no tag or release for an intermediate version.
- Merge only after review and a green CI on the exact commit.

## Tests
`npm test` (the full suite), `npm run typecheck`. Tests use **fake data only**; nothing destructive on real data; no real model call and no real credential. A change that touches the engine needs a test that fails without it.

## Documentation
- Reference pages are in English under `docs/science/`, `docs/technical/`, `docs/user/`, `docs/diagrams/`; design notes, balances and decisions may be in French.
- Say what is *implemented*, *tested* or *designed*; never present a hypothesis or a resemblance as a result. Keep the positioning: MYRMIND is an open-source, provider-independent tool for orchestrating agents powered by large language models, exploring when, how, and whether AI agents should work together; cognitive efficiency is a research objective, not a demonstrated benefit.
- Figures are generated: edit `scripts/docs/diagrams-*.mjs`, then run them; `node --test scripts/ci/test-diagrams.mjs` checks that the committed files match.
- Links are checked by `node --test scripts/ci/test-docs.mjs`; bibliographic keys by `test-bibliography.mjs`.
- Changes to the embedded README (`vscode/README.md`), to interface texts or to distributed documentation are **separate pull requests**: they change the packaged extension and need a delivery decision.

## Versions and data
Functional changes carry the new version and a changelog entry in the same pull request; documentation-only or test-only changes do not change the version. User data is never replaced by an update. See [AGENTS.md](AGENTS.md).

## Security
Report vulnerabilities as described in [SECURITY.md](SECURITY.md); do not publish credentials or details.
