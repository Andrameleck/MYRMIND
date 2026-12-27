# Frequently asked questions

**What is MYRMIND?** An open-source, provider-independent tool for orchestrating agents powered by large language models. It explores *when, how, and whether* AI agents should work together. See the [README](../../README.md).

**Is it better than using one model directly?** Not shown. No controlled comparison exists ([limits](limits.md), [experiments](../science/experiments.md)). SOLO, one agent with engine checks, is in the tool precisely so that you can compare.

**Does it save tokens?** Not demonstrated. Tokens are counted (weighted) so that cost can be studied; the optimisations that exist are off by default and showed no saving in the one probe made.

**Which organisation should I choose?** The documentation says what each is meant for ([overview](../science/overview.md)) but that is design intent, not a result. Start with SOLO for small or sequential work; try DELEGATION when work splits into independent parts.

**What is the difference between an agent and a model?** An agent is an identity with a state and a history; a model is what an activation uses to think. Several agents can use the same model, and then they share its blind spots. See the [glossary](glossary.md).

**Why does HIVE have no leader, yet a "common engine"?** Agents choose their own actions from what they perceive, with no agent assigning work to another. The engine still applies the common rules, sizes the population, runs deterministic steps and ends or suspends the mission. See [hive](../science/hive.md).

**What do the permission levels mean?** *Managed access* (default): clients get no tools of their own. *Hybrid access allowed* and *Native access allowed*: a client may read, or work with its own tools in a private copy. Read the known limit on credentials in [SECURITY.md](../../SECURITY.md) first.

**Where is my data?** In the memory of the project (in the project or outside it, your choice), plus `~/.config/myrmind` and `~/.local/share/myrmind`. Nothing is created in a project before you answer the consent question. An update replaces the software, not your data ([architecture](../architecture.md)).

**Can I delete a backup that may hold a secret?** Yes: *MYRMIND: Delete a backup marked at risk…* in the command palette. It asks before deleting, and you can then no longer undo any change saved for that activation. The marking is by shape: a backup that is not listed is not shown to be free of secrets.

**A mission stopped. Is it lost?** A mission can end with a status (shown as Completed, Failed or Cancelled) or be left open (suspended) and resumed. A suspended mission is shown in the conversation as not finished and not running, with its reason, and you can resume it with the same mission (0.6.2). A pause is not recorded by the engine, so it is not shown as a state of its own. Resuming rebuilds the local state from the journal; a remote session is continued only where the access allows it, and what only the provider held may be lost (see [limits](limits.md)).

**Can I trust a "validated" claim?** It means a review by a qualified method (a test run by the engine, you, an independent review) exists. It does not mean the claim is true. See [knowledge-engine](../science/knowledge-engine.md).

**How do I report a security problem?** See [SECURITY.md](../../SECURITY.md): private reporting is not yet enabled; do not publish details.

**How do I contribute?** See [CONTRIBUTING.md](../../CONTRIBUTING.md).
