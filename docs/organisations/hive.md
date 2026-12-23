# HIVE

HIVE is the organisation in which **no agent orchestrates the others**. Agents of equal standing look at a shared environment, decide for themselves whether and what to do, and leave traces that guide the others. The engine decides only how many agents are awake and what two agents cannot both hold. There is no queen and no permanent orchestrator. Autonomy is **bounded**: permissions, budget, checks and rules of the engine apply to every agent.

Status of this page: written from the code of `dev` and the founding document ([models/](../models/), "HIVE", 16 December 2026). Statements are marked as *designed*, *implemented*, *tested* or *not evaluated*. HIVE has **no measured advantage** over the other organisations.

## 1. Educational level

### What problem does it address?
When the shape of a task is not known in advance (explore, build, check, repair), someone has to decide who does what. In DELEGATION or TEAM that someone is an orchestrator agent, which costs calls and is a single point of error. HIVE asks: can the decision be left to each agent, from what it can see, with the cost of coordination staying low?

### How does it work, in one paragraph?
Things that happen (a task proposed, a check refused, a task accepted) leave **signals** on the task: *opportunity*, *error*, *uncertainty*, *validation*… Signals fade with time, but what is still needed keeps a minimum (a red test stays a need however old). Every 30 seconds each free agent **perceives** the signals of the tasks it could take, is more or less **receptive** to each kind of need (builders to building, verifiers to checking…), and **chooses**: an action, or rest. The engine wakes or puts to sleep agents according to the work available and the budget. If nobody acts for too long while work remains, the mission is **suspended**, not failed.

![HIVE loop](../schemas/hive-loop.svg)

### Who acts?
- **Peers**: agents with a profile (generalist, explorer, builder, verifier, archivist). A profile is a set of thresholds, never a fixed job.
- **The engine**: creates the first agent, sizes the population, refuses conflicting holds on files, checks work with deterministic tools when it can, suspends on inactivity. It never chooses an action for an agent.
- **The person**: gives the objective and the limits, and validates.

### A concrete picture
A mission asks for a refactoring. At first one generalist agent exists. It proposes tasks; two are ready and touch different files, so the engine estimates two units of work and wakes a second agent (after two consecutive evaluations above the current size). A task is delivered: its *uncertainty* signal rises, which attracts a verifier-profile agent (low threshold for checking). The check is refused: *error* and *failure* signals are deposited and the author is asked, once, for advice from a peer. When all criteria are met and something deterministic can be run, the engine adds one last check of the whole objective. (This is a description of the mechanism, not of a measured run.)

### When might it be relevant? What are its limits?
It might be relevant when tasks are open-ended and parallelisable; a single agent or a deterministic procedure may do better otherwise. Its limits: more agents mean more calls; the thresholds and weights are **not calibrated**; agents of one model share its blind spots; stigmergy with language models is an adaptation, not a replication of insects.

## 2. Scientific level

### Concepts and their status
| Concept | Source (concept only) | Status in MYRMIND |
|---|---|---|
| Stigmergy: coordination through modifications of a shared medium | Grassé 1959 (*La reconstruction du nid et les coordinations interindividuelles chez Bellicositermes natalensis et Cubitermes sp. La théorie de la stigmergie: Essai d'interprétation du comportement des termites constructeurs*, Insectes Sociaux 6(1), 1959; full title verified in [bibliography-notes.md](../science/bibliography-notes.md)); Heylighen (quoted by the founding document) | implemented as numeric signals on tasks; *cognitive* stigmergy (agents read and write symbolic artefacts) is a design choice |
| Response thresholds: division of labour from individual thresholds to stimuli | Bonabeau, Theraulaz & Deneubourg 1996 and Theraulaz et al. 1998 (the founding document cites the latter for the form of the response function) | threshold-based receptivity; **the exact passage of the 1998 paper has not been read**: the formula is not attributed to it |
| Softmax (Boltzmann) selection with a temperature | general form of probabilistic choice | implemented, temperature fixed at 0.3 |
| Evaporation of traces | ant colony optimisation literature (concept) | implemented as exponential decay; half-lives are engineering choices |
| Homeostasis of the colony size | a regulation idea | implemented as a hysteresis rule; values provisional |
| Direct requests for help | Contract Net (concept of targeted requests; the founding document says it inspires requests, not a negotiation protocol) | implemented as `REQUEST` messages, once per revision |
| Provenance and collective memory | W3C PROV, LLM-wiki and memory-architecture literature (concept) | claims with evidence, statuses derived from evidence |

Sources not read beyond abstract or metadata are marked as such in [science/references.bib](../science/references.bib) (field `note`) and in [science/founding-documents-references.md](../science/founding-documents-references.md). **This section is therefore provisional**: it is not final for any concept whose source is at level M or N.

### Hypotheses
(1) Local perception plus individual thresholds can coordinate work with fewer coordination calls than an orchestrator. (2) Traces on tasks reduce duplicated work. (3) A population that grows and shrinks with the work and the budget wastes fewer calls than a fixed one. None is tested here; each is a hypothesis for the bench.

### Formalisms
All equations, parameters, domains, limit cases and classifications are in [science/parametres-et-formalismes.md](../science/parametres-et-formalismes.md). In brief:

- **Receptivity** (probability that a class of need is "open" for an agent in one epoch): `r = s² / (s² + θ²)`.

  ![receptivity](../schemas/hive-receptivity.svg)

- **Signals**: deposit (capped at 1), exponential decay with half-lives 10 min (activity) and 30 min (exploration); floor recomputed from the real state; diffusion disabled.

  ![signal decay](../schemas/hive-signals-decay.svg)

- **Utility and choice**: `U = Σ wₖ·signalₖ + 0,5·fit − 0,4·cost − 0,2·risk + 0,1·novelty`; softmax over the open candidates **and rest** (utility 0), temperature 0.3.

  ![softmax choice](../schemas/hive-softmax.svg)

- **Population**: `N* = min(Nmax = 8, concurrency, budget slots, max(eyes, work slots))`; +1 after 2 evaluations above, −1 after 3 below.

  ![population](../schemas/hive-population.svg)

- **Patience**: each epoch without action spends `−ln(1 − q)`; suspension when the total reaches `−ln(0,01)`, after 20 minutes, or after a structural block. The residual risk `exp(−Σ)` is the probability, under an independence model, of that run of silent epochs; it is **not** a mission failure rate.

  ![patience](../schemas/hive-patience.svg)

- **Knowledge**: claims with evidence; the status is derived, never written by an agent.

  ![knowledge](../schemas/knowledge-circulation.svg)

Graphs are theoretical illustrations drawn from the implemented functions with the values stated on each figure; they are not experimental results.

### Adaptations specific to MYRMIND and gaps with the design
- Agents are language-model calls with a deterministic rule *deciding first*; a model is consulted for the choice only when the two best utilities are within 0.12, when an uncertainty signal is ≥ 0.7, or when configured (`cognition`: `rules` by default). *Implemented.*
- The design's redundancy term `−ν·redundancy` in the utility is **absent from the code**; classification and follow-up in the [inventory](../science/parametres-et-formalismes.md#2-bis-écarts-entre-la-conception-et-limplémentation). Diffusion of signals and adaptation of thresholds are designed but **disabled**.

## 3. Technical level
Files, functions, events and tests: [technique/hive.md](../technique/hive.md).

## 4. Experimental level
- **Available**: deterministic behaviour tests (same seed, same colony; a small budget stops the mission without cheating; thresholds move profiles differently; signals evaporate but keep their floor; hysteresis of the population; patience and suspension), simulation scaffolding in `sim/`, and the protocol in [benchmark.md](../benchmark.md).
- **Not available**: any comparative result between HIVE and the other organisations; any calibration or sensitivity analysis of the parameters above; any measurement of token savings. Absence of result is stated, not hidden.
- **Hypotheses to test** are listed in the [inventory](../science/parametres-et-formalismes.md#3-paramètres-à-analyser-liste-sans-lancer-de-campagne) (sensitivity, calibration, formalism comparison, robustness, multi-context validation). An invalidated hypothesis would be a useful result.
