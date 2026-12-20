# Unimplemented options

> **Historical.** Written for the original implementation; the options below are not implemented and some no longer apply to the single engine.


These are proposals, not available settings or commitments. Current behaviour is documented in [modes](historique/modes.md) and [architecture](architecture.md); the [benchmark protocol](benchmark.md) states what can be studied now. No organisational change is justified by a MYRMIND performance result yet.

| Option | Purpose | Dependency, limit or trade-off |
|---|---|---|
| Standard mission export | Record versions, prompts, allocation, usage coverage, durations and events in a reusable format | Does not establish correctness; sensitive project content needs deliberate handling |
| Benchmark runner with independent checks | Reproduce matched four-mode comparisons and stop at declared limits | Needs clean project/session state, external checks and complete accounting; experiments consume resources |
| Separate communication, tickets and trace switches | Test causal effects through controlled ablations | Change instructions with the tools; otherwise failures may reflect references to missing tools |
| Per-worker forum identities for API agents | Give API workers the same identity separation as external clients | Depends on per-worker MCP routing; a shared orchestrator process currently weakens role enforcement |
| Restrict Team `decision` to its orchestrator | Align server permission with the intended hierarchy | More arbitration may increase latency and calls; do not infer a quality improvement |
| Detect or prevent writes outside task ownership | Reduce interference in a shared working tree | Assignment overlap checks do not police writes; separate worktrees add merge costs and cannot isolate every external effect |
| Hard resource limits covering all worker paths | Make a declared allowance enforceable | Delayed usage events and interruption can leave partial work; Hive's warning to an overspending agent is not a cap |
| Evidence labels and provenance for shared claims | Distinguish hypotheses, observations and verified results | Hive already records discovery/deadend/verified traces; a general claim-level provenance system does not exist |
| Allocation informed by measured outcomes | Compare profile-based choices with observed success and cost | Requires mission data and enough comparable tasks; small samples can reward noise |
| Explicit model-family metadata | Separate model diversity from provider diversity | Family names are an imperfect proxy for independent errors; cataloguing alone does not demonstrate benefit |
| Editable policies for Solo, Delegation and Hive | Expose policy editing consistently with Team | More experimental freedom also creates more confounding and maintenance |
| Optional container isolation | Reproduce a tool environment and contain installed dependencies | Requires toolchains and controlled mounts/network; adding a container alone is not a complete security boundary |

Start with export and a small benchmark pilot. Add ablation controls if complete-mode results warrant an explanation. Evaluate enforcement or allocation changes against observed failures rather than an assumed advantage of hierarchy, more agents or stigmergy. Developer-day and token-saving estimates are omitted because no measurements support them.
