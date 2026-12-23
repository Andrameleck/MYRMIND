# The four modes

> **Historical.** This document describes the original implementation (dsh, forum server). **Its diagrams are historical too**: they show the original architecture, including a Hive with an orchestrator and a forum, which the current engine does not have. The four modes now run on one engine: for the current state see [architecture.md](../architecture.md) and the code. [conception-modes.md](../conception-modes.md) is itself a dated design document (14 December 2026), kept for the history of decisions, not a description of the current behaviour.


MYRMIND runs one orchestrator model in one of four organisations, chosen under the message box
(`orchestrator.mode`: `agent`, `subagents`, `squad`, `hive`; `hive` when unset, `lib/config.js:27-32`). The default says
nothing about performance: no benchmark has compared the modes ([benchmark.md](../benchmark.md)).

**Reading key.** Each rule carries its status:

- **code**: enforced by a program path, whatever the model does;
- **prompt**: an instruction given to a model (`dsh/*.md`, tool descriptions); models usually follow it, nothing forces them;
- **idea**: not implemented ([roadmap.md](../roadmap.md)).

Sources are given as `file:line`; lines drift when the code changes, so function names are given too.

## Comparison

![The four modes side by side](../diagrams/overview.svg)

In the diagrams, blue is a model, which consumes tokens, green a program or a file, which consumes none, and orange is you. Sources: [diagrams/](../diagrams/), drawn by `node scripts/docs-diagrams.mjs`.

Legend: amber, you; purple, the orchestrator; blue, agents; teal, shared state. A plain arrow assigns or reports, a double
arrow reads and writes shared state.

| | Solo | Delegation | Team | Hive |
|---|---|---|---|---|
| Config key | `agent` | `subagents` | `squad` | `hive` |
| Instructions | `dsh/agent.md` | `dsh/subagents.md` | `dsh/orchestrator.md` (editable; default `dsh/orchestrator.default.md`) | `dsh/hive.md` |
| Agents | none | independent sub-agents | 2 to 8 members (policy: at most 6) | prompt: 2 to 6; the code does not count them |
| Who allocates tasks | none | orchestrator | orchestrator, once, in `forum_team` | server hands the next ready task to the agent that asks, by tier |
| Agent-to-agent channel | none | none | forum entries | traces, short talks, direct questions |
| Shared memory | none | none | thread, spec, tickets, lessons | state file, traces, spec, tickets, lessons |
| Independent check | none (self-check asked) | orchestrator (asked) | asked of the orchestrator, cross-provider review asked | enforced: a different declared checker name |
| Human approval | none | none | team shown before launch (asked) | questions then plan before launch (asked) |
| Automated test | CI mission (`scripts/ci/test-extension.js`) | none | none | none |

The modes differ in several variables at once, so a difference between two of them is not attributable to one factor
([benchmark.md](../benchmark.md#confounders)).

## Solo

**Objective.** One agent solves the task with its own tools: the single-agent reference.

**Operation.** The orchestrator reads, edits and runs commands itself.

**How it runs**

![Solo: how it runs](../diagrams/solo-run.svg)

**Life of a request**

![Solo: life of a request](../diagrams/solo-life.svg)

| Rule | Status | Source |
|---|---|---|
| No sub-agent tool (`subagent-*`, `tool-subagent*`, `tool-agent-team`) and no forum server | code | `lib/config.js:186,256` |
| Never delegate; ask at most 5 numbered questions when real decisions are open (skill `grilling`); verify, then stop | prompt | `dsh/agent.md:3-32` |
| Comments typed while it works are read before its next step; a comment sent after the last step is lost | code | `plugins/dsh-steer/index.js:22-45` |

## Delegation

**Objective.** Run independent parts in parallel with sub-agents that never talk to each other.

**Operation.** The orchestrator splits the goal, picks a model per part from the "Workers" list in its prompt, launches the
sub-agents in one turn, integrates and checks their reports. A sub-agent ends its report with numbered questions; the
orchestrator answers and relaunches it.

**How it runs**

![Delegation: how it runs](../diagrams/delegation-run.svg)

**Life of a sub-task**

![Delegation: life of a sub-task](../diagrams/delegation-life.svg)

| Rule | Status | Source |
|---|---|---|
| Agents are tools `agent_<model>`, one per reasoning level (`__low`, default, `__high`); Claude and Codex agents run through the official client, API agents as dsh `spawn` sessions with `maxDepth: 1` | code | `lib/config.js:155-162,171-183` |
| The forum server lists no tool to workers, and the orchestrator's forum server is disabled | code | `lib/config.js:150,169,256`; `forum/server.mjs:627` |
| Split into really independent parts, never two agents on the same files, fewer than two parts means one agent or none | prompt | `dsh/subagents.md:23` |
| Free models first, lightest paid model next, `high`-cost models only after a failure or on request, cross-provider review of consequential work | prompt | `dsh/subagents.md:27-31` |
| State tasks and models before launching several; end each prompt with the QUESTIONS clause | prompt | `dsh/subagents.md:10,37` |

## Team

**Team and Hive differ in who decides.**

| | Team | Hive |
|---|---|---|
| Work | the orchestrator assigns a role and a ticket to each member | the orchestrator writes a task graph; agents take the next ready task |
| Order | members start together and wait for each other on the forum | a task opens when those before it are done |
| Check | the orchestrator checks the result at the end | every delivery is checked by another agent |
| Shared information | messages addressed to members | traces on files and tasks, and short messages |

**Objective.** Members with roles, led by the orchestrator, write to one another directly on a forum and share a spec and
tickets.

**How it runs**

![Team: the orchestrator assigns the work](../diagrams/team-run.svg)

**Life of a member's ticket**

![Team: life of a member's ticket](../diagrams/team-life.svg)

**Operation.**

1. The orchestrator frames the task, proposes a table of members (role, tasks, model, level) and waits for your approval (prompt, `dsh/orchestrator.default.md:97-117`).
2. `forum_team` creates the thread, the spec and one ticket per member, then the orchestrator launches the members in parallel.
3. Members post typed messages (`question`, `answer`, `proposal`, `objection`, `task`, `decision`, `info`, `blocked`, `resolved`, `praise`, `blame`, `reaction`), wait for replies at no model cost, tick their ticket criteria and send a final report with `done=true`.
4. The orchestrator is woken by `forum_supervise`, settles debates, may replace a failing member (`replaces`), checks the done criterion and closes with `resolved`.

| Rule | Status | Source |
|---|---|---|
| 2 to 8 members, each `senior` or `junior`; the orchestrator leads and is not a member | code | `forum/server.mjs:426,478` |
| Only models you ticked can be members | code | `forum/server.mjs:438-440` |
| A file belongs to one member: exact string comparison, so `src/` and `src/a.js` both pass; writes are never checked | code (limited) | `forum/server.mjs:481-484` |
| 3 or more members need two providers (checked only when the ticked catalogue has more than one provider) and a free model (checked only when a usable free model exists and answered its health probe), unless a reason is given | code | `forum/server.mjs:430-445` |
| Messages up to 600 characters, 60 entries per mission | code | `forum/server.mjs:32,97-101,121-123` |
| Debate = `question`, `answer`, `proposal`, `objection` since the last ruling; questions to the orchestrator and its answers are not counted; at 8 the orchestrator is asked to rule, the 13th is refused | code | `forum/server.mjs:22-24,74-80,124-126,577-581` |
| `praise`, `blame`, `reaction`, `lesson` reserved to the orchestrator, `resolved` to the orchestrator or you; bound for Claude and Codex members, not for API members that share the orchestrator's server | code (limited) | `forum/server.mjs:107-113,127-129`; `scripts/install-agent-tools.js:26,38` |
| `decision` is meant for the orchestrator, but the server accepts it from anyone | prompt | `forum/server.mjs:104-150` |
| `task` entries: orchestrator to anyone, senior to junior | code | `forum/server.mjs:131-139` |
| `forum_wait` blocks inside the server up to 540 s and returns when a message concerns the waiter | code | `forum/server.mjs:212-249` |
| `forum_supervise` returns on an objection, a question, your message, every 4 new messages (6 such wake-ups at most), a debate of 8, a block, a stall, the end | code | `forum/server.mjs:529-584` |
| `forum_react`: 4 per mission, 90 characters, fixed emoji list, orchestrator only | code | `forum/server.mjs:15-16,153-162` |
| Members of a model that answers N requests at a time are launched N at a time | code (advice returned to the orchestrator) | `forum/server.mjs:367-373,522` |
| Cheapest capable model first, cross-provider review, below 3 independent parts use one agent, state a token budget, verify before reporting, ask framing questions | prompt | `dsh/orchestrator.default.md:20,30-47,97-117` |
| Team size "never more than 6" | prompt | `dsh/orchestrator.default.md:105` |
| Member protocol: start at once, edit only your files, ask the owner for changes, short messages, report honestly "not tested" | prompt | `forum/server.mjs:343-359` |

**Roles.** Six usual roles in `forum/roles.json`: explorer, architect, builder, critic, verifier, integrator. Role,
expertise and model are chosen separately; what a role must not do is a prompt.

## Hive

The Hive works by stigmergy: nobody hands out work. The queen (the orchestrator model) poses the goal and the first
needs; agents choose what to do, change a small part, and leave what triggers the next needs. Code: `forum/hive.mjs`;
the queen's instructions: `dsh/hive.md`; test with scripted agents: `scripts/ci/test-hive.mjs`.

| Caste | Reacts to | Leaves |
|---|---|---|
| explorer | an unknown area | findings, wiki pages, needs |
| architect | findings that converge | interfaces, small needs |
| builder | a ready need | code, then a check |
| verifier | a check | approval or a defect |
| repairer | a defect | a fix, then a new check |
| cleaner | a wiki to tidy | a clean wiki |

Cycle: `hive_next` shows up to 3 needs open to the agent, its caste first; `hive_take` claims one; `hive_done` delivers
it and may raise needs; `hive_check` judges a delivery; `hive_note` leaves a rare short fact, asks the queen, or
confirms a need; `hive_watch` and `hive_decide` are the queen's. Waiting happens inside the server, at no model cost.

| Rule | Held by |
|---|---|
| Checks and repairs are needs raised by the program, offered before other work of the same caste | code |
| Control rods: 3 needs raised per delivery; depth 3; 40 needs in all; an agent's need passed over 3 times and not confirmed evaporates; past the budget (800,000 weighted tokens, `HIVE_BUDGET`) nothing new is taken until the queen extends or stops | code |
| What is built on a delivery waits until it is checked | code |
| The checker is another declared name than the author; a pass on code must name the command in `ran` | code (names are not authenticated, the command is not replayed) |
| A pass on code needs 5 different hostile inputs with their results (`probes`) | code (they are not replayed) |
| The queen can raise the budget floor, not lower it | code |
| With "Full access" only, the program runs the need's `test` command at delivery: a failure raises a repair without a verifier | code |
| After 2 failures the repair needs a medium model; after 3 the queen is told | code |
| Findings and deliveries are written to the wiki of the conversation, "unconfirmed" until checked | code |
| Silent claims are released after 900 s (`HIVE_LEASE_S`) | code |
| Small needs with checkable criteria, the two stops before launch, 6 agents at most | prompt |

### Tokens in Team

A team member is warned the same way (code: `forum/usage.mjs`, `startUsage` and `overspend` in `forum/server.mjs`): one task per member and mission, counted from the creation of the mission, with 0.6, 1 or 1.5 times `HIVE_TASK_TOKENS` for a low, medium or high reasoning level. The warning comes with the answer to the member's next `forum_post` or `forum_wait`. Only Claude and Codex members are counted.

### Diagnosis

For each Claude and Codex agent, the meter also records the input of its first and largest calls, its tool calls by purpose (working, checking, talking, waiting), its three longest tool outputs and the files it read (code: `plugins/dsh-agent-status/diag.js`). The **Stats** tab shows them under each agent, with rules of thumb that point at a likely cause, and lists files read by several agents. Output sizes in tokens are estimated at four characters per token; the thresholds of the hints are chosen values. Agents reached through an API are not diagnosed.

### Action log

The extension also writes `scratch/actions.jsonl` (in the project memory) as agents work: one line per model call, with the agent, what it did, its weighted cost, its input, cache reads and output, and the estimated size of what its tools returned (code: `actions` in `plugins/dsh-agent-status/diag.js`, `logAction` in `vscode/session.js`). The log icon next to the settings shows the latest 300 and copies them all. Claude reports the output of a call before it is written: it is estimated from the reply, and what remains of the exact total appears as a `written text` line when the agent ends. Agents reached through an API are not logged.

### Usage log

In every mode, the extension appends to `scratch/usage.jsonl` of the project memory, after each of your messages, one line per agent with a known consumption: date, mode, agent, model, reasoning level, task, status, input, cache reads, output, duration and number of warnings (code: `journal` in `vscode/session.js`). The **Stats** tab sums it by mode. `in` leaves out cache reads, given in `cached`; they are not separated for the orchestrator. Runs from `scripts/dsh.sh` are not logged.

## Documented uncertainties

- The native dsh tools `tool-subagent` and `tool-agent-team` stay enabled in Delegation, Team and Hive unless a model has `worker: false` (`lib/config.js:186-189`); their effect was not tested.
- The effect of `HARNESS_NO_RUN` on a real Claude agent was not tested.
- Lease expiry in practice was not exercised; only the code was read.
