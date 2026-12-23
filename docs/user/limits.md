# What MYRMIND does not do, and what it has not shown

This page is kept short and updated with the facts. It does not replace the reference pages.

## Evidence
- **No measured advantage.** No controlled comparison of the four organisations exists. A few exploratory trials (one run per organisation, one model, one scenario, an earlier architecture) are listed with their limits in [experiments.md](../science/experiments.md); they rank nothing.
- **Cognitive efficiency is a goal.** The mechanisms meant to improve it (ADAPTIVE) are mostly instrumentation; the three context optimisations that exist are off by default, and a first probe showed no saving.
- **Parameters are not calibrated.** Thresholds, weights, half-lives and limits (HIVE, TEAM, DELEGATION, the loop of SOLO) are engineering values, not fitted to data.
- **Scientific sources.** Several mechanisms are inspired by published work; for most, only the metadata of the sources was checked, and for the response-threshold form the full text was not read ([bibliography-notes.md](../science/bibliography-notes.md)).

## Security
- **Credentials of a client (issue #61).** When Claude Code or Codex may use their own tools, the separation between the client's login and the tools it launches is **not established**; a real signed-in session was not evaluated. Keep the default level unless you need those tools. See [SECURITY.md](../../SECURITY.md).
- **Permissions are enforced by the engine for what goes through it**; against a client with its own shell the level depends on the adapter's confinement and can be only advisory.
- Private vulnerability reporting is not enabled on the repository at the time of writing.

## Platform and operation
- Confining Claude Code and Codex needs **Linux and bubblewrap**; elsewhere those clients do not start (API backends and local servers do not need it).
- *Resume* restores the journal and the state, **not** the context a remote model had.
- The token budget counts weighted tokens, which are not a financial cost.
- Knowledge retrieval is by rule and scope; **there is no semantic search**.
- The extension is young: it was exercised against a stand-in for VS Code and a few real runs.

## What it does not try to be
A universal framework or a builder of arbitrary organisations; a model-quality benchmark; a guarantee that several agents beat one. The best choice for a task may be one agent or a deterministic procedure.
