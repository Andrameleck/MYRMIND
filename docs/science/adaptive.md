# ADAPTIVE

ADAPTIVE is the set of **mechanisms meant to improve cognitive efficiency**: the value produced relative to the resources spent. Efficiency is *not* blind minimisation of tokens: the best action may be to use no model, run a deterministic procedure, give a smaller or better-chosen context, use a cheaper or stronger model, use fewer agents, not delegate, or verify more. At version 0.6.1 ADAPTIVE is mainly **instrumentation**; **no saving has been demonstrated**. Do not confuse it with `routing: adaptive` or `cognition: adaptive` (settings of how a strategy decides; see [parametres-et-formalismes.md](parametres-et-formalismes.md)).

## 1. The problem
Without measuring, one cannot know whether an organisation, a context, or a model choice is worth its cost. ADAPTIVE first has to answer: *what happened, what did it cost, and what would a mechanism have recommended*, before anything is allowed to act.

## 2. Principles
1. **Three states per mechanism and mission** (`params.adaptive`): `off` (default; the mechanism writes no recommendation. The general instrumentation of principle 3 is independent of this state and still produces its events), `observe` (the mechanism writes a recommendation, applied by nothing and read by no decision), `on` (may apply). Do not confuse the **unimplemented ADAPTIVE mechanisms** `routing`, `estimation`, `verification` with the routing and checking that CORE already performs: the latter exist and run; only the adaptive *layer* that would recommend or change them is absent. A mechanism not implemented **cannot** be set `on`: the mission is refused (`checkAdaptive`).
2. **Three things kept apart**: the recommendation (`recommendation.recorded`), the decision the existing mechanism really took (`efficiency.decision`), and the later outcome (`recommendation.outcome`). A gain is never stated as saved; an estimate is marked theoretical and the outcome says `unmeasured`.
3. **Instrumentation (general, independent of the mechanisms' states)** (journal format 2): `operation.result` for what the engine ran (a check or a deterministic activation: outcome `completed/failed/refused/unavailable/unknown`; `admissible` only for a passing, non-trivial check; origin of failure with certainty; a deterministic operation uses no tokens), and `efficiency.decision` for the decisions of routing, loop, plan, team, population and intent in one common form. For older journals, decisions are *derived* and marked so.
4. **Admissible observations only** enter estimates (`counted`); everything seen stays on record with the reason for exclusion.
5. **A recommender is read-only**: it queries a database that SQLite itself keeps `query_only` during the call.

[![ADAPTIVE: instrumentation, decisions and feedback](../diagrams/current/adaptive-flow.svg)](../diagrams/current/adaptive-flow.svg)

*Reading the figure:* the engine always records its decisions and the results of its operations (instrumentation). Only for a mechanism in `observe` does a recommender add a recommendation, which no decision reads; the later outcome is attached to it with its gain marked unmeasured. Nothing in the figure is applied unless a mechanism is `on`, which only the three implemented mechanisms allow.

## 3. Mechanisms: implemented or not
| Mechanism | Purpose | Implemented | Default |
|---|---|---|---|
| `context` | order of the blocks of a call's context | yes (#28) | off |
| `selection` | which parts of the code a call shows, by the information need of the action | yes (#29) | off |
| `differential` | files already held by a kept conversation are named, not repeated (repairs only) | yes (#30) | off |
| `routing` | which resource for an activation | **no** | off |
| `estimation` | expected cost of an activation | **no** | off |
| `verification` | which check, how far | **no** | off |
Note the distinction: the **existing** routing (`core/router.mjs`, `core/routing.mjs`) works and chooses by utility; the ADAPTIVE `routing` mechanism would *recommend alternatives* and is not implemented.

## 4. Foundations
Cost-aware model choice (FrugalGPT, RouteLLM, Hybrid LLM), position effects in long contexts (Liu et al. 2023), prompt compression, rank fusion (Cormack 2009), Thompson sampling (Russo 2018) are the candidates named in the founding documents; at *metadata* level here, except Cormack 2009, read **in full** (its reciprocal rank fusion is **not implemented**), and FrugalGPT, Liu et al. 2023 and Russo 2018, read **in part** (level P; see [bibliography-notes.md](bibliography-notes.md): FrugalGPT's cascade uses a *trained* scorer, which MYRMIND does not have), and **no trained router or compression is implemented**. Implemented formulas relevant to estimation: the competence/quality smoothed rates and the delegation benefit (documented in [parametres-et-formalismes.md](parametres-et-formalismes.md); see issue #93 for the questions on the three estimators). ADAPTIVE adds no formula of its own beyond the weighted-token accounting of CORE.

## 5. Hypotheses and limits
- *Hypothesis*: a recommendation that was observed to be better could be turned on. *Not established.*
- Vocabulary: *instrumentation* (events always produced), *observation* (admissible measurements), *recommendation* (`observe` only), *decision* (what the existing mechanism applied), *outcome* (result later recorded, gain `unmeasured`).
- `observe` costs journal events; `off` and `observe` were byte-identical in decisions on 10 of 10 replays (E7).
- Weighted tokens are an accounting unit; savings in them may not be savings in time or money (cache reads weigh 0.1).
- The three optimisations that exist were not shown to save anything (E6: one probe, negative).

## 6. Map to code and tests
`core/adaptive.mjs`, `core/events.mjs`, `core/context-order.mjs`, `core/context-selection.mjs`, `core/differential.mjs`, `core/measures.mjs`, `core/value.mjs`; tests `test-adaptive.mjs`, `test-context-order.mjs`, `test-context-selection.mjs`, `test-context-differential.mjs`, `test-differential-selection.mjs`, `test-value.mjs`. Existing French pages: [../connaissance/](../connaissance/README.md), [../audit-adaptive.md](../audit-adaptive.md).

## 7. Experimental results
E6: probe 1A of the cache (one run, 15 calls, 397,423.6 weighted tokens): **no saving demonstrated**; E7: replay equivalence; #58 comparison protocol exists, **not run**. Details and limits: [experiments.md](experiments.md).

## 8. Perspectives
Which estimates of cost and value are precise enough to decide? Is observed context optimisation worth its overhead? Can a deterministic procedure replace a cognitive call safely, and how is that verified? All open.
