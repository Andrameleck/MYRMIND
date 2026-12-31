# DELEGATION

DELEGATION has **one parent agent (the orchestrator) and at most four sub-agents**. The parent decomposes the objective into tasks, hands out mandates, lets sub-agents work alone and in parallel, then integrates and checks. Sub-agents talk only to the parent. The parent also does a task itself when delegating would not pay.

## 1. The problem
Some work splits into parts that can be done independently. Doing them in parallel can save waiting time, but costs planning, contextualisation of each sub-agent, and integration, and introduces the risk that the parts do not fit. DELEGATION asks, per situation: is it worth handing this over?

## 2. Principles
1. **Decomposition** into tasks with dependencies and **write sets** (the files a task may write). Two tasks are *compatible* (independent) when they do not depend on each other and their write sets do not overlap (`strategies/assign.mjs`).
2. **Mandate**: one task and its limits per sub-agent; a sub-agent that used its attempts is archived and the task goes elsewhere.
3. **Isolation**: sub-agents of an open **batch** see a frozen snapshot of the knowledge and their own additions only (`core/knowledge.mjs`, `visible`).
4. **Independent execution**, concurrency bounded by `min(4, maxConcurrent, independent tasks, budget)`.
5. **Consolidation** (`batch.join`): results of the right shape, from the base they were made on, without two hands on the same files, then a deterministic integration check of the whole; a failed join creates a correction task.
6. **Sub-agents do not write to each other**; a blocked sub-agent asks the parent, and only the parent answers.
7. **Decision to delegate or do it directly**: the benefit estimate below.

[![DELEGATION: tasks, dependencies, mandates, consolidation](../diagrams/current/delegation-flow.svg)](../diagrams/current/delegation-flow.svg)

*Reading the figure:* a task is first tested for whether delegating is worth it (the benefit rule of §3); if so it is split into sub-tasks linked by dependencies, each sub-agent receives a mandate (scope and write-set), and the results are consolidated and checked before the mission continues. Independent sub-tasks may run in parallel; dependent ones wait.

## 3. Foundations and adaptation
| Idea | Source | Status here |
|---|---|---|
| Announcing tasks and returning results | Smith 1980 (Contract Net, read in full) | the founding document says it **inspires mandates and returns; no negotiation protocol is adopted**. The paper describes announcement, bids and award by mutual selection, none of which is implemented; a mandate is closest to its *directed award*, without the possibility to refuse (resemblance, not derivation) |
| Limits of parallel speed-up | Amdahl 1967 | cited by the founding document as a reason for caution; **no equation of Amdahl is used**; the makespan below is a greedy schedule |
| Task allocation taxonomy | Gerkey & Matarić 2004 | candidate reference for situating the problem; not implemented as such |
Organisational independence of sub-agents does **not** mean statistical independence (same model) nor security confinement (a sub-agent with native tools needs the confinement of the adapter).

## 4. Implemented formalism: benefit of delegating (`strategies/delegation/benefit.mjs`)
For the ready model tasks, with durations `d_t = max(1, difficulty_t)`:
- `direct = Σ d_t`; `independent` = a subset of mutually compatible tasks; `w = max(1, min(4, maxConcurrent, |independent|))`;
- `parallel = makespan(independent durations, w) + Σ d_t of the others`, where `makespan` is the longest lane of a **longest-processing-time-first** greedy assignment on `w` lanes (a heuristic, not an optimum);
- `gain = timeValue · max(0, direct − parallel)`; `cost = planning + setup · w`;
- delegate if a task is `critical` or needs `peerReview` (another pair of eyes cannot be had from oneself), or if forced (`delegation.direct === false`), or if `gain > cost`.
Defaults `timeValue 1`, `setup 0.3`, `planning 1` (units of one model call). **Not calibrated**; difficulty is a declared integer, not a measured duration. Every decision is recorded with its numbers (`plan.noted` kind `direct`/`delegate`).

| Rule | Value |
|---|---|
| sub-agents | ≤ 4 (`rules.mjs`) |
| planning | one organising call per batch |
| a task refused ≥ 3 times | the parent may split it, once (when `cognition.delegation ≠ rules`) |

## 5. Hypotheses and limits
Time saved is measured in "calls", assuming a call takes `difficulty` units; real latency varies. The parent is a bottleneck and a single point of error. The integration check is only as good as the commands that exist. The benefit estimate is not validated against outcomes (ADAPTIVE would compare recommendation and outcome).

## 6. Map to code and tests
`strategies/delegation/index.mjs`, `strategies/delegation/benefit.mjs`, `strategies/assign.mjs`, `core/batches.mjs`, `core/knowledge.mjs`; tests `test-organisation.mjs`, `test-protocols.mjs`, `test-knowledge.mjs`.

## 7. Experimental results
E5 (earlier architecture 0.3.71, one run, one scenario): DELEGATION used 31 calls and 772,780 weighted tokens (non-production share 37 %), ended `BUDGET_EXHAUSTED`, objective 89→91→95. One run per organisation: no conclusion about delegation in general. See [experiments.md](experiments.md).

## 8. Perspectives
Does the benefit estimate predict real savings? When do consolidation failures cost more than parallelism saves? How does delegating interact with the proof level of each task?
