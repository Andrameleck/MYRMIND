# MYRMIND, CORE and the four organisations

> **MYRMIND is an open-source, provider-independent tool for orchestrating agents powered by large language models (LLMs).**
> *Exploring when, how, and whether AI agents should work together.*

MYRMIND is an orchestration tool that explores several forms of organisation and mechanisms meant to improve cognitive efficiency, that is, the value produced relative to the resources spent. It is not a universal framework, not a builder of arbitrary organisations, and not shown to be better than the alternatives. Its mechanisms can just as well lead to using a **single agent** or a **deterministic procedure**. No saving of tokens is promised.

## 1. Educational level

### The problem
A task given to a language model can be done by one agent, or split among several. Splitting can help (parallel work, independent checking) and can hurt (coordination costs, shared mistakes, more tokens). MYRMIND lets you run the same objective under **different organisations**, with the same engine, the same permissions and the same budget, so that the organisation becomes something one can compare.

### One engine, four organisations
**CORE** is what the four organisations share: a journal of events (what happened, in order), a state derived from it, tasks, agents, activations (one turn of an agent), a budget, permissions, a router that chooses a model and checks that can be run. The organisation only decides *who does what, when*; CORE decides *what is allowed* and keeps the record.

![General architecture](../diagrams/current/architecture.svg)

| | SOLO | DELEGATION | TEAM | HIVE |
|---|---|---|---|---|
| Idea | one agent does it all | one agent hands parts of the work to sub-agents | an orchestrator organises members with posts and mandates | autonomous agents react to signals in a shared environment |
| Who decides who works | nobody: there is one agent | the orchestrator (the delegating agent) | the orchestrator (assigns, transfers, arbitrates) | each agent for itself, by a common rule; no agent assigns work to another. The engine applies common rules, sizes the population, recruits, routes models, runs deterministic operations, refuses conflicts, validates and suspends or ends |
| Agents | 1 | 1 orchestrator + at most 4 sub-agents | 1 orchestrator + members | peers, from 1 up to 8 (an agent is an identity with a state and a history; an activation is one turn, cognitive or deterministic) |
| Communication | none | sub-agents talk only to the parent | members talk to each other and to the orchestrator | direct messages (requests for help) and indirect traces (signals, files, claims) |
| Where the rules are in the engine | `rules.mjs`: one decision unit, one model call at a time | `rules.mjs`: only the orchestrator recruits; four sub-agents at most | `rules.mjs`: only the orchestrator recruits, plans and assigns | `rules.mjs`: only the engine creates agents |
| Main risk | no independent view | the parent is a bottleneck and a single point of error | cost of coordination and of arbitration | agents drifting without a coordinator; cost of exploration |
| Might be relevant when | the task is small or sequential | the work splits into independent parts | roles and accountability matter | the work is open-ended and its shape is unknown in advance |

The last two rows are design intent, **not results**: no controlled comparison of the four organisations exists (see [science.md](../science.md) and [experiments.md](experiments.md)).

![The four organisations (D1 convention)](../idees/d1/schemas/organisations.svg)

### How information flows
Each organisation reads and writes the same kinds of records (tasks, results, claims, messages); what changes is *who may write what* and *who looks at what*. In SOLO nothing needs to flow. In DELEGATION everything goes through the parent. In TEAM an orchestrator routes and arbitrates, but members also exchange. In HIVE no agent routes or assigns work: agents read the shared environment and its signals, and the engine keeps the common rules ([HIVE](hive.md)).

### Limits
An organisation does not make a model more capable. Agents of the same model share its blind spots; an "independent" review by the same model is only partly independent. Delegation and organisation cost tokens. Which organisation, if any, pays off for a given task is the research question, not a result.

## 2. Scientific level
The mechanisms are borrowed from, or inspired by, several disciplines; each correspondence has its own status (conceptual, mathematical, attested inspiration, MYRMIND adaptation, experimental validation) in [science/scientific-matrix.md](../science/scientific-matrix.md). HIVE was documented first because its formalism is the most developed: [hive.md](hive.md). The other components follow the same structure, with a depth that depends on what each one really contains: [CORE](core.md), [SOLO](solo.md), [DELEGATION](delegation.md), [TEAM](team.md), the [Knowledge Engine](knowledge-engine.md), [ADAPTIVE](adaptive.md) and [BENCH](bench.md). Formalisms and parameters: [parametres-et-formalismes.md](parametres-et-formalismes.md). Founding design documents: [models/](../models/) (not modified).

## 3. Technical level
Entry points: `strategies/rules.mjs` (what each organisation forbids, applied by the engine to every command), `strategies/{delegation,team,hive}/`, `core/` (shared engine). HIVE in detail: [technical/hive.md](../technical/hive.md). Results observed so far, with their scope: [experiments.md](experiments.md). Current state of capabilities and permissions: [architecture.md](../architecture.md), [capacites.md](../capacites.md).

## 4. Experimental level
Protocol, measures and confounders: [benchmark.md](../benchmark.md). Experiments are run from the separate bench repository, not from the distributed engine. There is **no controlled comparison**; an exploratory comparison of the four organisations on one scenario, obtained on version 0.3.71 (earlier architecture), is summarised with its limits in [experiments.md](experiments.md).
