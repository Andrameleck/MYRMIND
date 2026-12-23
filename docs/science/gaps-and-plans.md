# Scientific gaps, open questions and preparatory plans for D3 and D4

> Preparation only: no full drafting of D3 or D4 before validation of D2. Schemas, where useful, are provisional.

## 1. Gaps found
1. **`docs/science.md` describes a retired architecture.** Its concept table cites `forum/hive.mjs`, `forum/server.mjs` and `lib/config.js` ("code retiré"), and says "an orchestrator remains in Hive" and "Hive assigns the next eligible queued task". The current HIVE has no queen or orchestrator and each agent chooses its action (`strategies/hive/`). The table must be rewritten in D3 against the current code; the references (the second part of the page) remain a valid starting point.
2. **Founding documents vs code.** The correspondences between the six PDFs and the code (page-cited in comments such as `HIVE p.7-8`, `TEAM p.7`) have not been audited line by line.
3. **No source yet identified** for: population homeostasis in HIVE; the choice of half-lives; the utility weights; the 85 % closing share of the budget; the Beta(2,2) prior of `competence`.
4. **Experimental evidence is thin and mostly with stand-in models.** HIVE liveness (stand-in), ADAPTIVE probe 1A (negative, one path). No real-model result supports a claim of benefit for any organisation.
5. **Transposition limits** not yet written for each mechanism (biological and human-group sources to LLM agents; LLM-agent sources reported on tasks and models other than MYRMIND's).
6. **Methodology**: the benchmark has not been compared with the recommendations of [@henderson2018], [@bouthillier2021], [@kapoor2024] (variance, seeds, cost accounting).
7. **Related projects**: only READMEs read.

## 2. Open scientific questions (not hypotheses of benefit)
Do explicit signals reduce duplicate or conflicting work compared with a shared record without decay? Does separating deterministic checking from cognitive review change what is counted as a verified success? Under which conditions does delegation's estimated benefit predict the observed one? Does a smoothed success rate rank resources better than the prior alone, on admissible observations? Each needs a protocol, an ablation and a statement of the conditions in which it holds.

## 3. D3 outline (scientific documentation) — preparation
1. Purpose, status vocabulary, disclaimer. 2. CORE: cognitive efficiency (definition, what is measured, what is not). 3. One chapter per organisation: concept → source → MYRMIND adaptation → code → evidence → limits (from [the matrix](scientific-matrix.md)). 4. Knowledge Engine. 5. ADAPTIVE: states, mechanisms, results. 6. Formalisms: only equations present in the code (receptivity, utility, softmax, decay, competence, routing utility, budget rule), each with file and line, labelled *as implemented*; theoretical curves only when computed from those equations and labelled "theoretical". 7. Experimental methodology and results, including negative. 8. Related work. 9. Limits and open questions.
Dependencies: D2 matrix validated; code reading of the rows marked "to read"; extraction of the founding PDFs' references.

## 4. D4 outline (technical documentation) — preparation
Architecture and layers; the command/event model and journal; proofs and observations; budget and resources (with the caveats of the investigation); the four organisations' rules (`strategies/rules.mjs`) and strategies; adapters, modalities, sandbox and permission levels; the knowledge/wiki services; configuration reference (with the four protocols and their validation levels); security (F0/F1, #61, boundaries established now); extension and delivery. Correspondence table concept → source file, built from the matrix's "code" column. Candidate schemas (provisional): engine layers; activation lifecycle (reserve → run → settle); signal deposit/decay; permission → modality → confinement; credential routes of F0.
Information still to verify: error and state messages, configuration reference, knowledge-engine details, tests-to-claims mapping.
