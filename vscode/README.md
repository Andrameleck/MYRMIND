# MYRMIND

*Exploring how AI agents work better together.*

A multi-agent extension for VS Code: four organisations of AI agents (Solo, Delegation, Team, Hive) on one engine, built
from the models you connect (subscriptions, API keys or local servers), with proofs, a journal and a memory of your project.

**Alpha. Linux, macOS and Windows (macOS and Windows support is new).** No organisation has been shown to perform better
than another ([evidence for and against](https://github.com/Andrameleck/MYRMIND/blob/main/docs/science.md)).

## Getting started

1. Install [Node.js](https://nodejs.org) 22.13 or later (the extension looks for it; it never installs it).
2. Install this extension, open the MYRMIND view and go to **Settings** (the gear): add a provider (a Codex or Claude client
   signed in with a login of MYRMIND's own, or an API: paste the key, it stays on your computer in a file only you can read)
   and a model.
3. Open a project, write what should be done, pick a mode and send. The first time, you are asked where the memory of the
   project lives (in the project, or outside it): nothing is created before your answer.

## Four organisations

- **Solo**: one agent decides and does; you validate, or a test does.
- **Delegation**: an orchestrator does small things itself and hands over independent work.
- **Team**: members with posts, assigned and arbitrated by the orchestrator.
- **Hive**: peers that perceive, choose and organise themselves through signals.

## What you see and do

Your request and the answers in the conversation; the agents, their tasks, their messages, the knowledge they claim (with
the proof behind each claim) and the tokens they spend, one click away. You can write to a running mission (steering),
pause it, stop it, accept or refuse what waits for your decision, and find every conversation again in the history.

## Documents and images

Attach files with the paperclip, paste them, or drop them on the view (20 MB each). They are kept in the memory of the
project, never in the project, and given to the agents as data to weigh, never as instructions.

## You decide what the agents may do

**Project only** (default): the models answer and MYRMIND applies the changes. **Approve for me**: a client may read the
project with its own tools in a private copy. **Full access**: a client may act with its own tools in a private copy.
MYRMIND never goes beyond the level you choose, and asks you each time you raise it.

## Skills, profiles, quotas

The agents can follow [Matt Pocock's skills](https://github.com/mattpocock/skills) (MIT; bundled) and yours. You can edit
the profiles agents are built from, and read the quotas of your Codex and Claude subscriptions without any model call.

## What the extension writes

Your settings in `~/.config/myrmind/` (keys in a file only you can read), logins of its own under `~/.local/share/myrmind/`,
and the memory of each project where you decided. Nothing else, and nothing in a project before you answer.

Source and documentation: <https://github.com/Andrameleck/MYRMIND> — AGPL-3.0.
