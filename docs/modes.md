# The four modes

MYRMIND runs one orchestrator model in one of four organisations, chosen under the message box
(`orchestrator.mode`: `agent`, `subagents`, `squad`, `hive`; `hive` when unset, `lib/config.js:27-32`). The default says
nothing about performance: no benchmark has compared the modes ([benchmark.md](benchmark.md)).

**Reading key.** Each rule carries its status:

- **code**: enforced by a program path, whatever the model does;
- **prompt**: an instruction given to a model (`dsh/*.md`, tool descriptions); models usually follow it, nothing forces them;
- **idea**: not implemented ([roadmap.md](roadmap.md)).

Sources are given as `file:line`; lines drift when the code changes, so function names are given too.

## Comparison

```mermaid
%%{init: {"look": "classic", "htmlLabels": false, "themeVariables": {"fontSize": "13px"}, "flowchart": {"nodeSpacing": 22, "rankSpacing": 32}}}%%
flowchart LR
  U(["You"])
  subgraph SOLO["Solo"]
    direction LR
    O1{{"Orchestrator"}}
  end
  subgraph DEL["Delegation"]
    direction LR
    O2{{"Orchestrator"}} -- task --> A2("Agent")
    O2 -- task --> B2("Agent")
  end
  subgraph TEAM["Team"]
    direction LR
    O3{{"Orchestrator"}} -- "role, ticket" --> A3("Member")
    O3 -- "role, ticket" --> B3("Member")
    A3 <-- "forum messages" --> B3
  end
  subgraph HIVE["Hive"]
    direction LR
    O4{{"Orchestrator"}} -- "task graph" --> S4[("Hive state")]
    A4("Agent") == "claim, trace, check" ==> S4
    B4("Agent") == "claim, trace, check" ==> S4
  end
  U --> SOLO
  U --> DEL
  U --> TEAM
  U --> HIVE

  classDef you fill:#f59e0b,stroke:#b45309,color:#1f1300
  classDef boss fill:#7c3aed,stroke:#4c1d95,color:#ffffff
  classDef agent fill:#2563eb,stroke:#1e3a8a,color:#ffffff
  classDef memory fill:#0d9488,stroke:#115e59,color:#ffffff
  class U you
  class O1,O2,O3,O4 boss
  class A2,B2,A3,B3,A4,B4 agent
  class S4 memory
```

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
([benchmark.md](benchmark.md#confounders)).

## Solo

**Objective.** One agent solves the task with its own tools: the single-agent reference.

**Operation.** The orchestrator reads, edits and runs commands itself.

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

| Rule | Status | Source |
|---|---|---|
| Agents are tools `agent_<model>`, one per reasoning level (`__low`, default, `__high`); Claude and Codex agents run through the official client, API agents as dsh `spawn` sessions with `maxDepth: 1` | code | `lib/config.js:155-162,171-183` |
| The forum server lists no tool to workers, and the orchestrator's forum server is disabled | code | `lib/config.js:150,169,256`; `forum/server.mjs:627` |
| Split into really independent parts, never two agents on the same files, fewer than two parts means one agent or none | prompt | `dsh/subagents.md:23` |
| Free models first, lightest paid model next, `high`-cost models only after a failure or on request, cross-provider review of consequential work | prompt | `dsh/subagents.md:27-31` |
| State tasks and models before launching several; end each prompt with the QUESTIONS clause | prompt | `dsh/subagents.md:10,37` |

## Team

**Objective.** Members with roles, led by the orchestrator, write to one another directly on a forum and share a spec and
tickets.

```mermaid
%%{init: {"look": "classic", "htmlLabels": false, "themeVariables": {"fontSize": "13px"}, "flowchart": {"nodeSpacing": 22, "rankSpacing": 32}}}%%
flowchart TB
  U(["You"]) -- "goal, approval" --> O{{"Orchestrator"}}
  O -- "role + ticket" --> A("Member A")
  O -- "role + ticket" --> B("Member B")
  A <-- "typed messages" --> B
  A == "post, wait" ==> F[("Forum thread<br/>spec, tickets")]
  B == "post, wait" ==> F
  F -. "question, dispute, progress, end" .-> O
  O -- "result" --> U

  classDef you fill:#f59e0b,stroke:#b45309,color:#1f1300
  classDef boss fill:#7c3aed,stroke:#4c1d95,color:#ffffff
  classDef agent fill:#2563eb,stroke:#1e3a8a,color:#ffffff
  classDef memory fill:#0d9488,stroke:#115e59,color:#ffffff
  class U you
  class O boss
  class A,B agent
  class F memory
```

A dotted arrow wakes the orchestrator.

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

**Team styles** (⚙ tab): `office` and `grail` give each member a character. The server refuses a message that opens with the
same three words as an earlier one of the same member or repeats a bracketed gesture (`forum/server.mjs:375-400`); the
character itself is a prompt.

**Roles.** Six usual roles in `forum/roles.json`: explorer, architect, builder, critic, verifier, integrator. Role,
expertise and model are chosen separately; what a role must not do is a prompt.

## Hive

**Objective.** Agents pull tasks from a shared graph, leave traces about their work and check each other's deliveries.
The mode is inspired by stigmergy (coordination through marks left in a shared environment, [science.md](science.md));
it is not purely stigmergic: an orchestrator, direct questions and arbitration remain.

```mermaid
%%{init: {"look": "classic", "htmlLabels": false, "themeVariables": {"fontSize": "13px"}, "flowchart": {"nodeSpacing": 22, "rankSpacing": 32}}}%%
flowchart TB
  U(["You"]) -- "goal, plan approval" --> O{{"Orchestrator"}}
  O -- "task graph" --> H[("Hive state<br/>tasks, traces, spec, tickets")]
  A("Agent A") == "claim, signal, deliver, check" ==> H
  B("Agent B") == "claim, signal, deliver, check" ==> H
  A <-- "ask, reply (6 messages)" --> B
  H -. "need, help, arbitration, end" .-> O
  O -- "result" --> U

  classDef you fill:#f59e0b,stroke:#b45309,color:#1f1300
  classDef boss fill:#7c3aed,stroke:#4c1d95,color:#ffffff
  classDef agent fill:#2563eb,stroke:#1e3a8a,color:#ffffff
  classDef memory fill:#0d9488,stroke:#115e59,color:#ffffff
  class U you
  class O boss
  class A,B agent
  class H memory
```

**Operation.**

1. The orchestrator asks framing questions, shows the plan (tasks, level, dependencies, files, agents, budget) and waits for your approval (prompt, `dsh/hive.md:23-34`). It calls `hive_create`, launches agents with one common prompt, then calls `hive_watch`.
2. Each agent loops on `hive_next(model=…)`. The server answers with the next claimable task, a delivery to check, or `WAIT`. It ends with `HIVE DONE`.
3. The agent works, leaves traces with `hive_signal`, delivers with `hive_done`; another agent verifies it with `hive_check`.
4. `hive_watch` returns to the orchestrator only for a comment from you, a dispute, a request for help, a need, a task rejected twice, a missing agent or the end. Closing needs every task `done` or `dropped`.

### Allocation (tasks and models)

| Rule | Status | Source |
|---|---|---|
| 1 to 20 tasks at creation (30 in all with help and fix tasks); ids `[A-Za-z0-9_-]{1,30}`; unknown dependencies and cycles are refused | code | `forum/hive.mjs:253-273,492,592` |
| Task `level`: `simple`, `medium`, `hard`, `expert` (unknown means `medium`); `simple` → light model, `medium` and `hard` → medium, `expert` → expert, with the nearest tier when one is missing | code | `forum/hive.mjs:45-57` |
| Model tier: `tier` of the model, else its `cost` (low, medium, high → light, medium, expert), else for a free or local model its size (100 billion parameters or more is medium), else a name pattern | code | `lib/config.js:72-76,214`; `forum/hive.mjs:52` |
| The agent declares its model in `hive_next`; it only gets tasks of its tier. An agent that declares nothing may take any task; after the orchestrator was asked twice for a missing tier, whoever is there takes the task | code | `forum/hive.mjs:193-195,358` |
| `hive_next` assigns the next claimable task: deliveries to check first, then open tasks whose dependencies are done, not overlapping a claimed task's files, hardest first. The agent does not browse or choose | code | `forum/hive.mjs:206-211,380-395` |
| Agents work only on their task's files | prompt | `forum/hive.mjs:393` |
| "At most 6 agents": only advice inside the HELP message (`HIVE_MAX_AGENTS`); the code does not count agents | prompt | `forum/hive.mjs:59,634-636`; `dsh/hive.md:32` |
| Number of agents, models and levels chosen by the orchestrator; lightest competent models, free first | prompt | `dsh/hive.md:26-32` |

### Dependencies and validation

```mermaid
%%{init: {"look": "classic", "htmlLabels": false, "themeVariables": {"fontSize": "13px"}, "flowchart": {"nodeSpacing": 22, "rankSpacing": 32}}}%%
flowchart TB
  OP("open<br/>(after: all done or dropped)") -- "hive_next by an agent of the tier" --> CL("claimed")
  CL -- "hive_done" --> RV("review")
  RV -- "hive_check pass (by another agent)" --> DN("done")
  RV -- "hive_check fail" --> OP
  CL -- "silent 15 min" --> OP
  CL -- "hive_help: sub-tasks" --> OP
  DN -- "re-evaluate readiness" --> NX("dependents whose full after list is satisfied")

  classDef state fill:#2563eb,stroke:#1e3a8a,color:#ffffff
  classDef ok fill:#0d9488,stroke:#115e59,color:#ffffff
  class OP,CL,RV state
  class DN,NX ok
```

| Rule | Status | Source |
|---|---|---|
| A task is claimable only when every task in its `after` list is `done` or `dropped` | code | `forum/hive.mjs:187,210` |
| `hive_check` rejects the author's declared name. Names supplied as `as` are not bound to a client process: this is a name inequality check, not authenticated independent execution | code | `forum/hive.mjs:170-178,201,563` |
| A `pass` on code names the command in `ran`; the server records it but neither runs nor verifies it. For tasks whose files are all `.md`, `.txt`, `.rst` or `.tex`, reading is enough | code | `forum/hive.mjs:191,572` |
| An agent that cannot run commands answers `cannot_run` and is given no more code to check; if no agent can run commands, `hive_watch` asks the orchestrator to run the checks | code | `forum/hive.mjs:564-570,651-658` |
| Review allocation: an expert task goes to tier 2 or 3; for a non-expert task, a non-expert reviewer must be no more than one tier below the task (and at least tier 1). This is relaxed for undeclared models or after two unmet-tier requests; direct `hive_check` does not enforce a tier | code | `forum/hive.mjs:197-200` |
| The checker may be the same model as the author | code | `forum/hive.mjs:201` |
| A `pass` is refused while an objection on the task is open | code | `forum/hive.mjs:573` |
| A `pass` may list `defects`: a fault tied to a numbered criterion becomes up to 3 `fix-*` tasks (a fix does not spawn fixes), kept for the author of the task while they are around; anything else goes to `ideas`, shown to you at the end and never built | code | `forum/hive.mjs:584-598` |
| A claim silent for 900 s (`HIVE_LEASE_S`) returns to `open` with a dead-end trace; any call of the owner or edit of the task's files renews it | code | `forum/hive.mjs:14,139,148-153,178` |
| Ticket criteria are ticked by the server when the task is `done` | code | `forum/hive.mjs:115` |
| Rejection twice: the orchestrator is told (`FAILING`) | code | `forum/hive.mjs:645-646` |

### Communication, traces and perception

The loop below is how a trace travels. It replaces nothing in the model's own reasoning: an agent still decides what to do
with what it reads.

```mermaid
%%{init: {"look": "classic", "htmlLabels": false, "themeVariables": {"fontSize": "13px"}, "flowchart": {"nodeSpacing": 22, "rankSpacing": 32}}}%%
flowchart TB
  W("Agent edits files<br/>or posts a signal") --> S[("Server records a trace<br/>edit, discovery, dead end, need...")]
  S --> F{"File changed later,<br/>or confirmed by another agent?"}
  F -- "changed; author differs from owner" --> X("discovery or dead end<br/>marked faded: no longer shown")
  F -- "confirmed" --> Y("strength +1, fade cleared,<br/>shown as new")
  F -- "neither" --> Z("trace kept")
  Y --> P
  Z --> P
  P("Next tool answer<br/>up to 8 new relevant traces") --> R("Agent reads and acts")
  R --> W

  classDef agent fill:#2563eb,stroke:#1e3a8a,color:#ffffff
  classDef memory fill:#0d9488,stroke:#115e59,color:#ffffff
  classDef note fill:#f59e0b,stroke:#b45309,color:#1f1300
  class W,R agent
  class S,X,Y,Z memory
  class F,P note
```

| Mechanism | Status | Source |
|---|---|---|
| The server observes edits to the files of the tasks (modification time and size; at most 3000 files; dot folders and `node_modules`, `dist`, `build`, `venv`, `target`, `vendor`, `coverage`, `__pycache__` skipped) and records them as traces, at no token cost. It attributes an edit to the owner of the claimed task covering the file; it does not know which process wrote it | code | `forum/hive.mjs:21-23,72-89,134-146` |
| Agent signals: `discovery`, `deadend` (needs evidence), `need` (to the orchestrator), `ask` and `objection` (open a talk; an objection needs a task and evidence), `reply`, `agree`, `confirm`; text up to 300 characters | code | `forum/hive.mjs:17-20,404-462` |
| Fading is a boolean: when a file changes, each `discovery` or `deadend` about it is marked `faded` unless its author is the current owner of the claimed task that covers the file (the server infers the owner; it does not know who wrote the file). A faded trace is no longer shown by the perception step. No decay with time | code | `forum/hive.mjs:142,230` |
| Reinforcement: `confirm` by another agent adds 1 to `strength` and clears the fade; confirming your own objection withdraws it | code | `forum/hive.mjs:412-443` |
| Perception: every hive tool answer appends the new traces about the caller's tasks, their dependencies and files, those addressed to it, and decisions, at most 8, ordered decisions and addressed traces, then objections, then others, then edits. Nothing is pushed between two calls | code | `forum/hive.mjs:224-239` |
| Talks: up to 6 messages including the opening; a 7th reply is refused and the orchestrator arbitrates (also after 240 s without movement). Closing needs `agree` by a party; an objection is closed only by its author. The conclusion stays as a trace | code | `forum/hive.mjs:19,217,420,427-438,623-628` |
| A waiting question comes before new work and wakes an idle agent | code | `forum/hive.mjs:374-376` |
| `hive_next` and `hive_listen` wait inside the server (up to 540 s) at no model cost; each wake-up is a model call with its context | code | `forum/hive.mjs:16,357-402,465-478` |
| Messages shown in chat as short cards; each message may carry one of 12 tones; the tone never changes facts | code (rendering), prompt (use) | `forum/hive.mjs:508-540`; `forum/traits.mjs` |
| An agent reacts to a teammate with `react` in `hive_next`; a reaction that repeats its author's recent words is dropped | code | `forum/hive.mjs:359-369` |
| Your comments while a hive runs wake the orchestrator through `hive_watch`; agents see them only if the orchestrator passes them on with `hive_decide` | code | `forum/hive.mjs:614-619` |

### Assistance

`hive_help` lets an agent whose task is too big, or needs another specialty, ask for up to 3 sub-tasks. The parent goes
back to `open`, reserved to the asker, with the sub-tasks in its `after` list; the orchestrator is told to recruit agents
(or the named teammate in `to` takes them). A task can ask once, a help or fix piece cannot ask, and the hive holds at most
30 tasks (`forum/hive.mjs:481-505,629-638`, code). Recruiting is the orchestrator's launch, so it is a prompt.

### Memory

| Item | Status | Source |
|---|---|---|
| State in `.scratch/<hive>/hive.json`; readable thread in `.forum/<hive>.md`; `spec.md` (goal, done, findings, dead ends, decisions) and one ticket per task rewritten after every change, with no model call | code | `forum/hive.mjs:107-117,157-168` |
| Lessons: the orchestrator may add one (200 characters) when closing; `.scratch/lessons.md` keeps 30, the last 8 (at most 1200 characters) go to the next hives and teams | code | `forum/hive.mjs:93-102,682-700` |
| Checks leave `verified` and `rejected` traces; discoveries and dead ends carry no verified or hypothesis tag (a claim-level tag is not implemented) | code (check traces) / idea (claim tags) | `forum/hive.mjs:577,581`; [roadmap.md](roadmap.md) |

### Tokens in Team

A team member is warned the same way (code: `forum/usage.mjs`, `startUsage` and `overspend` in `forum/server.mjs`): one task per member and mission, counted from the creation of the mission, with 0.6, 1 or 1.5 times `HIVE_TASK_TOKENS` for a low, medium or high reasoning level. The warning comes with the answer to the member's next `forum_post` or `forum_wait`. Only Claude and Codex members are counted.

### Short-lived agents (option)

With **One agent per task** (settings, `orchestrator.ephemeral`), an agent builds one task then ends, or checks the deliveries waiting then ends (code: `forum/hive.mjs`, `allowed` and `spentAgent`). An author waits until the check passes, takes its task back if it fails, and takes the fixes of its own task. `hive_watch` asks the orchestrator to launch one agent per ready task and per delivery to check; agents ask for more hands with `hive_help`. A question to an agent that left is refused and points to its ticket. Off by default; its effect on cost has not been measured.

### Diagnosis

For each Claude and Codex agent, the meter also records the input of its first and largest calls, its tool calls by purpose (working, checking, talking, waiting), its three longest tool outputs and the files it read (code: `plugins/dsh-agent-status/diag.js`). The **Stats** tab shows them under each agent, with rules of thumb that point at a likely cause, and lists files read by several agents. Output sizes in tokens are estimated at four characters per token; the thresholds of the hints are chosen values. Agents reached through an API are not diagnosed.

### Action log

The extension also writes `.scratch/actions.jsonl` as agents work: one line per model call, with the agent, what it did, its weighted cost, its input, cache reads and output, and the estimated size of what its tools returned (code: `actions` in `plugins/dsh-agent-status/diag.js`, `logAction` in `vscode/session.js`). The log icon next to the settings shows the latest 300 and copies them all. Claude reports the output of a call before it is written: it is estimated from the reply, and what remains of the exact total appears as a `written text` line when the agent ends. Agents reached through an API are not logged.

### Usage log

In every mode, the extension appends to `.scratch/usage.jsonl` in the project, after each of your messages, one line per agent with a known consumption: date, mode, agent, model, reasoning level, task, status, input, cache reads, output, duration and number of warnings (code: `journal` in `vscode/session.js`). The **Stats** tab sums it by mode. `in` leaves out cache reads, given in `cached`; they are not separated for the orchestrator. Runs from `scripts/dsh.sh` are not logged.

### Tokens and permissions in Hive

- Allowance per task, in weighted tokens (a cache read counts 0.1, a fresh input token 1, a written one 5; approximate ratios): 150,000 for a medium one (`HIVE_TASK_TOKENS`), 0.6 times that for a simple task, 1.5 for a hard one, 2 for an expert one, counted from the moment the agent takes the task or its check. The count comes from the usage events. Only Claude and Codex agents are counted. An agent that passes the allowance is told in the answer to its next hive tool call, and again at each further multiple; the message also shows in the chat. Nobody is asked and nothing is stopped; an agent that calls no hive tool is not told meanwhile (code: `forum/usage.mjs`, `overspend` in `forum/hive.mjs`; `plugins/dsh-agent-status/meter.js`). The allowances are chosen values, not measured ones.
- A Claude hive agent gets only the hive server and no skill list; the code comment estimates about 7,000 tokens saved per step (estimate, not measured here) (`plugins/dsh-agent-status/index.js:73-81`).
- With the "Project only" permission, Claude agents are told they cannot run commands (`FORUM_CANNOT_RUN`) and the orchestrator runs the checks. The refusal itself comes from Claude Code's `acceptEdits` mode and was not tested here (`lib/config.js:34-36,168`).
- Prompt-only rules: the two stops before launch, "one agent only" as an option, never forbid agents to run commands, cut tasks into at least two (`dsh/hive.md:9,23-34,40`).

## Documented uncertainties

- The native dsh tools `tool-subagent` and `tool-agent-team` stay enabled in Delegation, Team and Hive unless a model has `worker: false` (`lib/config.js:186-189`); their effect was not tested.
- The effect of `HARNESS_NO_RUN` on a real Claude agent was not tested.
- Lease expiry in practice was not exercised; only the code was read.
