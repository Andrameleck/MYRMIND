# Experimental knowledge: what exists, with its scope

This page lists what was observed or measured, **with version, conditions and limits**, and keeps the levels apart: deterministic tests, simulations with substitute models, functional trials with real models, exploratory comparisons, controlled comparisons, scientific validations. **No controlled comparison and no scientific validation of any organisation or optimisation exists.** Exploratory observations exist and are summarised below without being turned into general claims. Historical results are kept as recorded, including their corrections; the bench repository (`MYRMIND-BENCH`, local) holds the raw data.

A result obtained on an earlier version of MYRMIND says nothing definite about the current code: versions are given for that reason. In particular, **0.3.x predates the current architecture** (the HIVE and TEAM described in [hive.md](hive.md) are rewrites).

## 1. Summary

| # | Level | Subject | Version | Scope in one line | Where |
|---|---|---|---|---|---|
| E1 | deterministic tests | engine, strategies, HIVE rules (signals, thresholds, hysteresis, patience, seeds) | 0.6.1 | 497 tests, no model | `scripts/ci/` |
| E2 | simulation, substitute models | HIVE liveness and patience (#37, #62, #65) | 0.5.x | accelerated time, no real call | `bilan-0.6.0.md` §3; bench `results/hive-liveness-37/` |
| E3 | functional trial, real model | one HIVE mission, final check | 0.3.71 | one run, one scenario | bench `results/essai-hive-0371/` |
| E4 | functional trial, real model | SOLO on HydroSim, cost breakdown | 0.4.0 | one run | `audit-adaptive.md`; bench `docs/essai-solo-040.md` |
| E5 | **exploratory comparison** | four organisations building HydroSim | **0.3.71** | one run each, one model, one scenario | bench `results/palier1/` |
| E6 | functional probe, real model | context optimisations (ADAPTIVE): cache probe 1A | 0.5.x | one run, 15 calls; **negative** | `bilan-0.6.0.md`; bench `results/sonde-1A/` |
| E7 | replay without model | ADAPTIVE `off` versus `observe` | 0.5.x | byte-identical in 10 of 10 replays | `bilan-0.6.0.md` |
| E8 | security experiments | credential separation (F0, F1, F1b) | 0.6.0 code | stand-in client, sentinels | `docs/idees/securite-identifiants-61-*.md` |
| E9 | protocol only | native client versus orchestrated (#58) | — | **not run** | `docs/idees/protocole-comparaison-natif-58.md` |

## 2. Details and limits

**E2 — HIVE liveness and patience.** Substitute model, accelerated clock (×20 to ×100), no real call. After the correction of the patience (PR #65, 0.5.7): premature stops at one agent fell from 6–19 % to 2–4 %, and from 40–79 % to 2 % at very low receptivity; 60 consecutive slots out of 60 succeeded (30 out of 60 before); calls, agents, epochs and mission time were equivalent to a counterfactual with very wide patience. These rates are **not** rates with real models; validated by the maintainer within that experimental perimeter.

**E3 — one HIVE mission, final check.** `feature-development`, `gpt-6.1-sol`, low effort, managed modality, fixed routing, new project and memory; SUCCESS in 79.7 s, 4 model calls, 59,951 weighted tokens (47 % coordination). It validated the correction of the final check on that case. One run, a case where checking was possible and succeeded; not a comparison.

**E4 — SOLO cost breakdown.** One call on HydroSim: 12,129 input and 13,110 output tokens, 77,679 weighted tokens, of which 84 % for output (a single run, hypothesis to confirm).

**E5 — exploratory comparison on HydroSim (version 0.3.71, earlier architecture).** Four missions, one per organisation, same model (`gpt-6.1-sol`, low effort), managed modality, fixed routing, empty folder plus `SPEC.md`, hidden evaluation out of 95 objective points.

| | SOLO | DELEGATION | TEAM | HIVE |
|---|---|---|---|---|
| Objective score /95, as first evaluated | 89 | 89 | 91 | 89 |
| after correcting the test environment | 91 | 91 | 91 | 89 |
| evaluator v2 (graphs read in a browser) | 95 | 95 | 95 | 92 |
| Model calls | 1 | 31 | 19 | 10 |
| Weighted tokens | 57,082 | 772,780 | 558,356 | 339,065 |
| Share outside production | 0 % | 37 % | 59 % | 58 % |
| Engine status | WAITING_USER | BUDGET_EXHAUSTED | PARTIAL | FAILED |

Recorded corrections: the sandbox used by `npm test` did not resolve `localhost`, which distorted two of the four organisations, and the first evaluator did not execute the pages in a browser. For the same functional success after correction, the cost differed by about one order of magnitude, with no visible gain in objective score for the organised modes. The 11 messages of TEAM were all in template form. **Limits:** one run per cell, one model, one scenario, no inference; evaluator and sandbox corrected after the fact; the architectures are those of 0.3.71, **not** the current HIVE or TEAM; coordination cost is confounded with the model. The result suggests a question (when does organisation pay for its cost?), it does not answer it.

**E6/E7 — context optimisations.** The three ADAPTIVE mechanisms (`context`, `selection`, `differential`) are implemented, instrumented and **off by default**. `off` and `observe` give identical bytes (10 of 10 replays). The cache probe 1A (one run, 15 calls, 397,423.6 weighted tokens, one provider, one client, low effort, this access path) found no cache attributable to content and no effect of stable ordering: **negative result, not generalisable**. `selection` was barely exposed (4 `reply` calls out of 81 in the journals) and `differential` has nothing applicable (no real provider declares context retention). **No saving is demonstrated and none of the three is recommended `on` by default.**

**E8 — security experiments.** Properties of separation between a client and its tools, measured with a stand-in client and synthetic secrets; not performance results (see issue #61).

## 3. What the experimental record does not allow
Any claim that one organisation is better, that an optimisation saves tokens, that a parameter value is optimal, or that HIVE's mechanisms work with real models at the rates of E2. Open questions and the hypotheses to test are in [parametres-et-formalismes.md](parametres-et-formalismes.md) and [benchmark.md](../benchmark.md).
