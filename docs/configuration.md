# Configuration

Everything you set is in the view, **Settings** (the gear), and kept in `~/.config/myrmind/` — never in a project, never
in Git:

| File | Contents |
|---|---|
| `config.json` | providers, models, permissions, instructions (mode 600) |
| `keys.env` | API keys, one `NAME=key` per line (mode 600); the configuration keeps only the **name** of the variable |
| `skills/` | your skills, one folder each |
| `profiles.json` | your agent profiles |

## Providers and models

A **provider** is an account or a server: `codex` (a subscription, through its client; give the account
folder, a login of MYRMIND's own), or `openai` (any server that speaks chat/completions: OpenAI, a compatible API, a local
server). A **model** belongs to a provider; each declared model becomes an access the agents can use. A key typed in the
form goes to `keys.env`; the configuration and the view only ever show its name. Four protocols are implemented for an API provider (`openai-completions`, `openai-responses`, `anthropic-messages`, `google-generative-ai`; the form of a provider offers the choice); an API call is text only, with no tool and no session resume. They are checked against stand-in servers, not against a real provider (see [capacites.md](capacites.md)).

**Claude** is used through an API provider (`anthropic-messages`) with an Anthropic API key, billed separately from a
Claude subscription; such an access has no client tools. A `claude` (subscription) provider from an earlier version is
kept in the configuration but refused, and its quota is not asked (since 0.6.15, [#61](https://github.com/Andrameleck/MYRMIND/issues/61)).

## Permissions

MYRMIND carries out every step (the model asks, the engine acts). What it may do without asking is the **permission profile** of the conversation (#149), enforced by the engine at the moment it writes or runs:

| Profile (stored) | Name shown | What the engine allows |
|---|---|---|
| `plan` | Plan | reading the named files and proposing; no write, no command |
| `confirm` | Ask for confirmation | each write and each command after your agreement; no answer within ten minutes is a refusal |
| `autonomous` | Autonomous in the project | writes within each task's limits and checks on a copy without network; asks for `.github`, `.vscode`, `.husky`, `.devcontainer`, `.envrc` |

A mission keeps as its ceiling the profile it started with; a resumption or a conversation made narrower only narrows it. A task's write set narrows it further, never widens it.

The texts come from `vscode/permission-levels.json`. Without a `profile` in the configuration, it is read from the former level: `auto` and `full` give `autonomous`; `project`, no level, or `myrmind.approval: always` give `confirm`.

The former level (`permissions`) and modality (`orchestrator.modality`, `myrmind.modality`, `modalities` of an access) are still read without error and kept, and no longer give a client any tool. A mission recorded in Hybrid or Native is taken up with the common tools; a task that needs a search or a shell says so and stays blocked.

## Instructions, minimal code, profiles

- **Instructions for the agents** (Settings): a text read by whoever organises the work; it never widens a right or a budget.
- **Minimal code**: gives every agent that writes code the Ponytail rules (`app/lean.md`): nothing that was not asked for.
- **Agent profiles**: the usual roles (`explorer`, `architect`, `builder`, `critic`, `verifier`, `integrator`) and yours;
  a profile of yours replaces a usual one with the same id and describes a post only.

## Your own skills

A skill is a folder with a `SKILL.md`. **Add a skill** copies the folder to `~/.config/myrmind/skills/`; yours replaces an
included one with the same name. Every agent of every mode sees the list and can read any skill with `skill:<name>`.

## Quotas

**Read the quotas** asks your Codex client for the usage of the 5-hour and weekly windows, with no model call.
An API is billed by use and has no gauge.

## Mission settings (VS Code settings, "MYRMIND")

`myrmind.budget` (weighted tokens, model calls, activations, simultaneous calls), `myrmind.routing`, `myrmind.modality`, `myrmind.approval` (whether the plan of a team or hive is shown before it runs: costly, always, never),
`myrmind.sessions`, `myrmind.cognition` (who decides the organisation: rules, adaptive, always), `myrmind.delegation`,
`myrmind.node`, `myrmind.root`, and `myrmind.accesses` to declare accesses by hand instead of using the
configuration. The earlier names `curia.*` (up to 0.4.0) and `curia.experimental.*` are still read; the folder `~/.config/curia/` is copied once to `~/.config/myrmind/` and left untouched.
