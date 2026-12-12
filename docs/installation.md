# Installation

Two routes: the VS Code Marketplace, or this repository when you want to modify MYRMIND. Commands below are taken from
`vscode/setup.js`, `lib/dsh.js` and `scripts/`.

## From the VS Code Marketplace

1. Install [Node.js](https://nodejs.org) 20 or later (with npm).
2. Install dsh, the engine MYRMIND runs on, in the tested version (`TESTED` in `lib/dsh.js`):

   ```bash
   npm install -g @deepseek-ai/dsh@0.2.2-rc.5
   ```

3. In VS Code (1.85 or later, `vscode/package.json`), search **MYRMIND** in the Extensions view and install it.
4. Open the MYRMIND view. It checks Node.js and dsh at each start, with an **Install** or **Update** button when one is
   missing or outdated, then lists the models it detects (local servers that answer, API keys already set, subscription
   accounts). Tick what you want and click **Start**.
5. Add other providers in the ⚙ tab.

MYRMIND never installs Node.js or dsh by itself: the button runs the command in a visible terminal (for Node.js on Linux it
opens the download page). It only downloads what it adds: a few packages and, for a Claude Code or Codex provider,
that client's runtime (about 420 MB and 430 MB, `lib/dsh.js`). The extension carries its engine and sets it up in its
storage folder; nothing of yours is in it, so an update keeps your configuration (`vscode/setup.js:1-3`).

## From the repository

| Requirement | Note |
|---|---|
| Node.js ≥ 20, npm | `engines` in `package.json`. The sandbox is dsh's (Landlock, Seatbelt, Windows ACL) |
| VS Code ≥ 1.85 and the `code` command | `scripts/install-extension.sh` calls `code` |
| Claude Code and/or Codex client | only for those subscriptions: `npm install -g @anthropic-ai/claude-code`, `npm install -g @openai/codex` (`lib/clients.js`). An account whose client is missing is skipped, with a message |
| API keys | only for API providers, pasted in the ⚙ tab |
| git and network | `scripts/install-agent-tools.js` clones the skills into `vendor/mattpocock-skills` |
| python3 | `scripts/smoke-test.sh` only |

```bash
node lib/starter.js              # writes config/providers.json if there is none (not in git)
npm install                      # dsh ^0.2.2-rc.5 into node_modules
scripts/setup-profile.sh         # dsh profiles `agents` and `agents-cli` in ~/.dsh
scripts/install-agent-tools.sh   # skills and forum server on each account
scripts/install-extension.sh     # packages vscode/ into curia.vsix and installs it
```

Then reload the VS Code window. `setup-profile.sh` downloads the Claude Code or Codex runtime only if the configuration has
such a provider; after you add one, MYRMIND offers the download. The setting `curia.root` (or `vscode/root.txt`, written
by `install-extension.sh`) tells the extension where the repository is. From a terminal, `scripts/dsh.sh` run in a project
folder starts dsh with the generated patches.

## Accounts

Each Claude account is a configuration folder (`~/.claude-<name>`); Codex uses `~/.codex` or `~/.codex-<name>`. Declare
them in the ⚙ tab or in `config/providers.json` ([configuration.md](configuration.md#providers)). MYRMIND never reads or
copies OAuth tokens: it runs the official clients. After adding an account, run **Install skills and forum** in the ⚙ tab.

## Skills

The 27 published skills of [Matt Pocock](https://github.com/mattpocock/skills) are installed at first launch of the
Marketplace extension, or by `scripts/install-agent-tools.sh`. The Marketplace extension updates them with its own
updates; from the repository run `git -C vendor/mattpocock-skills pull`, then the script again. Your own skills:
[configuration.md](configuration.md#your-own-skills).

## Historical identifiers

The project was previously named CUR.IA and some technical names are kept; renaming them would change behaviour and
break existing installations.

| Identifier | Where |
|---|---|
| `~/.config/curia/keys.env`, `~/.config/curia/skills/` | API keys and your skills (`lib/keys.js:8`, `lib/skills.js:8`) |
| `~/.config/agent-harness/keys.env` | former key file, still read if the new one is absent (`lib/keys.js:9`, `scripts/dsh.sh`) |
| extension and npm name `curia`, command `curia.open`, setting `curia.root`, view `curia.view`, `curia.vsix` | `vscode/package.json`, `scripts/install-extension.sh` |
| `CURIA_<ID>_KEY` | variable name generated for a provider that needs one (`lib/keys.js:46`) |
| mode keys `agent`, `subagents`, `squad`, provider type `openai` | `config/providers.json` ([configuration.md](configuration.md)) |
