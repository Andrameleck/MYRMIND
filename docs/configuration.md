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

Provisional (0.6.15, #61): a Codex subscription runs in Managed only, whatever the level; the stored level is kept.

`project` (default), `auto`, `full`: stored values, unchanged. They select the **execution modalities allowed**; they do not switch the sandbox off, and a level allows a modality without obliging its use. MYRMIND never goes beyond the level you choose nor raises it by itself:

| Level (stored) | Name shown | Modalities offered |
|---|---|---|
| `project` | Managed access | managed: the model answers, MYRMIND carries out every step |
| `auto` | Hybrid access allowed | managed, hybrid: a client uses its own tools in a private, read-only copy of the project |
| `full` | Native access allowed | managed, hybrid, native: a client uses its own tools in a private, writable copy; the changes are compared with the original before they are applied |

The names shown and their descriptions come from `vscode/permission-levels.json`. Hybrid and native need Linux with bubblewrap (`/usr/bin/bwrap`): elsewhere the clients of subscriptions are not run (by reading the code; not tested on Windows or macOS, not established for remote environments). The limit on credentials (#61) applies as soon as client tools are allowed (`auto` and `full`).

An unknown level is treated as `project`. The earlier engine's levels were wider (`full` let a client act in the project
itself); the equivalence here is deliberately stricter.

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
