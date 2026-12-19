# Architecture

One engine, four organisations.

```
VS Code view ──► extension (vscode/) ──► engine process (app/cli.mjs)
                                             │
              strategies/ (Solo, Delegation, Team, Hive: policies)
                                             │ commands
                 core/  commands → checks → events → projections   (SQLite, journal, replay)
                                             │ activations
              adapters/  managed · native · hybrid  ──►  backends (Codex, Claude, OpenAI-compatible)
```

- **core/** is deterministic and knows no provider: missions, agents, tasks, claims and proofs (Knowledge Engine), budget,
  messages, journal. Every effect is an event; a mission can be replayed.
- **strategies/** only decide: which agents, which tasks, who is asked next. They cannot spend, write or accept anything the core does not allow.
- **adapters/** run a decision with a model, in one of three modalities: *managed* (the model answers, MYRMIND applies the
  changes), *native* (a client with its own tools works in a private copy; only what a task may write is kept), *hybrid*
  (the client reads, MYRMIND writes).
- **app/** are the services around: missions, memory of the project, configuration, keys, quotas, skills, profiles, conversations, attachments.
- **vscode/** shows and forwards; it holds no key and decides nothing.

## Data

| Where | What |
|---|---|
| the memory of the project (`.myrmind/` or outside, your choice) | database, knowledge, conversations, attachments, scratch, backups; private by default |
| `~/.config/myrmind/` | configuration, keys, skills, profiles (never in a project) |
| `~/.local/share/myrmind/` | registry of memories, logins of MYRMIND's own |

Nothing is created in a project before you answer the consent question. Two clones of a repository never share a memory
unless you link them.

## What is enforced and what is asked

Enforced by code: the budget, the permissions of a task (its write set), the secrecy of the memory from the agents, the
proof required to raise a claim, the independence of the check in Hive, the limits of a conversation. Asked of the models
by the prompt: how well they plan, split and review. The full specification is [spec-socle.md](spec-socle.md) (French).
