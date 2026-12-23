# MYRMIND-BENCH

MYRMIND-BENCH is a **separate repository** (local, no remote at the time of writing) used to run experiments on MYRMIND. It is **not** part of the distributed product, and its results are not a feature of MYRMIND.

## 1. The problem
Claims about organisations (does delegation help? does a thresholded swarm?) need experiments with a **fixed specification, independent evaluation, controls, repeated runs, and recorded conditions**, otherwise anecdotes pass for evidence. The bench exists to make the questions testable. It does not say the answers.

## 2. Structure and experimental cycle
| Directory | Role |
|---|---|
| `docs/hydrosim-spec.md` | the specification given to the agents (HydroSim, a scientific application) |
| `datasets/`, `reference/` | synthetic datasets with fixed seeds; an independent scientific implementation reserved for the evaluator |
| `scenarios/` | five levels (simple fix, feature, full application, complex maintenance, cognitive continuity); reproducible starting projects |
| `evaluation/` | independent evaluators (functional, scientific, robustness, architecture, interface, documentation) running candidate code in a sandbox |
| `runner/` | randomised plan, execution against `app/cli.mjs` of MYRMIND, journal reading, a **substitute provider** (no real model), estimation of budget caps |
| `protocols/` | campaigns, per-run authorisation guard (no real model call without a written authorisation file) |
| `analysis/` | statistics, tidy tables, reports, Pareto fronts |
| `results/`, `native/` | recorded runs and security experiments (F0, F1, F1b, local-provider step) |

[![Cycle: hypothesis, scenario, treatment, measure, conclusion](../diagrams/current/bench-cycle.svg)](../diagrams/current/bench-cycle.svg)

*Reading the figure:* an experiment goes from a hypothesis to a scenario, a treatment run, a measure and a conclusion that may be negative; the conclusion feeds the next hypothesis. The conclusion states what was measured, not more.

[![MYRMIND and BENCH: what is distributed, what is not](../diagrams/current/bench-relation.svg)](../diagrams/current/bench-relation.svg)

*Reading the figure:* the product (the extension) and the experimental infrastructure (BENCH) are separate; BENCH drives the product through its command line and reads its journals; it is not distributed with the product.

## 3. Principles
1. A **hypothesis** states what would be observed; a **scenario** and a **treatment** (organisation, model, configuration) are fixed before running; **measures** and **evaluators** are independent of the agents.
2. Every run records MYRMIND's **version and exact commit**, schema, organisation, modality, session policy, ADAPTIVE modes, models and providers, conditions. **Past experiment metadata are never rewritten.**
3. No real model call without explicit agreement; a **stand-in provider** is used for engine tests.
4. **Negative and null results are kept.** Corrections of evaluators are recorded as corrections, not as replacements.
5. A trial is not a benchmark: a single run per cell, one model, one scenario is **exploratory** and says nothing about variance.

## 4. Foundations
Reporting and reproducibility practice in machine learning and agent evaluation (Henderson et al. 2018; Bouthillier et al. 2021; Kapoor et al. 2024) and the ODD protocol for describing simulations (Grimm et al. 2020) are candidate references, at *metadata* level except Henderson et al. 2018 and Kapoor et al. 2024, read in part (level P: motivation for repeated runs, significance reporting and cost-controlled comparison, not a required number of runs); the bench does not yet follow them formally.

## 5. Hypotheses and limits
Confounders not controlled in the existing runs: single model, single scenario, one run per organisation, evaluator revisions between runs, sandbox issues, earlier architecture (0.3.x). Results **do not generalise** to other models, tasks or versions. The substitute provider checks the engine, **not** model behaviour.

## 6. Results available
Listed with level, version and limits in [experiments.md](experiments.md) (E2–E9): HydroSim exploratory comparison (E5), HIVE liveness simulations (E2), single real missions (E3, E4), cache probe (E6), credential-separation experiments (E8). **No controlled comparison of the four organisations exists.**

## 7. Perspective: a deterministic integration bench
Preliminary results show that Claude Code 2.1.332 and Codex CLI 0.172.0 accept a local-provider configuration and send requests to it on the API path (see [the study](../idees/securite-identifiants-61-fournisseur-simule-et-f2.md)). A scripted provider could become a **technical integration test** infrastructure (protocols, tool calls, errors, sessions, permissions, accounting, confinement, client version changes). It would **not** simulate model intelligence and could not measure model quality or cognitive efficiency. A minimal case is to be established before any general infrastructure (a protocol is prepared separately, not run).

## 8. Map
Bench repository README and `protocols/protocole.md`; in this repository only the documentation and the tests of the engine that the bench drives.
