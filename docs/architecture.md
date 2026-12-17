# Architecture

Each statement carries its status: **code** (enforced by a program path), **prompt** (an instruction to a model) or
**idea** (not implemented). Sources are `file:line`. The behaviour of each mode is in [modes.md](modes.md).

```
VS Code (MYRMIND extension, webview)
   │  spawns dsh, sets HARNESS_* variables
   ▼
dsh (profile agents-cli)
   │  orchestrator: official claude or codex client (plugins/dsh-llm-claude-cli) or any API model
   ├── Claude / Codex agents: official sub-agents (dsh-subagent-* plugins)
   ├── API agents: HTTP models, `spawn` sessions inside the dsh sandbox
   └── forum MCP server (forum/server.mjs): Markdown threads in <memory>/forum, state in <memory>/scratch (<memory> = <project>/.myrmind or the external folder the user authorised)
```

## Layers

| Layer | Content | Where |
|---|---|---|
| Governance | priorities, arbitration, escalation to you | policy files in `dsh/`; `forum_supervise`, `hive_watch` |
| Planning | cutting the goal, done criterion, budget statement | the orchestrator model, following its policy |
| Allocation | model and level per agent, file ownership, tiers | orchestrator (prompt); `forum_team` and `hive_next` check parts of it |
| Execution | agent loop, tools, sandbox | dsh and the official `claude` and `codex` clients |
| Communication | typed messages, waiting, limits | `forum/server.mjs`, `forum/hive.mjs` |
| Memory | spec, tickets, lessons, skills | `forum/*.mjs`, `<memory>/scratch/`, `lib/skills.js` |
| Observation | tokens per agent, quotas, server health | `plugins/dsh-agent-status`, `lib/quota.js`, `lib/health.js` |

## Enforced or asked

A rule **enforced** by code holds whatever a model does. A rule **asked** is a prompt: models usually follow it, nothing
guarantees it. Mode-specific rules are in [modes.md](modes.md); this table lists the cross-mode ones.

| Rule | Status | Source |
|---|---|---|
| The mode is chosen by you. The forum tools and hive tools of other modes are not offered, Solo has no delegation tool and Delegation has no forum. dsh's own `tool-subagent` and `tool-agent-team` stay enabled outside Solo unless a model has `worker: false`; their effect was not tested ([modes.md](modes.md#documented-uncertainties)) | code | `lib/config.js:149-150,186-189,256`; `forum/server.mjs:608-614,627` |
| Agents are built only from models you ticked (`worker` not `false`, not `disabled`); a free server that fails its health probe is not listed | code | `lib/config.js:69-71` (`isWorker`); `lib/health.js` |
| Team size, file ownership at creation, provider and free-model mix, message and debate limits, reserved entry types | code | [modes.md#team](modes.md#team) |
| Task dependencies, tier matching, a checker name different from the author, leases, talk limit | code | [modes.md#hive](modes.md#hive) |
| `praise`, `blame`, reactions and lessons belong to the orchestrator; `resolved` also accepts the human | code for Claude and Codex members; an API agent shares the orchestrator's forum server and could post as it | `forum/server.mjs:107-113`; `scripts/install-agent-tools.js:26,38` |
| Only the orchestrator posts `decision` | prompt (the server accepts it from any member) | `forum/server.mjs:104-150` |
| Claude and Codex agents run with the permission level you chose | code | `lib/config.js:33-38,168-183` |
| Writes by an agent outside its files | not checked | |
| Human approval of the team or the plan | prompt | `dsh/orchestrator.default.md:114`, `dsh/hive.md:33` |
| Cheapest capable model first; experts only on demand; cross-provider review; one agent below 3 independent parts | prompt | policy files |
| Token budget stated, stop when the criterion is met, result checked before reporting | prompt | policy files |
| Framing questions before a substantial unclear task (at most 5, numbered, with a recommended answer) | prompt | `lib/config.js:197-206`; policy files |
| Reasoning level of an agent matches the difficulty of its task | prompt (the orchestrator picks the tool variant) | `lib/config.js:195` |
| A token budget per mission | code in Hive (the queen is asked past it); Team only warns an agent that spends much on its task ([modes.md#tokens-in-team](modes.md#tokens-in-team)) | `forum/hive.mjs` |

The editable policy applies to Team mode only. Solo, Delegation and Hive use fixed files (`dsh/agent.md`,
`dsh/subagents.md`, `dsh/hive.md`). The orchestrator reads `AGENTS.md` and `AGENTS.local.md` of the project but not its
`CLAUDE.md` (`dsh/orchestrator.patch.yml`); Claude and Codex agents read their own project files natively.

## Components

- **`config/providers.json`** (local, not in git): single source. `lib/config.js` generates `dsh/agents.patch.yml`,
  `dsh/orchestrator.model.yml`, `config/tiers.json` and the instruction file `dsh/orchestrator.generated.md`
  (workers sorted from free to expensive, quotas, the `ask` block form).
- **Orchestrator with a subscription**: `plugins/dsh-llm-claude-cli` runs `claude -p --tools ''` or `codex exec -s read-only`,
  sends the whole transcript at each step and expects JSON `tool_calls`. A protocol reminder is added, claims of
  "unavailable tools" without a call are rejected, with one retry (`plugins/dsh-llm-claude-cli/index.js:60-67,143,180`).
- **Agents**: one dsh sub-agent per model and reasoning level; the forum identity comes from `HARNESS_AGENT`.
- **`plugins/dsh-agent-status`**: reads token counters, writes events to `HARNESS_EVENTS`, adds allowed folders
  (`HARNESS_WRITABLE`), shortens the delegation tool descriptions, limits Claude agents to
  `Read,Edit,Write,Bash,Glob,Grep,Skill,WebFetch,WebSearch`.
- **`plugins/dsh-steer`**: injects your comments (`HARNESS_STEER`) before the orchestrator's next step.
- **`plugins/dsh-llm-script`**: scripted model for `scripts/smoke-test.sh`.
- **Forum server** (`forum/server.mjs`, `forum/hive.mjs`): zero-dependency stdio MCP server over Markdown files.
- **Skills** (`lib/skills.js`): the bundled skills (`vendor/`, cloned at install) and yours (`~/.config/curia/skills/`) are
  linked into each account and into `~/.agents/skills`; only links pointing to those two folders are replaced or removed.
- **Extension**: `vscode/extension.js` (host), `session.js` (dsh process and state), `setup.js` (first launch), `media/`
  (interface; fonts Share Tech Mono and Source Serif 4 under the SIL OFL).

## Forum, spec, tickets, lessons

Team and Hive keep their shared memory as files, written by the server without a model call.

| File | Content | Written by |
|---|---|---|
| `<memory>/forum/<thread>.md` | one thread per mission, entries `## [n] TYPE — author → addressee — time` | server on each post |
| `<memory>/scratch/<thread>/spec.md` | goal, done criterion, team, interfaces, decisions (Hive: findings, dead ends, decisions) | server; Team members add interfaces |
| `<memory>/scratch/<thread>/issues/NN-<name>.md` | what to build, assignee, blocked by, files, status, criteria, comments | server; in Team the assignee ticks criteria and notes dead ends (not verified); in Hive the server ticks them when the task is `done` |
| `<memory>/scratch/<hive>/hive.json` | Hive state: tasks, traces, agents | `forum/hive.mjs` |
| `<memory>/scratch/lessons.md` | up to 30 one-line lessons; the last 8 go to the next team or hive | the orchestrator, when closing |

The format follows Matt Pocock's `to-spec` and `to-tickets` skills. Sources: `forum/server.mjs:264-341`,
`forum/hive.mjs:93-117`.

**Resuming a conversation** restores its messages, not its team. Spec and tickets stay on disk;
`forum_team(from_thread=<old thread>)` starts a new team whose spec points to the old one (`forum/server.mjs:420-423,306`).

## Tokens

- **Recorded** (code): per agent, input tokens (cached ones included), cached tokens and output tokens, read from Claude
  `assistant` and `result` events and Codex `thread/tokenUsage/updated`; per orchestrator request, input and output. Counts
  appear in the **Stats** tab and stay in the conversation history; each agent's totals are also appended to `.scratch/usage.jsonl`
  (`plugins/dsh-agent-status/meter.js`, `index.js:29-96`).
- **Not recorded**: money, reasoning tokens as a separate count, task success.
- **Cache is counted in input**: input includes cache reads and writes, so a total hides the split. Compare fresh input,
  cached input, output and subscription quota separately. No measurement of the cached share is available in this repository.
- **Quotas** (code): `claude -p /usage` and Codex `app-server` `account/rateLimits/read`; no quota for API providers
  (`lib/quota.js`). Between equally suited accounts the orchestrator is asked to take the one with the most headroom (prompt).
- **Savings by design** (code, not measured here): waiting makes no model call; messages are capped; delegation tool
  descriptions are shortened; Hive agents receive only their server.
- **Savings by instruction** (prompt): state the done criterion and budget first, free models first, short prompts, no
  re-reading of checked work. Figures in the prompts ("0.5 to 2 million tokens per team member", "0.1 to 1 million per
  sub-agent", "400 to 600 thousand per usual task") are authors' estimates, not measurements
  (`dsh/orchestrator.default.md:20`, `dsh/subagents.md:10`, `forum/hive.mjs:39`).
- The savings have not been measured ([benchmark.md](benchmark.md)).

## Security and permissions

| Level (`permissions`) | Orchestrator and API agents | Claude agents | Codex agents |
|---|---|---|---|
| `project` (default, "Project only") | write in the project and allowed folders (dsh sandbox `workspace-write`) | `acceptEdits` | `never` ask, sandbox pinned to `workspace-write` |
| `auto` ("Approve for me") | same | `auto` | `approve-for-me`, `workspace-write` |
| `full` ("Full access") | no sandbox | `bypassPermissions` | approvals and sandbox bypassed |

Source: `lib/config.js:33-38,168-183`. The level applies to the orchestrator and every agent; changing it is ignored while a
session runs (`vscode/extension.js:370-379`). Nothing asks you per command: agents run unattended, so what is not allowed
is refused. A modal asks before `full` and applies to all projects until you change it. Folders outside the project
that your message mentions trigger a dialog (once or always); they travel in `HARNESS_WRITABLE`
(`vscode/extension.js:318`). The orchestrator with a subscription has no native tool (`--tools ''`) and Codex runs
`read-only` as orchestrator. Skills are text that agents obey with their rights: read them first. API keys stay out of
the repository (`~/.config/curia/keys.env`, file mode 600: `lib/keys.js:32-34`).

## Known limits

- No benchmark has compared the modes ([benchmark.md](benchmark.md)); results of the cited literature are in [science.md](science.md).
- Much of the organisation is prompt, not code (table above).
- Agents share one working folder; file ownership is checked at team creation only.
- Agent sessions end with their client or dsh run. Hive state persists on disk across sessions; resuming a chat does not resurrect its earlier agents.
- A subscription orchestrator resends its whole history at every step (no token streaming, no images).
- Linux is the tested system; macOS and Windows support is recent. CI installs the packaged extension on the three systems and runs one Solo mission against a fake model (`.github/workflows/test.yml`, `scripts/ci/test-extension.js`). No test covers Delegation, Team or Hive.
