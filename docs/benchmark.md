# Benchmark protocol

**No controlled MYRMIND benchmark is available.** This is a proposed protocol, not a report of gains. Local Hive task histories and protocol probes show execution of mechanisms; they have no matched Solo, Delegation or Team controls, stored cost series or independent outcome dataset.

## Questions and hypotheses

The objective is acceptable quality at a measured resource cost. Report quality, tokens, money and latency separately; there is no justified universal score combining them.

| Mode | Hypothesis to test | Tasks and failure to watch |
|---|---|---|
| Solo | Avoiding coordination reduces cost on small or sequential tasks | Bounded fixes, dependent transformations; missed errors in self-review |
| Delegation | Independent parts benefit from parallel execution | Disjoint modules or analyses with a fixed interface; duplicated context and integration errors |
| Team | Direct communication helps resolve interdependent work | Interface changes and coordinated refactors; debate, idle members and central bottlenecks |
| Hive | Dependency gating and another-agent checking improve integration reliability | Task graphs with intermediate artifacts and blocked successors; queue delays, stale traces, ineffective checks and file collisions |

Each hypothesis can be false. Run **all four modes on each task**, including poorly matched modes, rather than assigning easy tasks to a preferred mode. Definitions and code constraints are in [modes](historique/modes.md).

## What can be tested

| Comparison | Possible now | Interpretation |
|---|---|---|
| Solo / Delegation / Team / Hive | Yes, select the mode | Complete organisations, including their different prompts and tools |
| Team / Hive | Yes | Changes allocation, communication, memory handling, checking and lifecycle together; **does not isolate stigmergy** |
| One model / mixed models or providers | Yes, restrict the catalogue | Record actual model identities, not just provider labels; keep orchestrator and resources controlled |
| Alternative Team policies | Yes, edit the Team policy | Record the exact policy and all other instructions |
| Requested team sizes | Partly, through prompts | Record actual agents and launches; requested size is not an enforced experimental treatment |
| Communication / memory / trace visibility separately | No | Requires switches and matching prompt changes; [roadmap](roadmap.md) |
| Learned allocation / automatic cost optimisation | No | Neither exists |

For debate on one question, add independent sampling plus a vote as a baseline. For divided work, measure dependency and integration errors instead. These answer different questions ([research basis](science.md)).

## Protocol

1. **Freeze tasks and checks.** Start with a pilot spanning small/sequential work, independent parts and interdependent parts. For a larger campaign, select 10–20 tasks before examining mode outcomes. Use hidden tests or expected artifacts outside the writable workspace; syntax alone is insufficient for behavioural correctness.
2. **Freeze the environment.** Record repository commit and initial diff, MYRMIND/dsh/client versions, OS, tools, model identifiers and dates, reasoning levels, allowed model catalogue, permissions, policy and all mode instructions. Start each run from the same project snapshot. Keep secrets out of the report.
3. **Choose the intervention.** Use the same orchestrator and available models for a matched-mode campaign; actual allocation remains an outcome. A fixed-model campaign can reduce that confounding. Publish both designs separately if both are run.
4. **Control interaction and memory.** Provide a complete task and tell agents to proceed without framing or approval questions. Record any human intervention or refusal. Cold-start runs reset `.forum` and relevant `.scratch` state, including `.scratch/lessons.md`; an empty forum alone does not reset memory. Isolate other project/session histories too.
5. **Set limits externally.** Specify wall time and token allowance before running. MYRMIND has no hard token cap: Hive's notification does not stop agents and does not cover every API worker. A runner or operator must enforce stopping and record incomplete artifacts and overruns.
6. **Repeat and randomise.** Randomise mode order within each task; use three or more repetitions for a pilot and size a full study from pilot variability. Publish per-task outcomes and uncertainty; three runs are not evidence of a stable ranking.
7. **Judge independently.** Apply the same hidden checks to every mode after it stops. If a separate evaluator grades quality, blind it to mode and authorship. An internal Hive pass is a process event, not the benchmark ground truth.
8. **Report every attempt.** Include failures, retries, timeouts, permission blocks and manual repairs. Do not retain only completed tasks or the best repetition.

## Confounders

| Factor | Required control or disclosure |
|---|---|
| Prompts and tools | Each mode installs different instructions and tool availability; Team policy is editable. Publish exact texts |
| Allocation and review | Hive pulls the next eligible task by declared tier and requires a different declared checker name; identities are not authenticated. Team/Delegation rely on orchestrator choices. Same provider is not necessarily the same model; different provider is not necessarily an independent model |
| Parallelism | Record actual worker count, model `parallel` constraints, queue time, quotas and provider load |
| Permissions | Claude/Codex/API paths differ. Report commands reviewers could actually execute and any orchestrator fallback |
| Context and tokens | Separate cached input from fresh input and output where recorded; client transcript replay and context compaction differ |
| Persistent memory | Lessons, tickets, previous artifacts, session histories and caches can leak between runs |
| Verification | Tests written or edited by agents, a declarative checker name and a `ran` string do not replace independent checks |
| Task and run order | Model updates, nondeterminism, project familiarity and easier later tasks can look like learning |

A longitudinal memory campaign must compare the same task sequence with memory retained versus reset, across several task orders. Without that control, improvement over time is not evidence that lessons helped.

## Measures

Primary outcomes are **success at a fixed allowance** and **tokens per solved task**, counting resources spent on failures in the numerator. If no task succeeds, report the ratio as undefined alongside zero successes. Compare cost–quality frontiers instead of rewarding an inexpensive incorrect answer.

| Measure | Available source and limit |
|---|---|
| Worker input, cached input, output | Extension usage events for instrumented client paths; input includes cached tokens. Verify coverage before aggregating API workers |
| Orchestrator input/output | Per-request events; cache is not separated |
| Elapsed time, launches, messages, decisions, checks, rejections | Session events and `.forum`/`.scratch`; collection and analysis are manual, without a standard mission export |
| Correctness, integration defects, recovery | Independent evaluator and manual artifact review; not supplied by token counters |
| Monetary cost | External price data or billing records; distinguish cache rates, subscription quotas and local compute |
| Reasoning tokens separately | Not recorded as a separate measure |

For process analysis, label failures using MAST's system-design, inter-agent-misalignment and verification categories ([Cemri et al.](science.md#references)), with explicit annotation rules. Also report duplicate investigation, stale claims, file overwrites, ineffective reviews, dependency violations and unproductive wake-ups. Thread messages alone do not prove which agent caused a filesystem write.

## Running it

There is **no benchmark runner**. A human can run the four modes under these controls and collect the observations manually. The existing extension test *(code retiré avec l'ancienne architecture)* exercises Solo against a mock API; it does not compare organisations. The smoke script *(code retiré avec l'ancienne architecture)* uses real accounts and is not a benchmark.

A future runner might reuse `vscode/session.js` *(code retiré avec l'ancienne architecture)*, but needs isolation, accounting, stop rules and independent evaluation. Fifteen tasks × four modes × three repetitions is 180 runs; no measured MYRMIND token estimate supports predicting their cost. Measure a small pilot before budgeting a campaign. No benchmark or additional model execution was run for this documentation audit.
