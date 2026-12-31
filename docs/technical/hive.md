# HIVE — technical map

State of `dev` (0.6.0 code). Describes **current behaviour**; where the founding design differs, the gap is named (see the [inventory of formalisms](../science/parametres-et-formalismes.md)). The engine is not changed to match theory. Overview and rationale: [science/hive.md](../science/hive.md).

## 1. Where things are

| Concern | File · function | Tests |
|---|---|---|
| Rules of the mode (only the engine creates agents; role `peer`) | `strategies/rules.mjs` · `RULES.hive` | `test-organisation.mjs`, `test-sim.mjs` |
| One evaluation: population, activations, requests for help, final check, patience | `strategies/hive/index.mjs` · `hive(params).propose(view, engine)` | `test-hive-core.mjs`, `test-hive-slots.mjs`, `test-hive-clock.mjs` |
| Receptivity, utility, softmax choice, probability of acting | `strategies/hive/agent.mjs` · `receptivity`, `utility`, `choose`, `activationProbability` | `test-hive-core.mjs` ("response thresholds and softmax") |
| Profiles (thresholds, weights, temperature) | `strategies/hive/profiles.mjs` · `CATALOGUE`, `WEIGHTS`, `profile`, `mostReceptive` | `test-hive-core.mjs` |
| Signals: deposits, evaporation, floor, perception | `strategies/hive/signals.mjs` · `deposits`, `decayed`, `floor`, `perceive` | `test-hive-core.mjs` ("signals evaporate, but what is still needed keeps its floor") |
| Population: target and hysteresis | `strategies/hive/homeostasis.mjs` · `workSlots`, `target`, `evaluate` | `test-hive-core.mjs` ("homeostasis") |
| Patience and suspension | `strategies/hive/index.mjs` · `PATIENCE`, patience block; `core/runtime.mjs` · quiet accounting, `mission.suspend`; `core/missions.mjs` · `mission.suspend` | `test-hive-patience.mjs`, `test-hive-patience-app.mjs` |
| Competence used as `fit` | `core/agents.mjs` · `competence` | `test-core.mjs`, `test-observations.mjs` |
| Routing of a model for an action | `core/router.mjs` · `route`; `core/routing.mjs` | `test-adaptive.mjs`, `test-capabilities.mjs` (routing) |
| Messages (requests for help) | `core/social.mjs` · `inbox`, `toMessage`; request logic in `hive/index.mjs` | `test-hive-core.mjs` ("help is asked and answered") |
| Knowledge (claims, evidence, statuses) | `core/knowledge.mjs` · `allClaims`, `statusChanges` | `test-knowledge.mjs` |
| Budget and closing share | `core/resources.mjs` · `ledger`, `CLOSING_SHARE` | `test-hive-patience.mjs`, `test-hive-patience-app.mjs` (closing) |
| Directives given to a model for a decision | `strategies/directives.mjs` · `hiveDirectives`, `vocabulary` | `test-organisation.mjs`, `test-final-check.mjs` |

## 2. One evaluation (`propose`)
1. **Epoch identifier** = `${finished activations}.${⌊now / 30 s⌋}`: it changes when an activation finishes or a 30-second boundary is crossed (not a periodic timer). The strategy runs at every step of the runtime loop; the population is evaluated once per epoch identifier; draws are keyed by (seed, agent, epoch, class), so re-evaluating inside an epoch repeats the same draws; recorded intents and `decide` answers are kept.
2. **Start**: no agent → one generalist `peer-1`. **Last check**: when every required criterion is met, nothing is open, and something deterministic can be run, a `final-check` task is proposed.
3. **Population** (once per epoch): `population.evaluate` event with `target`, `above`, `below`; at most one `agent.wake` / `agent.create` or one `agent.sleep`.
4. **Deterministic activations** for tasks the engine can check or run itself (no agent).
5. **Help**: a producer whose work was refused (revision > 1) sends one `REQUEST` per task and revision to a peer.
6. **Each free agent**, in an order drawn from the seed: builds its **candidates** (classes `explore`, `build`, `verify`, `help`, `wiki`), each with `signals`, `fit`, `cost`, `risk`, `novelty`; unless a held intent exists, it **chooses** (`choose`), possibly after a `decide` activation (a model ask) when the rule is not clear; the chosen action becomes an **activation** with a model chosen by the router; the files it will write are taken for the rest of the epoch.
7. **Patience**: when work is waiting and nothing was started or is in flight, the probability `q` that some agent would act is turned into a cost (see the inventory); the runtime accumulates it per epoch identifier. Ends: `SUSPENDED` (`inactivity`, `interrupted`, unknown in-flight state, step limit) or a closing through `outcome` (cause `structural`, `BUDGET_EXHAUSTED`…): see [science/hive.md §2.5](../science/hive.md).

Candidate fields: `fit` = `competence(agent, model, domain)` (0.5 when no task); `cost = min(1, estimate / budget left)`; `risk = critical ? 1 − fit : 0`; `novelty = 1` if the agent never worked in the domain of the task, else 0.

## 3. Data and events
| Event / command | Produced by | Meaning |
|---|---|---|
| `signal.deposited {node, channel, value}` | `deposits` after accepted events | stored in table `signals` (mission, node, channel, value, at); the stored value is the decayed value plus the deposit, capped at 1, rounded to 10⁻⁶ |
| `population.evaluate` → `population.evaluated {epoch, target, above, below}` | `propose` | hysteresis counters |
| `agent.create / wake / sleep` | engine only | profile in the event: thresholds, weights, temperature, seed |
| `intent.chosen {agent, key, after, finished}` | agent decision (recorded among the decision sources of the journal) | a chosen action holds until the agent's next call; `rest` holds until something else ended |
| `message.send` (`REQUEST`, `thread`, `task`, `replyExpected`) | producer after a refusal | an unanswered request is *open* |
| `mission.suspend` → `plan.noted {kind: 'suspended', cause: 'inactivity', epochs, elapsedMs, residualRisk, reason}` | runtime | no state change; the mission stays open and can be resumed |

Deposits by event: `task.proposed` (opportunity 0.3; exploration 0.5 if `need = explore`, else 0.1), `task.ready` (opportunity 0.3), `task.refused` (error 0.6, failure 0.4, uncertainty 0.3), `task.accepted` (validation 1), `task.released` (failure 0.2), `message.sent REQUEST` (uncertainty 0.3). Floors: opportunity of a ready task `min(1, 0.5 + 0.05·minutes waited)`; urgency 0.8 for a critical open task; uncertainty of a task in review `min(1, 0.7 + 0.05·minutes)`; error 0.6 for a revised ready task; activity 1 for a task under lease. Perception `P = max(evaporated deposit, floor)`.

## 4. States of an agent and of a mission
Agent: *awake* ↔ *dormant* (`agent.sleep` only when it has no activation in flight and no lease; `agent.wake` keeps its identity). Mission: open → closed (status by `mission.close`), or *suspended* by inactivity (a journal note, not a closing). Tasks follow the CORE states; those named in the HIVE code are `ready`, `review`, `done`, `failed`, `cancelled`, `parked` and `waiting`.

## 5. Interactions with other components
- **CORE**: permissions and rules apply to every command regardless of the agent; the budget refuses an activation that would exceed the limit and, past 85 %, admits only `verify` and `consolidate`.
- **Knowledge Engine**: a `disputed` claim of the mission creates a `wiki` candidate (action `consolidate`, maintenance signal 0.6).
- **ADAPTIVE**: independent of the HIVE parameters; its mechanisms (context selection, differential transmission) act on what is sent to models, not on the choice of action.
- **Adapters / models**: an activation is executed by an adapter (sandbox and client or API); the choice of model comes from `route`.

## 6. Known gaps and limits
Redundancy term of the utility absent ([study](../science/etude-redondance-hive.md)) and `activity` signal without effect on candidates; diffusion and threshold adaptation disabled; parameters uncalibrated; three competence estimators of different priors; patience assumes independence of draws; no comparative experiment. See the [inventory](../science/parametres-et-formalismes.md).

## 7. Reproducing the figures
`node scripts/docs/diagrams-hive.mjs` regenerates [docs/diagrams/current/](../diagrams/README.md) from the implemented functions.
