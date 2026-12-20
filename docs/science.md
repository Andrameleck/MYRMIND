# Research basis and limits

MYRMIND compares organisations of LLM agents. No controlled comparison of its four modes is available, and no cited study evaluated MYRMIND. The literature below motivates hypotheses; it does not establish a preferred mode. This is a focused selection, not a systematic review. See the [benchmark protocol](benchmark.md) for experiments and [modes](historique/modes.md) for implemented behaviour.

## Concepts and their implementation

The distinction between an executable rule and a prompt instruction matters more than the biological metaphor. La Malfa et al. [22] caution against applying multi-agent terminology without specifying agency, environments and coordination.

| Concept | Representation in MYRMIND | Difference or limit | Testable hypothesis |
|---|---|---|---|
| Hierarchical coordination | Delegation assigns work through an orchestrator; Team adds grades and direct communication | Most choices of decomposition and review follow prompts; an orchestrator remains in Hive | Does central arbitration reduce integration failures enough to pay for its calls? |
| Blackboard [12, 14] | Shared forum, spec and tickets in Team/Hive | No general controller activates specialists from arbitrary board content; Hive assigns the next eligible queued task | Do shared records reduce repeated investigation? Requires a memory ablation |
| Stigmergy [16] | Hive observes file changes and exposes relevant traces on tool calls | File observation uses metadata, not semantic analysis; direct messages and central arbitration remain | Does exposing relevant changes prevent duplicate or conflicting work? Requires a trace ablation |
| Cognitive stigmergy [17] | Agents deliberately read and update symbolic artifacts: findings, dead ends, tickets | These are engineered records, not evidence of emergent intelligence | Do explicit records improve recovery when an agent changes? |
| Transient markers [18] | File changes can mark discoveries/dead ends as faded | No time decay. The exception compares trace authorship with the inferred task owner, not the actual writer; another agent can reinforce a trace | Does fading reduce reliance on obsolete claims without hiding useful ones? |
| Shared external memory [13] | Specs, tickets and a short lessons file survive agents | No trained memory, similarity retrieval or measured learning; relevance and truth are not guaranteed | Does retained memory help a fixed task sequence compared with reset memory? |
| Model routing [11] | Orchestrator selects from model profiles; Hive queue uses declared model tiers | No trained router or empirical allocation optimiser; provider diversity does not establish model diversity | Does profile-based allocation beat a fixed model at matched resources? |
| Independent validation [1, 2] | Hive requires a different declared checker name; Team requests cross-provider review in its policy | Checker names are not authenticated; another agent may use the same model. A declared command is not executed by the server; a pass does not prove correctness | Does independent checking catch more defects than self-review with tests? |

Implementation anchors: `claimable`, `sense`, `evolve`, `check` in `forum/hive.mjs` *(code retiré avec l'ancienne architecture)*, `forum_team` and board records in `forum/server.mjs` *(code retiré avec l'ancienne architecture)*, model profiles and tiers in `lib/config.js` *(code retiré avec l'ancienne architecture)*, and the [enforcement table](architecture.md#enforced-or-asked). The [mode diagrams](historique/modes.md) describe these mechanisms without implying their effectiveness.

## Findings and counterevidence

### Review and debate

Huang et al. [1] study intrinsic reasoning correction without external feedback. Their negative result does not imply that a Solo coding agent cannot validate code with tests or compiler diagnostics. Panickssery et al. [2] find self-recognition in unmodified models and link recognition to self-preference through fine-tuning experiments. This motivates evaluator independence, but does not demonstrate that a different provider finds more software defects.

Du et al. [4] report improved reasoning and factuality from debate; Liang et al. [3] report gains on translation and arithmetic where self-reflection stagnates. Counterresults constrain the claim: Smit et al. [7] find no reliable advantage over self-consistency or ensembles without careful tuning, while some tuned debate protocols do improve. Wang et al. [8] find that strong single-agent prompts nearly match the best discussions. Choi et al. [15] attribute most gains on seven NLP benchmarks to voting, with targeted corrective interventions improving debate. Zhang et al. [6] report weak debate baselines and benefits from model heterogeneity in their evaluated settings.

Debate usually asks several agents to solve the same question. Team and Hive usually divide different parts of a deliverable. Evidence about voting is relevant to deliberation costs, but does not measure dependency coordination or code integration.

### Organisation and software tasks

| Study | Finding under its own conditions | Limit on transfer |
|---|---|---|
| Kim et al. [10] | The consulted preprint evaluates 260 configurations across six benchmarks; relative changes range from +80.8% on decomposable financial reasoning to −70.0% on sequential planning | Architectures, tasks and prompts differ from MYRMIND. Figures are from arXiv v3, not checked against the later journal text |
| Cemri et al. [9] | MAST groups 14 failure modes into system design, inter-agent misalignment and task verification, using 1,600+ traces across seven frameworks | A diagnostic taxonomy, not proof that MYRMIND's limits prevent these failures |
| Puma Pucho and Cafeo [21] | A controlled 2×2 experiment on 2,000 Python refactorings favours static coordination on output validity and token/call cost; hierarchical + static gives the best trade-off in that setup | No single-agent arm; one execution per input/configuration. Validity includes syntax and similarity filters, not demonstrated behavioural correctness. Factors interact; “dynamic” and “hierarchical” are not universal rankings |
| Özaytürk and Buzluca [19] | Two homogeneous agents with peer-action observation improve resolution over single-agent and silent shared-workspace baselines on the Python subset of SWE-Bench Pro. Cost per resolved task falls about 20% and destructive concurrent edits about 47% **relative to silent** | No conversational coordination or managerial agent chooses actions. The single agent is still cheapest per resolved task. A 76-instance scaling experiment finds much more interference beyond two agents; small pass-rate differences remain uncertain |
| SwarmWorld [20] | Shared societies build broader, more resilient portfolios than isolated search; isolated search remains competitive for the strongest artifact | Simulated material world and controllers, not repository maintenance; preprint |

Anthropic's company report [5] describes a research system improving an internal evaluation by 90.2% against single-agent Claude Opus 4. Its roughly 15× token figure compares multi-agent systems with **chat**, a different baseline. These industrial observations are not peer-reviewed evidence about coding, and the report itself notes limited parallelism in many coding tasks.

## What remains a hypothesis

MYRMIND has no measured quality, latency or token advantage for any mode. Shared memory may preserve mistakes; direct messages may spread them; independent reviewers may share blind spots. More agents can add interference. The [protocol](benchmark.md#confounders) therefore compares complete modes first and reserves causal claims about memory, traces or hierarchy for controlled ablations.

Personality and tone are presentation features. No source consulted here establishes that they improve results. Character counts, debate thresholds, tier mappings and advisory team sizes are engineering choices, not values derived from these papers. Token minimisation is an objective in instructions, not a validated optimiser.

## References

Checked on 12 December 2026. **F** = full text available and relevant passages consulted, not an exhaustive reading or replication; **A** = primary abstract/record only; **M** = metadata only; **B** = industrial article read. “Peer-reviewed” describes the publication, not the strength of every claim. Local manuscript versions can differ from the published version.

| # | Reference and primary source | Publication status | Consultation |
|---|---|---|---|
| 1 | Huang et al., *Large Language Models Cannot Self-Correct Reasoning Yet* ([arXiv 2310.01798](https://arxiv.org/abs/2310.01798)) | ICLR 2024, peer-reviewed | F, arXiv v2, intrinsic/external-feedback definitions |
| 2 | Panickssery, Bowman and Feng, *LLM Evaluators Recognize and Favor Their Own Generations* ([NeurIPS record](https://proceedings.neurips.cc/paper_files/paper/2024/hash/7f1f0218e45f5414c79c0679633e47bc-Abstract-Conference.html)) | NeurIPS 2024, peer-reviewed | F, arXiv v1, §2 and fine-tuning experiments; venue checked |
| 3 | Liang et al., *Encouraging Divergent Thinking in Large Language Models through Multi-Agent Debate* ([arXiv 2305.19118v4](https://arxiv.org/abs/2305.19118v4)) | EMNLP 2024, peer-reviewed | F, local v4 |
| 4 | Du et al., *Improving Factuality and Reasoning in Language Models through Multiagent Debate* ([PMLR 235:11733–11763](https://proceedings.mlr.press/v235/du24e.html)) | ICML 2024, peer-reviewed | F, local arXiv v1; published abstract checked |
| 5 | Anthropic, *How we built our multi-agent research system* ([13 June 2025](https://www.anthropic.com/research/multi-agent-research-system)) | Industrial report, not peer-reviewed | B |
| 6 | Zhang et al., *Stop Overvaluing Multi-Agent Debate — We Must Rethink Evaluation and Embrace Model Heterogeneity* ([arXiv 2502.08788v3](https://arxiv.org/abs/2502.08788v3)) | Position preprint, 2025 | F, arXiv v3, evaluation and heterogeneity passages |
| 7 | Smit et al., *Should we be going MAD? A Look at Multi-Agent Debate Strategies for LLMs* ([PMLR 235:45883–45905](https://proceedings.mlr.press/v235/smit24a.html)) | ICML 2024, peer-reviewed | F, local arXiv v3; published abstract checked |
| 8 | Wang et al., *Rethinking the Bounds of LLM Reasoning: Are Multi-Agent Discussions the Key?* ([ACL 2024](https://aclanthology.org/2024.acl-long.331/)) | Peer-reviewed | F, arXiv v1, prompt controls; published abstract checked |
| 9 | Cemri et al., *Why Do Multi-Agent LLM Systems Fail?* ([NeurIPS record](https://proceedings.nips.cc/paper_files/paper/2025/hash/b1041e52d3be19f0a9bc491657488e4a-Abstract-Datasets_and_Benchmarks_Track.html)) | NeurIPS 2025 Datasets and Benchmarks, peer-reviewed | F, local arXiv v3; venue checked |
| 10 | Kim et al., *Capable language models can outgrow the benefits of collaboration*, Nature Machine Intelligence 8(7):1157–1172, 2026 ([DOI](https://doi.org/10.1038/s42256-026-01268-y)); preprint *Towards a Science of Scaling Agent Systems* ([arXiv 2512.08296v3](https://arxiv.org/abs/2512.08296v3)) | Peer-reviewed journal publication; preprint consulted | F, preprint only; journal metadata via Crossref |
| 11 | Yue et al., *MasRouter: Learning to Route LLMs for Multi-Agent Systems* ([ACL 2025](https://aclanthology.org/2025.acl-long.757/)) | Peer-reviewed | F, arXiv v1, routing method; published abstract checked |
| 12 | Han and Zhang, *Exploring Advanced LLM Multi-Agent Systems Based on Blackboard Architecture* ([arXiv 2507.01701v1](https://arxiv.org/abs/2507.01701v1)) | Preprint, 2025 | F, arXiv v1, controller and blackboard method |
| 13 | Qian et al., *Experiential Co-Learning of Software-Developing Agents* ([ACL 2024](https://aclanthology.org/2024.acl-long.305/)) | Peer-reviewed | F, arXiv v3, experience-pool method; published abstract checked |
| 14 | Hayes-Roth, *A Blackboard Architecture for Control*, Artificial Intelligence 26(3):251–321, 1985 ([DOI](https://doi.org/10.1016/0004-3702(85)90063-3)) | Peer-reviewed | M; no full-text claim |
| 15 | Choi, Zhu and Li, *Debate or Vote: Which Yields Better Decisions in Multi-Agent Large Language Models?* ([arXiv 2508.17536v2](https://arxiv.org/abs/2508.17536v2)) | NeurIPS 2025, as reported by the primary arXiv record | F, arXiv v2, voting experiment and conditional theorem |
| 16 | Parunak, *A Survey of Environments and Mechanisms for Human-Human Stigmergy*, E4MAS II, 163–186, 2006 ([DOI](https://doi.org/10.1007/11678809_10)) | Peer-reviewed chapter | F, local author manuscript; Crossref metadata |
| 17 | Ricci et al., *Cognitive Stigmergy: Towards a Framework Based on Agents and Artifacts*, E4MAS III, LNCS 4389:124–140, **2007** ([Springer](https://link.springer.com/chapter/10.1007/978-3-540-71103-2_7)) | Peer-reviewed chapter, E4MAS 2006 workshop | F, local manuscript has variant title; published abstract/metadata checked |
| 18 | Schubotz, Spieldenner and Chelli, *stigLD: Stigmergic Coordination in Linked Systems*, Mathematics 10(7):1041, 2022 ([DOI](https://doi.org/10.3390/math10071041)) | Peer-reviewed | F, local published text |
| 19 | Özaytürk and Buzluca, *Coordinating Agents on a Shared Git Workspace: An Empirical Study of Action-Space Observation for Agentic Software Engineering*, ESEM 2026, LIPIcs 394:18:1–18:20 ([DROPS](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ESEM.2026.18)) | Peer-reviewed | F, published text and record |
| 20 | Pal, Wang and Buehler, *SwarmWorld: Stigmergic technological evolution in societies of language-model agents* ([arXiv 2608.26081v1](https://arxiv.org/abs/2608.26081v1)) | Preprint, 2026 | F, abstract and introduction only |
| 21 | Puma Pucho and Cafeo, *A Factorial Comparison of LLM-Based Multi-Agent Architectures for Automated Python Refactoring*, ESEM 2026, LIPIcs 394:37:1–37:21 ([DROPS](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ESEM.2026.37)) | Peer-reviewed | F, methods, results and validity limits |
| 22 | La Malfa et al., *Large Language Models Miss the Multi-Agent Mark* ([arXiv 2505.21298v4](https://arxiv.org/abs/2505.21298v4)) | NeurIPS 2025 position track, as reported by arXiv | A |
