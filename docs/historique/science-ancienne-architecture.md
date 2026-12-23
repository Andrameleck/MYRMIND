# Research basis of the retired architecture (historical)

> **Historical page.** This is the "Research basis and limits" page as it stood before the architecture was replaced (its tables describe `forum/*`, a Hive with a remaining orchestrator, tiers and file observation, all retired). It is kept unchanged as a record. It does **not** describe the current architecture: for that, see [docs/science.md](../science.md) and [the HIVE documentation](../organisations/hive.md). The current page keeps the literature findings, which do not depend on the implementation.


MYRMIND compares organisations of LLM agents. No controlled comparison of its four modes is available, and no cited study evaluated MYRMIND. The literature below motivates hypotheses; it does not establish a preferred mode. This is a focused selection, not a systematic review. See the [benchmark protocol](../benchmark.md) for experiments and [modes](modes.md) for implemented behaviour.

## Concepts and their implementation

The distinction between an executable rule and a prompt instruction matters more than the biological metaphor. La Malfa et al. [22] caution against applying multi-agent terminology without specifying agency, environments and coordination.

| Concept | Representation in MYRMIND | Difference or limit | Testable hypothesis |
|---|---|---|---|
| Hierarchical coordination | Delegation assigns work through an orchestrator; Team adds grades and direct communication | Most choices of decomposition and review follow prompts; an orchestrator remains in Hive | Does central arbitration reduce integration failures enough to pay for its calls? |
| Blackboard [12, 14] | Shared forum, spec and tickets in Team/Hive | No general controller activates specialists from arbitrary board content; Hive assigns the next eligible queued task | Do shared records reduce repeated investigation? Requires a memory ablation |
| Stigmergy [16] | Hive observes file changes and exposes relevant traces on tool calls | File observation uses metadata, not semantic analysis; direct messages and central arbitration remain | Does exposing relevant changes prevent duplicate or conflicting work? Requires a trace ablation |
| Cognitive stigmergy [17] | Agents deliberately read and update symbolic artifacts: findings, dead ends, tickets | These are engineered records, not evidence of emergent intelligence | Do explicit records improve recovery when an agent changes? |
| Transient markers [18] | File changes can mark discoveries/dead ends as faded | No time decay. The exception compares trace authorship with the inferred task owner, not the actual writer; another agent can reinforce a trace | Does fading reduce reliance on obsolete claims without hiding useful ones? |
| Shared external memory [13] | Specs, tickets and a short lessons file survive agents | No trained memory, similarity retrieval or measured learning; relevance and truth are not guaranteed | Does retained memory help a fixed task sequence compared with reset memory? |
| Model routing [11] | Orchestrator selects from model profiles; Hive queue uses declared model tiers | No trained router or empirical allocation optimiser; provider diversity does not establish model diversity | Does profile-based allocation beat a fixed model at matched resources? |
| Independent validation [1, 2] | Hive requires a different declared checker name; Team requests cross-provider review in its policy | Checker names are not authenticated; another agent may use the same model. A declared command is not executed by the server; a pass does not prove correctness | Does independent checking catch more defects than self-review with tests? |

Implementation anchors: `claimable`, `sense`, `evolve`, `check` in `forum/hive.mjs` *(code retiré avec l'ancienne architecture)*, `forum_team` and board records in `forum/server.mjs` *(code retiré avec l'ancienne architecture)*, model profiles and tiers in `lib/config.js` *(code retiré avec l'ancienne architecture)*, and the [enforcement table](../architecture.md#enforced-or-asked). The [mode diagrams](modes.md) describe these mechanisms without implying their effectiveness.

## What remains a hypothesis

MYRMIND has no measured quality, latency or token advantage for any mode. Shared memory may preserve mistakes; direct messages may spread them; independent reviewers may share blind spots. More agents can add interference. The [protocol](../benchmark.md#confounders) therefore compares complete modes first and reserves causal claims about memory, traces or hierarchy for controlled ablations.

Personality and tone are presentation features. No source consulted here establishes that they improve results. Character counts, debate thresholds, tier mappings and advisory team sizes are engineering choices, not values derived from these papers. Token minimisation is an objective in instructions, not a validated optimiser.

