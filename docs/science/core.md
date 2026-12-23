# CORE

CORE is the deterministic engine shared by the four organisations. It knows no model provider. It keeps the record of what happened, decides what is **allowed**, and leaves the choice of *who does what* to the organisation ([SOLO](solo.md), [DELEGATION](delegation.md), [TEAM](team.md), [HIVE](hive.md)).

Status marks used below: *implemented* (in the code of `dev`, version 0.6.1), *tested* (a deterministic test exercises it), *designed* (stated in a founding document, not implemented), *engineering choice* (no scientific source claimed). Nothing on this page has been measured against another design.

## 1. The problem
A language model produces text. To use several calls, several agents or several tools on one objective, something has to remember what was decided, refuse what must not happen (spending beyond the budget, writing outside a mandate, accepting work without proof), and allow a mission to be interrupted and resumed without repeating what was done. If that something is itself a model, its mistakes are not reproducible. CORE makes it a program.

## 2. Principles
1. **Everything is a command, every effect is an event.** A command (`type`, `author`, `mission`, `payload`, a unique `key`) is checked, turned into events, and applied to projections in one transaction (`core/engine.mjs`). Playing the same key again changes nothing (idempotency); the same key with another content is refused.
2. **The journal is the truth; the state is derived.** `replay(journal)` rebuilds the state without any model (`core/engine.mjs`, `core/state.mjs`).
3. **The author of a command is set by the code that receives it**, never read from a model. Some commands are reserved to the engine (`ENGINE_ONLY` in `core/engine.mjs`).
4. **Organisation rules are checked by the engine, not requested of a model** (`strategies/rules.mjs`): one decision unit in SOLO; only the orchestrator recruits in DELEGATION and TEAM; only the engine sizes the population in HIVE.
5. **A secret is never stored.** A secret in a command's identity refuses the command; one in a payload is masked (`core/secrets.mjs`).
6. **A stop is explicit.** A mission ends with a status and, when needed, a cause; silence is not an outcome.

## 3. Scientific foundations and what MYRMIND adds
CORE is **mostly engineering**, not an application of a model of nature. The ideas it uses are standard in software engineering and are cited here as inspirations of the technique, not as sources of a formula:
- *event sourcing* and *command/query separation* (state as a fold over a journal);
- *idempotent commands* with client-chosen keys;
- *leases with fencing tokens* for exclusive access to a task (a known distributed-systems technique);
- a *budget/admission* check before a call, with a reservation for calls whose end is unknown.
No primary source for these has been read for this documentation; the references to them are **not established in the bibliography** and are listed in [gaps-and-plans.md](gaps-and-plans.md). The founding design document for CORE is in [models/](../models/) (not modified).

## 4. Formalisms and rules actually implemented
CORE has few numeric formalisms. Most of it is a set of **rules**:

| Element | Rule | Where |
|---|---|---|
| Idempotency | key → events; same key and same command hash returns the stored events; different hash is refused | `core/engine.mjs` |
| Task states | `waiting`, `ready`, `leased`, `running`, `review`, `parked`, `done`, `failed`, `cancelled`; transitions by events (`task.leased`, `task.started`, `task.delivered`, `task.accepted`, `task.refused`, …) | `core/state.mjs`, `core/tasks.mjs` |
| Mission end | statuses `SUCCESS, PARTIAL, BLOCKED, BUDGET_EXHAUSTED, CANCELLED, FAILED`; cause `structural` (no admissible action left); a mission may also be left **open** (suspended, cause `inactivity`) | `core/missions.mjs` |
| Success | a criterion is met when every task covering it is done; mandatory checks that failed or never ran forbid `SUCCESS` | `core/missions.mjs` (`met`, `failedMandatory`, `unmet`) |
| Budget | weighted tokens `input·1 + cacheRead·0.1 + cacheWrite·1 + output·5` (an internal accounting unit, **not** a financial cost); admission refuses a call when spent + reserved + estimate exceed the limit; a closing share of 0.85 keeps the last part for `verify`/`consolidate` | `core/resources.mjs` |
| Concurrency | `maxActivations`, `maxConcurrent`, `maxModelCalls`, `maxTools`, `toolMs` | `core/missions.mjs`, `core/resources.mjs` |
| Proof of acceptance | `internal-check` (the author's own command), `independent-check` (a command chosen by the person), `user`; the level is computed from the journal, never declared | `core/loop.mjs` |
| Permissions | the level of a restriction is computed from what an adapter can really hold (`enforced` or `advisory`), never declared | `core/permissions.mjs` |
| Sessions | policy `stateless`, `stateful`, `hybrid` (rebuild after 60 % of the window or 8 turns); a session is not an identity | `core/sessions.mjs` |
| Event formats | a format number per payload; newer formats only add optional fields; a journal is never rewritten | `core/events.mjs` |

The numeric values (0.85, 0.6, 8, the token weights) are **engineering choices**, not calibrated.

## 5. Parameters
Budget (`tokens`, `maxActivations`, `maxConcurrent`, `maxModelCalls`, `maxTools`, `toolMs`), loop limits (`params.loop`, see [SOLO](solo.md)), session policy, journal format (`params.journalFormat`, default 1; 2 adds `operation.result` and `efficiency.decision`), permission level of the extension (stored ids `project`, `auto`, `full`; shown names *Managed access*, *Hybrid access allowed*, *Native access allowed*). Inventory and status: [parametres-et-formalismes.md](parametres-et-formalismes.md).

## 6. Hypotheses and limits
- A deterministic core makes **behaviour reproducible**, not **good**: it says nothing about whether the organisations built on it are efficient.
- The engine's guards hold against an agent that goes through commands. Against a client with its own shell the level can only be *advisory* unless the adapter confines it ([security notes](../idees/securite-identifiants-61-f1b-resultats.md)).
- Weighted tokens are an accounting unit; the real cost depends on the provider, the plan and caching.
- *Resume* restores the journal and the state, **not** the context a remote model had; a remote session may be lost.
- The proof levels say whose check passed, not whether the check covers the requirements.

## 7. Map to code and tests
| Topic | Code | Tests (`scripts/ci/`) |
|---|---|---|
| command, events, replay | `core/engine.mjs`, `core/state.mjs`, `core/events.mjs` | `test-core.mjs`, `test-events.mjs`, `test-invariants.mjs` |
| missions, budget | `core/missions.mjs`, `core/resources.mjs` | `test-mission.mjs`, `test-costs.mjs` |
| tasks, leases | `core/tasks.mjs` | `test-core.mjs`, `test-hive-slots.mjs` |
| checks, diagnosis, loop | `core/checks.mjs`, `core/diagnosis.mjs`, `core/loop.mjs` | `test-diagnosis.mjs`, `test-solo-loop.mjs`, `test-final-check.mjs` |
| permissions, secrets | `core/permissions.mjs`, `core/secrets.mjs` | `test-secrets.mjs`, `test-isolation.mjs`, `test-modalities.mjs` |
| sessions, resume | `core/sessions.mjs` | `test-runtime.mjs`, `test-restore.mjs` |
| data, schema | `core/db.mjs`, `core/migrate.mjs` | `test-storage.mjs`, `test-user-data.mjs`, `test-damaged.mjs` |

## 8. Experimental results
Deterministic tests only (E1 in [experiments.md](experiments.md)). A replay of journals with the adaptive instrumentation `off` and `observe` was byte-identical in 10 of 10 cases (E7). No experiment compares CORE with another design.

## 9. Research perspectives
How much of the cost of an organisation is the cost of its bookkeeping? Does a stricter proof level change the success rate? Can replay be used to compare organisations on the **same** decisions? These are questions, not results.

## 10. Diagrams
Overall architecture: [![architecture](../diagrams/current/architecture.svg)](../diagrams/current/architecture.svg). Mission lifecycle: [![lifecycle](../diagrams/current/core-lifecycle.svg)](../diagrams/current/core-lifecycle.svg). Journal and state: [![journal](../diagrams/current/core-journal.svg)](../diagrams/current/core-journal.svg). Relations between tasks, agents, activations and resources: [![relations](../diagrams/current/core-relations.svg)](../diagrams/current/core-relations.svg). Check, suspension and resume: [![resume](../diagrams/current/core-resume.svg)](../diagrams/current/core-resume.svg).

*Reading the figures:* the architecture figure shows commands entering the engine, which checks them and writes events and projections in one transaction; the lifecycle figure shows a mission moving from creation through activations to a final status (SUCCESS, PARTIAL, BLOCKED, BUDGET_EXHAUSTED, CANCELLED, FAILED), with suspension and resume possible in between.
