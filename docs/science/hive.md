# HIVE

HIVE is a **decentralised organisation with bounded autonomy, regulated by a common deterministic engine**. Agents of equal standing perceive a shared environment and each one decides, by the same rule applied to its own profile and its own local perception, whether and what to act on. There is **no queen and no permanent orchestrator agent**: no agent assigns work to another. This does **not** mean there is no central mechanism: the engine applies common admissibility rules, regulates the population, recruits and wakes agents, routes cognitive resources, runs deterministic operations, resolves conflicts, validates, and suspends or ends the mission.

Status of this page: written from the code of `dev` and the founding document ([models/](../models/), "HIVE", 16 December 2026). Statements are marked *designed*, *implemented*, *tested* or *not evaluated*. HIVE has **no measured advantage** over the other organisations; what was observed is in [experiments.md](experiments.md).

## 0. Vocabulary
- **Agent**: an identity with a state (*awake* or *dormant*), a profile and a history (its activations, observations, messages). It persists across calls and keeps its identity when woken.
- **Activation**: one turn of an agent, or of the engine itself, on an action; it mobilises a cognitive resource (a model call) **or** a deterministic one (a check, a script). An agent is *not* a model call.
- **Profile**: a set of thresholds and weights (generalist, explorer, builder, verifier, archivist); **role** is the status in the organisation (here `peer`, whereas TEAM has orchestrator and members). A profile is not a fixed job.
- **Model / resource**: what an activation uses; it is chosen by the router, not by the profile. Several agents can use the same model; "independent" agents of one model share its blind spots (organisational independence is not statistical independence).
- **Deterministic decision / cognitive call**: the choice of an action is by default a deterministic rule (a seeded draw); a model is consulted only for ambiguous choices or when configured.
- **Recorded versus validated knowledge**: a claim is recorded with its evidence; it is *validated* only when the rule derives that status from evidence of enough strength.

## 1. Educational level

### The problem
When the shape of a task is not known in advance (explore, build, check, repair), someone or something must decide who does what. In DELEGATION or TEAM an orchestrator agent does it, at the cost of calls and with a single point of error. HIVE asks whether that decision can be spread across the agents, from what each one perceives, while a cheap deterministic engine keeps the whole within limits.

### What is decentralised, and what is not
| Concern | Who does it |
|---|---|
| Choice of an action by an agent (which task, rest or not) | **each agent**, by the common rule on its profile and perception (or, when ambiguous, its model) |
| Coordination between agents | traces on tasks (signals), shared knowledge, direct requests for help; no assignment |
| Common admissibility rules | the engine, applied to every command (only the engine creates agents; permissions; write sets) |
| Size of the population | the engine (regulation by hysteresis) |
| Profile of a recruited agent | the engine (the profile most receptive to the strongest current need; a dormant agent is woken first) |
| Deterministic operations (running checks, scripts, the final check) | the engine, in activations of its own |
| Model used for an activation | the router (eligibility, constraints, routing policy) |
| Conflicts (two agents on the same files, leases) | the engine refuses what two agents cannot both hold |
| Validation | engine checks when something can be run; independent review otherwise; the person |
| Suspension and end of the mission | the engine, from the state and the rules (§2.6) |

### How it works
Things that happen (a task proposed, a check refused, a task accepted) leave **signals** on the task: *opportunity*, *error*, *uncertainty*, *validation*… Signals fade, but what is still needed keeps a floor (a red test stays a need however old). When the engine evaluates the state, each free agent **perceives** the signals of the tasks it could take, is more or less **receptive** to each kind of need, and **chooses** an action or rest. The engine wakes or puts agents to sleep according to the work and the budget. If nobody acts for too long while work remains, the mission is **suspended** (resumable), and some blocks end it instead.

[![HIVE loop](../diagrams/current/hive-loop.svg)](../diagrams/current/hive-loop.svg)

### A concrete picture
A mission asks for a refactoring. First there is one generalist agent. It proposes tasks; two are ready and touch different files, so the engine estimates two units of independent work and, after two consecutive evaluations above the current size, wakes a second agent. A task is delivered; its *uncertainty* signal rises and attracts an agent whose profile is receptive to checking. The check is refused: *error* and *failure* signals are deposited and the author asks a peer, once, for advice. When every criterion is met and something deterministic can be run, the engine adds one last check of the whole objective. (A description of the mechanism, not a measured run.)

### When might it be relevant? Limits
Possibly when tasks are open-ended and parallelisable; a single agent or a deterministic procedure may do better otherwise. More agents mean more calls; thresholds and weights are **not calibrated**; stigmergy with language models is an adaptation, not a replication of insects.

## 2. Scientific level

### 2.1 Concepts and their status
| Concept | Source (concept only) | Status in MYRMIND |
|---|---|---|
| Stigmergy | Grassé 1959 (*La reconstruction du nid et les coordinations interindividuelles chez Bellicositermes natalensis et Cubitermes sp. La théorie de la stigmergie: Essai d'interprétation du comportement des termites constructeurs*, Insectes Sociaux 6(1); full title verified in [bibliography-notes.md](bibliography-notes.md)); Heylighen (as quoted by the founding document) | implemented as numeric signals on tasks; *cognitive* stigmergy (agents reading and writing symbolic artefacts) is a design choice |
| Response thresholds | the founding document cites Theraulaz, Bonabeau & Deneubourg 1998; Bonabeau, Theraulaz & Deneubourg 1996 is also in the bibliography | threshold-based receptivity. **Origin of the mathematical form not established**: the 1998 full text was not accessible on 23 and 31 December 2026 (abstract and reference list only, level A). The form is not attributed to it |
| Softmax selection with a temperature | general form of probabilistic choice | implemented, temperature 0.3 |
| Evaporation of traces | ant-colony literature (concept) | exponential decay; half-lives are engineering choices |
| Regulation of the size of a colony | a regulation idea | hysteresis rule; values provisional |
| Targeted requests | Contract Net, Smith 1980, read in full (the founding document says it inspires requests, not a negotiation protocol) | `REQUEST` messages, once per revision; no announcement or bid |
| Provenance, collective memory | W3C PROV, memory-architecture literature (concept) | claims with evidence, derived statuses |

The origin of a concept, the origin of its mathematical formulation, MYRMIND's adaptation, the choice of parameters and experimental validation are **five distinct things**; for HIVE, only the first has a source, and for the response function that source is not fully read. This section is therefore **provisional**.

### 2.2 Hypotheses
(1) Local perception plus individual thresholds can coordinate work with fewer coordination calls than an orchestrator. (2) Traces on tasks reduce duplicated work (today duplicate work on one task is prevented by admissibility rules, not by traces). (3) A population that follows the work and the budget wastes fewer calls than a fixed one. None is established; see [experiments.md](experiments.md).

### 2.3 Time: what an "epoch" is
An **epoch** is an identifier, not a period: `${activations finished}.${⌊now / 30 s⌋}`. It changes when **either** an activation finishes **or** a 30-second boundary of the clock is crossed. Consequences, from the code:
- The strategy is evaluated at every step of the runtime loop (and again, up to 8 times, as long as it returns commands). It is **not** run every 30 seconds.
- Draws are keyed by (seed, agent, epoch, class): inside one epoch the same evaluation gives the same draws, so repeated evaluations do not re-draw. A new draw happens only in a new epoch.
- A decision already recorded stays: a chosen action holds until the agent's next call; a chosen *rest* holds until something else has ended. A recorded `decide` (model) answer is not asked twice for the same slot.
- The population is evaluated **once per epoch**, so its hysteresis counts epochs, which are shorter than 30 s when activations finish quickly.
- A **silent epoch** for patience is an epoch identifier counted once during a period without any activation in flight; when something is in flight, the period resets. With nothing in flight, an idle wait lasts until the next 30-second boundary, so silent epochs are then about 30 s each.
- Population and patience both use the epoch identifier. Waking an agent can end a silence (more agents draw); sleeping agents do not draw, so a smaller population lowers the probability `q` that someone acts and makes the patience budget fill faster.

### 2.4 Formalisms
All equations, domains, limit cases and classifications: [parametres-et-formalismes.md](parametres-et-formalismes.md). In brief:

- **Receptivity** `r = s² / (s² + θ²)`, one draw per class and epoch.

  ![receptivity](../diagrams/current/hive-receptivity.svg)

- **Signals**: deposit capped at 1; decay with half-lives 10 min (activity) and 30 min (exploration); floor from the real state; diffusion disabled.

  ![signal decay](../diagrams/current/hive-signals-decay.svg)

- **Utility and choice**: `U = Σ wₖ·signalₖ + 0,5·fit − 0,4·cost − 0,2·risk + 0,1·novelty`; softmax over open candidates **and rest** (utility 0), temperature 0.3.

  ![softmax](../diagrams/current/hive-softmax.svg)

- **Population**: `N* = min(Nmax = 8, concurrency, budget slots, max(eyes, work slots))`; +1 after 2 evaluations above, −1 after 3 below.

  ![population](../diagrams/current/hive-population.svg)

- **Patience** (see §2.5).

  ![patience](../diagrams/current/hive-patience.svg)

- **Knowledge**: claims with evidence, status derived and never written by an agent.

  ![knowledge](../diagrams/current/knowledge-circulation.svg)

Graphs are theoretical illustrations drawn from the implemented functions with the values stated on each figure; they are not experimental results.

### 2.5 Patience, suspension and end of a mission
Not every block leads to a suspension. Four situations are different:

| Situation | What the code does | Result |
|---|---|---|
| Work waits, nobody acted for a run of epochs | each silent epoch spends `−ln(1 − q)`; when the sum reaches `−ln(0,01) ≈ 4,6`, or after 20 min, the mission is **suspended** (cause `inactivity`) | `SUSPENDED`, resumable; the journal keeps the epochs, the elapsed time and the residual risk |
| Nobody *could* act and nothing time-driven is pending (structural block) | a separate account over consecutive epochs, cost `B/3` per epoch (grace 3) | **not** a suspension: the mission ends through the normal outcome with cause `structural` (or waits for the person if the interface is interactive and a task is for them) |
| A model call is in flight or something is due (lease expiring, request unanswered) | waiting is not counted as absence; the quiet period resets while a call is in flight | the mission continues |
| Pause or stop from outside; calls in an unknown state; step limit | `SUSPENDED` with cause `interrupted`, an unknown state or a step limit | resumable, different causes |
| Budget or activation limit refuses what remains | outcome `BUDGET_EXHAUSTED` | closed |

The **residual risk** `exp(−Σ cost)` is the conditional probability, under the draw model, of observing *that run of epochs* without any activation. It is **not** the probability that the mission fails and **not** the probability that an agent acts later. The 1 % threshold is a patience threshold. The model assumes independence **between agents** (one draw per agent, epoch and class) and **between epochs** (a product of per-epoch terms), although the probabilities depend on a state that changes; both are model assumptions, not verified.

### 2.6 Adaptations and gaps with the design
- A deterministic rule decides first; a model is consulted for the choice only when the two best utilities are within 0.12, when an uncertainty signal is ≥ 0.7, or when configured (`cognition`, default `rules`). *Implemented.*
- The design's redundancy term `−ν·redundancy` is **not in the code**: an unimplemented mechanism, for a reason the history does not record ([study](etude-redondance-hive.md), French). Hard filters (task states, write-set overlap, leases) prevent two agents from taking the same task; they are not that term, and nothing penalises repeated *content*. The `activity` signal (weight −0.9) is never non-zero on a candidate. Signal diffusion and threshold adaptation are designed but **disabled**.

## 3. Technical level
[technical/hive.md](../technical/hive.md).

## 4. Experimental level
HIVE-related results, with version, conditions and limits, are in [experiments.md](experiments.md): deterministic tests (E1), liveness and patience on substitute models (E2), one real-model mission validating the final check (E3), and the exploratory four-organisation comparison on HydroSim (E5), which concerns **version 0.3.71, before the current HIVE**. There is no controlled comparison and no calibration of the parameters. Hypotheses to test: [inventory §3](parametres-et-formalismes.md#3-paramètres-à-analyser-liste-sans-lancer-de-campagne). An invalidated hypothesis would be a useful result.
