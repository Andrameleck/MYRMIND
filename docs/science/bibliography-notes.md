# Bibliography — method, levels and limits (D2)

## What was done
1. **Starting set.** The 22 references of [docs/science.md](../science.md) (checked there on 2026-12-12, with their own consultation levels F, A, M, B) were taken over **with those levels, not re-read**. The six founding PDFs were not modified and were not mined line by line for references in D2 (see "Not done").
2. **Additions (24 in D2, then 19 extracted from the six founding PDFs in D2b, 5 of them without a machine-checkable identifier).** Foundations and syntheses for the components of MYRMIND (stigmergy, response thresholds, bounded rationality, coordination, contract net, transactive memory, collective intelligence, value of information, intelligent agents, ant colony optimisation) and contemporary LLM-agent works (AutoGen, MetaGPT, CAMEL, generative agents, ReAct, Reflexion, FrugalGPT, RouteLLM, AI-agents-that-matter, lost-in-the-middle) and experimental methodology (variance in benchmarks, deep-RL reproducibility). Consultation level **M** for all of them: only the metadata was checked.
3. **Metadata check (D2, 2026-12-23).** Every entry with a DOI was resolved on Crossref, every arXiv entry on the arXiv API; the title returned was compared with the title recorded ([record](bibliography-verification-20261223.json)). This check covers the 22 carried-over references **and** the additions: what is carried over from earlier work is its **consultation level** (recorded in `science.md` on 2026-12-12 and not re-read), not its metadata. Each entry's `provenance` field says which is which. Outcomes:
   - the two ESEM 2026 papers (`science.md` #19, #21) are **not in Crossref yet**; they were identified on the **publisher's own record** (DROPS, Schloss Dagstuhl), which gave title, authors, pages and DOI, now in the entries;
   - Grassé 1959: the full title **includes a subtitle** ("La théorie de la stigmergie: …"), given by Crossref and OpenAlex; Crossref's text has typographical errors (missing spaces, a misspelt given name). The publisher page could not be read (bot challenge) and the original was not consulted: accents and hyphenation of the printed title remain unverified;
   - Bonabeau et al. 1996: the Crossref record lists no authors; the three authors come from OpenAlex's record of the same DOI, not from the paper itself;
   - Zhang et al. (`science.md` #6): the title differs between arXiv versions; the entry carries the v3 title used in `science.md`;
   - one identifier error of my own (the arXiv id of Bouthillier et al.) was caught by the check and corrected; a leak of fields between entries in my first generation script was found while correcting and the file was regenerated.
4. **Offline structural test** (`scripts/ci/test-bibliography.mjs`): found by the CI's pattern `scripts/ci/test-*.mjs` (job `core`); its execution is to be confirmed in the log of the PR's CI run.

## What this does and does not say
- **Metadata verified ≠ scientifically verified.** A matching title and identifier says the reference exists as described. It does not say that the source supports any statement of MYRMIND, that its method is sound, or that its result transposes to LLM agents.
- **Levels** (kept in each entry's `note`): **F** full text consulted for the passages relevant to `science.md` (a previous consultation, *not repeated here*); **A** abstract or primary record only; **M** metadata only; **B** industrial article read. For the additions the level is **M** (**N** for the references without identifier): their descriptions in the matrix come from the known content of the works and **must be confirmed by reading in D3**.
- `venue_claimed` fields repeat the publication venue stated in `science.md`; D2 did not re-check venues.
- **Negative and contradictory results are included** (self-correction limits, debate critiques, "why multi-agent systems fail", capable models outgrowing collaboration, factorial comparison). No counter-evidence was added artificially: where a mechanism has none in the base, the matrix says so.
- Unsourced statements of the project are to be classified in D3 as: definition · design decision · internal experimental observation · software behaviour supported by code and tests · hypothesis.

## Not done (to do before the bibliography can be called complete)
- Authors' lists of the two ESEM 2026 entries (family names only), pages of some arXiv-only entries, venue verification for entries claimed as peer-reviewed.
- The references of the six founding PDFs are now extracted ([founding-documents-references.md](founding-documents-references.md)); still open: authors of TEAM [5], identifiers of the entries marked N, and the sources behind the ADAPTIVE document's Ruflo attributions.
- Reading, not only matching, of the 24 additions, and of related-project papers.
- Topics with no entry yet: division of labour beyond thresholds, knowledge provenance and revision, resource allocation theory, model-selection beyond routers, coordination costs in LLM teams (partly covered by `science.md` #9, #10), organisational theory of delegation.
- Verification of the claims `science.md` makes in its concept table against the *current* code (the table cites a retired architecture; see [gaps-and-plans.md](gaps-and-plans.md)).

## Theraulaz, Bonabeau and Deneubourg 1998: passage check (23 December 2026)
Attempted for the response function used in HIVE. The publisher page returned HTTP 403; the PubMed Central record (PMC1688885, Proc. R. Soc. Lond. B 265(1393):327–332, doi 10.1098/rspb.1998.0299) gives the title and the **abstract only** (the PDF was not retrievable). Read: thresholds refer to the likelihood of reacting to task-associated stimuli; performing a task lowers the corresponding threshold, not performing it raises it. **Not read: the equation of the response function, its exponent, the update coefficients.** Level stays **A**; the form `s²/(s²+θ²)` is therefore not attributed to this publication. To close the point, the PDF must be obtained by another route (browser download) and read.

## Search for the origin of the response-threshold formulation (23 December 2026, second pass)
Aim: find where the form `T(s) = sⁿ / (sⁿ + θⁿ)` and the threshold update rules were first written, **not** to confirm the attribution in the founding document. Legal public routes only.

| Work | Route tried | Reached | Not reached |
|---|---|---|---|
| Theraulaz, Bonabeau, Deneubourg 1998, *Proc. R. Soc. B* 265:327-332, DOI 10.1098/rspb.1998.0299 | PMC landing page; PMC PDF (two URL variants); Europe PMC full-text XML | abstract and **reference list** (level A) | **full text**: the PDF routes returned a download stub, the XML service an error. Equation, exponent and update coefficients **not read** |
| Bonabeau, Theraulaz, Deneubourg 1996, *Proc. R. Soc. B* 263:1565-1569, DOI 10.1098/rspb.1996.0229 | publisher page; Crossref; Semantic Scholar | metadata only (7 references, no abstract) | abstract and full text (publisher page refused automated access; not open access per the index) |
| Bonabeau, Theraulaz, Deneubourg 1998, *Bull. Math. Biol.* 60:753-807, DOI 10.1006/bulm.1998.0041 | DOI redirect | nothing | the publisher required a login; **not read** |
| Bonabeau, Dorigo, Theraulaz 1999, *Swarm Intelligence*; Robinson 1992 | not attempted in this pass | — | — |

What the reference list of the 1998 paper tells (a pointer, **not a verification**): it cites the 1996 paper and the then-forthcoming *Bull. Math. Biol.* paper, Deneubourg et al. 1987 and Theraulaz et al. 1991 as earlier work. Where the formula first appears among them is **unknown**. Consequences kept in the documentation: for HIVE the origin of the *concept* of response thresholds is attributed to this literature as the founding document does; the origin of the *mathematical form* is **not established**; the form and the exponent used in MYRMIND are described as implemented (`receptivity`), with the thresholds as engineering parameters. Next legal routes: author or institutional copies, library access by the maintainer, the book chapter of 1999.
