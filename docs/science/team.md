# TEAM

TEAM has an **orchestrator** who holds organisational authority (posts, mandates, assignment, transfer, arbitration) and **members** who act inside their mandate and talk to each other and to the orchestrator. Unlike DELEGATION, members are not one-shot workers: they have posts, a competence profile, and a record.

## 1. The problem
When work requires different specialities and accountability matters, who is suited to a task, who may do it, and who decides when members disagree? TEAM tests an organisation made of explicit roles instead of improvising them.

## 2. Principles
1. **Posts** are created when a need appears (`strategies/team/posts.mjs`): a position `domain_temperament`, required and declared competences (the main domain at least 0.85, `general` 0.7, an adjacent domain 0.6 for partial overlap), priority weights over six criteria, and a **mandate** (scope of files, rights, prohibitions such as approving one's own critical change).
2. **Eligibility** is imposed (mandate covers the files; *strict* competences reached); an estimate alone forbids nothing except where the task declares competence strict.
3. **Assignment** by score among eligible, free members; if none is suited and room exists, a new post is created (up to `MAX_EXECUTORS` = 4); after two refusals the task is **transferred**; the orchestrator may be asked (`steer`) a bounded number of times when `cognition.team ≠ rules`.
4. **Direct communication**: addressed messages with intents (`INFORM, ASK, REQUEST, WARN, PROPOSE, CHALLENGE, REFUTE, CONCLUDE`), ≤ 600 characters, threads of ≤ 3 participants and ≤ 6 contributions, no history dump (`core/social.mjs`).
5. **Arbitration** of a declared trade-off: two members of different temperaments each propose and challenge; the decision is taken by the **project weights**, not the loudest voice, and the losing view is kept as **dissent**.
6a. **Competence estimate** `q = (4d+s)/(4+n)`: a success rate smoothed by a pseudo-count of four; it can be read as a Beta posterior mean when 0 < d < 1 (see [bibliography-notes.md](bibliography-notes.md) for the conditions and what this does not show); it is a point value, not a sampled one.
6. **Transactive directory**: `directory` lists, per member, declared, observed (counted) and estimated competence, load and excluded observations.

[![TEAM organisation, communication, arbitration](../diagrams/current/team-organisation.svg)](../diagrams/current/team-organisation.svg)

*Reading the figure:* an orchestrator assigns tasks to members chosen by the score of §3 among those allowed by their mandate; members talk through typed messages; when options conflict, arbitration compares them on six weighted criteria and records dissent; the directory of who knows what (transactive memory) feeds the next assignment.

## 3. Foundations and adaptation
The founding document grounds TEAM in organisation theory before any numeric rule. Candidate sources from [scientific-matrix.md](scientific-matrix.md) (metadata level; **not read**: none of the texts tried on 31 December 2026 was obtained): Hübner et al. 2002 (MOISE, structural/functional/deontic specification), Wegner 1987 and Lewis 2003 (transactive memory), De Dreu & Weingart 2003 and Woolley et al. 2010 (conflict, collective intelligence), Dung 1995 (argumentation), Hayes-Roth 1985 (blackboard). **Analogies with human teams are hypotheses**; scales built for human groups are not validated for model agents.
Verified in code: **no argumentation semantics (Dung) is implemented**; arbitration is a **weighted sum** of options over six criteria, which is an engineering choice (multi-criteria appraisal), **not** an implementation of Dung's formalism nor of any argumentation semantics.

## 4. Implemented formalisms
- Competence estimate `level` = `(4·declared + successes)/(4 + observations)` over counted observations (see [parametres-et-formalismes.md](parametres-et-formalismes.md) §2.6; declared level 0 means no declared competence and gives an improper prior). What it estimates, its limits and what is intended later: [etude-estimateurs-et-cout.md](etude-estimateurs-et-cout.md).
- Fit: `fit = mean over needs of min(1, level_d / required_d)`; experience `min(1, n/5)`; load `min(1, open tasks/3)`; risk `(1 − fit)·(1 if critical else 0.5)`.
- **Score** `= 0.6·fit + 0.2·experience − 0.15·load − 0.3·risk` (`WEIGHTS` in `core/competency.mjs`; the `cost` weight 0.2 is defined there but read by no code: it is exported by the module but imported by no code, reachable from no configuration, appears in no test, and was present since the first TEAM commit `1a41eb4`. It is the coefficient of the predicted cost in the founding score, never implemented (see [etude-estimateurs-et-cout.md](etude-estimateurs-et-cout.md)). Decided on 27 December 2026: **kept as a reserved parameter; the term is not computed**). Ties by identifier.
- Appraisal of an option `Σ_c w_c · option_c` over `exactness, performance, maintainability, robustness, delay, reproducibility`; temperaments (`scientist, developer, optimiser, quality`) and the project weights `[0.30, 0.15, 0.20, 0.20, 0.05, 0.10]` are **declared tables**, not estimates.
All coefficients are engineering choices, not calibrated.

## 5. Hypotheses and limits
Specialisation by temperament assumes prompts can give a model a stable priority profile; unmeasured. Members run on models that may share the same blind spots. Observed competence relies on admissible observations only (`counted = 1`), a small sample per domain. The orchestrator is a coordination cost.

## 6. Map to code and tests
`strategies/team/index.mjs`, `strategies/team/posts.mjs`, `core/competency.mjs`, `core/social.mjs`, `core/observations.mjs`; tests `test-team-core.mjs`, `test-observations.mjs`, `test-organisation.mjs`.

## 7. Experimental results
E5 (earlier architecture 0.3.71, one run): TEAM 19 calls, 558,356 weighted tokens, non-production share 59 %, `PARTIAL`, objective 91→91→95 (as first evaluated, after the sandbox fix, with evaluator v2). No other result. See [experiments.md](experiments.md).

## 8. Perspectives
Decided as directions, not implemented: estimate competence with the model and tools taken into account, as the founding document does; do not let one failure exclude a member for good; define the predicted cost. Details: [etude-estimateurs-et-cout.md](etude-estimateurs-et-cout.md).
Do declared competences predict outcomes better than observed ones? Does recorded dissent change later decisions? How do posts compare with a pool of identical agents on the same tasks?
