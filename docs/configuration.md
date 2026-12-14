# Configuration

Everything lives in `config/providers.json` (local, never published), editable in the ⚙ tab. `node lib/config.js`
regenerates the dsh files; `scripts/dsh.sh` and the extension run it for you. Behaviour tied to each setting is in
[modes.md](modes.md) and [architecture.md](architecture.md).

## Providers

A provider is an account or a server.

| `type` | Access | Authentication | Fields |
|---|---|---|---|
| `claude` | subscription, through the official Claude Code client | sign-in of the client in an account folder | `configDir` (for example `~/.claude-work`) |
| `codex` | subscription, through the official Codex client | same | `configDir` (`~/.codex`, `~/.codex-<name>`) |
| `openai` | any API over HTTP: OpenAI, Anthropic, Gemini, Mistral, DeepSeek, Groq, xAI, OpenRouter, Together, Ollama, LM Studio, vLLM, llama.cpp, Open WebUI | environment variable holding the key | `baseURL`, `apiKeyEnv`, `api` |

`openai` is a historical name: it means any API, not only OpenAI's (`lib/config.js:22-24`). A subscription whose client is
neither `claude` nor `codex` needs its own adapter (see `plugins/dsh-llm-claude-cli`); use the service's API if it has one.

API fields:

| Field | Role |
|---|---|
| `api` | protocol: `openai-completions` (default), `openai-responses`, `anthropic-messages`, `google-generative-ai` |
| `baseURL` | address of the API |
| `apiKeyEnv` | the **name** of the environment variable holding the key, never the key. Empty for a server without key |

In the ⚙ tab, paste the key: it is saved in `~/.config/curia/keys.env` (mode 600), or add `NAME=key` lines by hand. The
**Type** list fills protocol, address and variable name from `lib/presets.json` (usual values, check them with your
provider). A provider's models are then fetched from its server, 25 added at most per request (`vscode/media/main.js:611`).
The former `~/.config/agent-harness/keys.env` is still read when the new file does not exist (`lib/keys.js:8-9`).

**Availability** (`lib/health.js`): free servers speaking `openai-completions` get a one-token probe (result kept 30
minutes); a silent server gets no task. Paid APIs and other protocols are assumed available, since probing would cost money.
**Quota gauges** exist only for Claude and Codex subscriptions (`lib/quota.js`). A paid API is billed by use.

## Models

Each entry:

| Field | Role |
|---|---|
| `id`, `provider`, `model` | catalogue id, provider id, identifier at the provider |
| `short` | prefix of agent names (`sol`, then `sol_1`, `sol_2` for several) |
| `cost` | `free`, `low`, `medium`, `high`: how sparingly the orchestrator should use it; in Hive also gives the tier (low: light, medium: medium, high: expert) |
| `tier` | Hive only: `light`, `medium` or `expert`, overrides the tier from `cost`. A free or local model is medium from about 100 billion parameters (guessed from its name and profile), light below |
| `strengths`, `weaknesses`, `tasks` | free text the orchestrator reads to choose; be concrete |
| `parallel` | how many copies may run at once (a server that handles one request at a time) |
| `contextWindow` | default 128,000 for a paid model, 32,768 for a free one |
| `worker: false` | the model cannot be an agent (it can still be the orchestrator) |
| `disabled` | the model is ignored |
| `reasoning` | on a provider or model: `"yes"` or `"no"` overrides level detection |

Models you cannot launch do not reach the orchestrator's "Workers" list. In the ⚙ tab, tick the models agents may use; an
unticked model gets no delegation tool and the forum refuses it in a team (`lib/config.js:69-71`, `forum/server.mjs:438-440`).
Tiers are written to `config/tiers.json` (`lib/config.js:72-76,214`).

## Orchestrator and modes

`orchestrator.agent` (a model id), `orchestrator.effort` (its [reasoning level](#reasoning-levels)) and `orchestrator.mode`:

| `mode` | Name | Instructions |
|---|---|---|
| `hive` (default) | Hive | `dsh/hive.md` |
| `squad` | Team | `dsh/orchestrator.md`, editable in the ⚙ tab (default `dsh/orchestrator.default.md`); **Default version** restores it |
| `subagents` | Delegation | `dsh/subagents.md` |
| `agent` | Solo | `dsh/agent.md` |

The generated file `dsh/orchestrator.generated.md` appends the "Workers" list and the quotas to the mode's instructions
(`lib/config.js:224-230`). Team style (`style`: `normal`, `office`, `grail`) only affects Team mode.

Hive environment variables (defaults suit normal use): `HIVE_TASK_TOKENS` (150000: weighted tokens a medium task may use before its agent is told; other levels in proportion; also used for Team members),
`HIVE_MAX_AGENTS` (6, advice only), `HIVE_LEASE_S` (900), `HIVE_MAX_TALK` (6),
`HIVE_WAIT_S` (540). Team: `FORUM_DEBATE_LIMIT` (8), `FORUM_MAX_CHARS` (600), `FORUM_MAX_ENTRIES` (60), `FORUM_WAIT_S`
(540), `FORUM_MAX_REACTIONS` (4).

### Your own rules (Team mode)

The Team policy is plain text; add rules in the ⚙ tab, for example:

```markdown
## Project rules

- Teams of 3 members at most.
- A model from another provider reviews every change to the public API.
- Never call opus without asking me first.
- A task is done only when `npm test` passes.
```

They are instructions to the orchestrator, not limits enforced by code ([architecture.md](architecture.md#enforced-or-asked)).

## Complete example

One subscription to lead, a second for variety, a hosted API and a local model. Keep only what you have: one provider and
one model are enough to start. Model names change: use those your provider offers.

```json
{
  "orchestrator": { "agent": "claude-sonnet", "effort": "low", "mode": "hive" },
  "providers": [
    { "id": "claude", "type": "claude", "configDir": "~/.claude" },
    { "id": "codex", "type": "codex", "configDir": "~/.codex" },
    { "id": "mistral", "type": "openai", "baseURL": "https://api.mistral.ai/v1", "apiKeyEnv": "MISTRAL_API_KEY" },
    { "id": "ollama", "type": "openai", "baseURL": "http://localhost:11434/v1" }
  ],
  "models": [
    { "id": "claude-sonnet", "provider": "claude", "model": "claude-sonnet-5-5", "short": "sonnet", "cost": "medium",
      "strengths": "fast and reliable", "tasks": "team lead, design, code, debugging, review" },
    { "id": "claude-opus", "provider": "claude", "model": "claude-opus-5-5", "short": "opus", "cost": "high",
      "strengths": "complex architecture, scientific writing", "weaknesses": "costly: expert on demand only",
      "tasks": "hard design the team cannot settle" },
    { "id": "codex-sol", "provider": "codex", "model": "gpt-6.1-sol", "short": "sol", "cost": "medium",
      "strengths": "technical documentation, planning, math", "tasks": "implementation, documentation, review" },
    { "id": "mistral-large", "provider": "mistral", "model": "mistral-large-latest", "short": "mistral", "cost": "low",
      "tasks": "bounded implementation parts, tests" },
    { "id": "qwen-local", "provider": "ollama", "model": "qwen3-coder:30b", "short": "qwen", "cost": "free",
      "weaknesses": "slow; check its output", "tasks": "exploration, summaries, repetitive edits",
      "parallel": 1, "contextWindow": 32768 }
  ]
}
```

A single model served by an OpenAI-compatible API works the same way:

```json
{
  "orchestrator": { "agent": "my-model", "effort": "medium", "mode": "squad" },
  "providers": [{ "id": "my-api", "type": "openai", "api": "openai-completions", "baseURL": "https://my-api.example/v1", "apiKeyEnv": "MY_API_KEY" }],
  "models": [{ "id": "my-model", "provider": "my-api", "model": "model-name", "cost": "medium", "short": "model" }]
}
```

No brand or subscription is required: one declared model is enough for every mode, and the `claude` and `codex` clients are
only needed for such providers.

## Permissions

`"permissions"` in `config/providers.json`: `project` (default), `auto` or `full`. The selector under the message box sets
it for the orchestrator and every agent; the mapping to each client is in
[architecture.md](architecture.md#security-and-permissions).

## Reasoning levels

**Orchestrator**: you pick its level under the message box; the list follows the model.

**Agents**: the orchestrator picks a level with the model: `low` for mechanical work, `medium` by default, `high` for hard
problems (prompt, `lib/config.js:195`). It shows next to the model in the **Stats** tab and on the forum. Each model gets
three delegation tools (`agent_x__low`, `agent_x`, `agent_x__high`), which lengthens the orchestrator's tool list.

| Provider | Where the levels come from |
|---|---|
| Codex | listed by the client for each model |
| Claude Code | listed by the client, the same for all models |
| Anthropic and Gemini APIs | built into the protocol |
| Other APIs and local servers | detected: two tiny requests per model, once (**Refresh** in the Stats tab asks again) |

If detection is wrong, set `"reasoning": "yes"` or `"no"`. From the command line (`scripts/dsh.sh`) nothing is detected: set
`"yes"`. A model without levels runs with its own default (`lib/efforts.js`, `lib/config.js:84-92`).

## Questions before the work

In all modes the policy asks the orchestrator to load the skill `grilling` when a substantial request leaves decisions open:
one round of at most 5 numbered questions, each with a recommended answer, then a short restatement of the task. The
extension shows them as a form. To skip it, say "go ahead without asking" or edit the *Framing the task first* section of
the Team policy. These are prompts, not code.

## Minimal code

**⚙ → Minimal code** (`orchestrator.lean`) gives the [Ponytail](https://github.com/DietrichGebert/ponytail) rules (MIT,
`dsh/lean.md`) to every agent that writes code, in every mode: nothing that was not asked for, reuse before writing.
Off by default. Its effect on cost and quality has not been established.

## Your own skills

A skill is a folder with a `SKILL.md`: a name, a one-line description telling agents when to use it, then instructions.

```markdown
---
name: release-notes
description: Write release notes from the commits since the last tag. Use when asked for a changelog.
---

Group changes into Added, Changed and Fixed. One line each, written for users, not developers.
```

**Add a skill** in the ⚙ tab copies the folder to `~/.config/curia/skills/` and links it into every account and the
orchestrator. The folder name (lowercase, digits, dashes) is the skill's name; yours replaces a bundled skill of the same
name. After adding an account, use **Install skills and forum**. The 27 bundled skills are
[Matt Pocock's](https://github.com/mattpocock/skills) (MIT; MYRMIND is not affiliated with their author). Agents act on a
skill with their usual rights on your files: add only skills you have read.

## Commenting while it works

The message box stays active during a turn. A comment reaches the orchestrator before its next step, without interrupting the
current model call or tool (`plugins/dsh-steer`, file `HARNESS_STEER`). A comment sent after the last step is lost.

## Names

A single agent of a model takes its `short` name (`sol`); several are numbered (`luna_1`, `luna_2`). Team names are random,
from 80s and 90s pop culture (`forum/server.mjs:30`).

## Importing from Zoo Code or Roo Code

```
node scripts/import-zoo.js export.json           # preview
node scripts/import-zoo.js export.json --apply   # merge into config/providers.json
```

The `settings.json` export (`providerProfiles.apiConfigs`) is read profile by profile; each provider becomes a MYRMIND
preset with its address, model and context size when given. Keys in the export are ignored: the script prints the variable
to set. Providers with no equivalent (Bedrock, Vertex, VS Code LM, OAuth) are listed as skipped.
