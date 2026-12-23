# SOLO

SOLO is the organisation with **one decision unit**: one agent, no sub-agent, no message to another agent. It is not a trivial baseline: a single agent can be activated many times, and what makes it work is the loop around it (produce, check, repair, remember), most of which is deterministic.

Marks: *implemented*, *tested*, *engineering choice*, *designed*, *not evaluated*.

## 1. The problem
Many tasks do not need several agents. Splitting them costs calls and context, and agents of one model share its blind spots. SOLO answers: how far can one agent go if the engine supplies what a single model lacks, namely an **independent check** it did not write, a **stop rule**, a **memory** of failures, and a **limit** on resources? It is also the reference point against which any other organisation should be compared.

## 2. Principles
1. One unit of decision: the rule `rules.mjs` refuses a second agent and a second **model** call at a time. Tools and scripts may run beside it.
2. The agent produces; the **engine runs the check**, without a model, in a confined copy, and records what it measured (`check.recorded`: pass, code, diagnosed origin, failure signature, counts of passing and failing tests).
3. The engine **decides** without a model (`core/loop.mjs`): `accept`, `repair` or `stop`, with a *kind*, a reason and a certainty. A decision is made once per checked revision, so a restart decides nothing twice.
4. What was learned is kept without a model (a failure, a repaired failure) and given back compactly to the next activation; the history is summarised, not replayed.
5. The origin of a failure (`product`, `environment`, `permission`, `unknown`) is stated only on a positive sign (`core/diagnosis.mjs`); otherwise it is **not established**, and the agent is told not to assume it.

[![SOLO resolution loop](../diagrams/current/solo-loop.svg)](../diagrams/current/solo-loop.svg)

*Reading the figure:* a single agent repeats act → check → decide. After each check the loop either stops (satisfied, budget, no progress, repeated error, environment, permission, human, unknown) or repairs and goes round again; the limits on repairs, repetition and stagnation are those of §5.

## 3. Foundations and MYRMIND's adaptation
| Idea | Source (concept only) | Status here |
|---|---|---|
| Acting with observation | Yao et al. 2022 (ReAct) | the loop alternates a model action and an engine observation; MYRMIND does not reproduce ReAct's prompting |
| Reflection after failure | Shinn et al. 2023 | the repair prompt carries a summary of the failures; no claim to the method |
| Self-correction without external feedback is weak | Huang et al. 2024 | motivates **using an engine check instead of asking the model to judge itself** |
| Models favour their own outputs | Panickssery et al. 2024 | motivates the "proof" levels and an independent check |
All sources are at *metadata* level in this repository except where [scientific-matrix.md](scientific-matrix.md) says otherwise; none supplies a formula. The thresholds below are **engineering choices**.

## 4. Implemented rules
Decision `decide({checks, budget, limits})`, in this order: no non-trivial check at all → stop `human`; last check passed → `accept` (`satisfied`, with the proof level); origin `environment` → stop; origin `permission` → stop (the loop never widens permissions); remaining budget below `budgetMargin × average cost per call` → stop `budget`; no model call left → stop `budget`; same failure signature `repeatLimit` times in a row → stop `repeated-error`; `regressionLimit` successive regressions or `stagnationLimit` stagnations in the counts → stop `no-progress`; `maxRepairs` reached → stop `no-progress`; origin unknown after `unknownRepairs` → stop `unknown` (uncertain); else `repair`, asking to change approach when the same failure has come back twice.

| Parameter | Default | Meaning |
|---|---|---|
| `maxRepairs` | 4 | repairs before a stop |
| `repeatLimit` | 3 | same failure signature in a row |
| `stagnationLimit` / `regressionLimit` | 2 / 2 | repairs without improvement / making it worse |
| `unknownRepairs` | 2 | failures of unknown origin tolerated |
| `budgetMargin` | 1.5 | an attempt must fit 1.5 average calls |
A mission may override them (`params.loop`). They bound the loop; they are **not calibrated**.

Acceptance only means *the check passed*: the proof level says whose check it was (`internal-check` = the author's own command, `independent-check` = a command chosen by the person); the person decides acceptance.

## 5. Hypotheses and limits
- A passing non-trivial check is taken as progress; the check may not cover the requirements.
- Counting passing/failing tests requires a recognisable output; otherwise stagnation cannot be measured.
- A single agent has no independent view: SOLO cannot catch a flaw its model does not see, except through the engine's checks.
- Whether the memory of failures reduces calls is a hypothesis; the cost breakdown of one real run is in E4.

## 6. Map to code and tests
`core/loop.mjs`, `core/checks.mjs`, `core/diagnosis.mjs`, `strategies/rules.mjs` (`agent`), `strategies/assign.mjs`; tests `test-solo-loop.mjs`, `test-diagnosis.mjs`, `test-final-check.mjs`. Narrative (French, historical): [solo-boucle.md](../solo-boucle.md).

## 7. When a deterministic procedure beats a model call
Running a test, formatting, applying a known patch, searching files, counting: no cognitive call is needed; the engine runs these as **deterministic activations** (`kind: deterministic`) charged to tool time, not tokens. Whether to replace a cognitive call by a procedure in general is the object of ADAPTIVE ([adaptive.md](adaptive.md)), most of whose mechanisms are not implemented.

## 8. Experimental results
E4: one real SOLO mission on HydroSim, version 0.4.0, with a cost breakdown (one run; no comparison). In E5 (earlier architecture 0.3.71, one run) SOLO used 1 call and 57,082 weighted tokens, with objective score 89→91→95 depending on evaluator version, and ended `WAITING_USER`. These are observations, not a ranking: see [experiments.md](experiments.md).

## 9. Research perspectives
When does the engine's check make a second agent unnecessary? What fraction of calls of a SOLO mission are production, repair, and overhead? Does a better diagnosis of origin avoid useless repairs?
