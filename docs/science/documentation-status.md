# Documentation status (D0–D8) and canonical documents

Status at **31 December 2026**, version **0.6.13** installed. This page is the one place that says what is finished and what is not; it replaces no reference page. The numbering D0–D8 is the one of the documentation project; the mapping of each code to its content below is how it was applied, not a new scheme.

## Canonical document of each component
| Component | Canonical reference | Older or complementary pages (not competing) |
|---|---|---|
| CORE | [core.md](core.md) | [../architecture.md](../architecture.md), [../evenements.md](../evenements.md) |
| SOLO | [solo.md](solo.md) | |
| DELEGATION | [delegation.md](delegation.md) | |
| TEAM | [team.md](team.md) | [../observations-competence.md](../observations-competence.md) |
| HIVE | [hive.md](hive.md) | [../connaissance/](../connaissance/README.md) (liveness) |
| Knowledge Engine | [knowledge-engine.md](knowledge-engine.md) | [../connaissance/](../connaissance/README.md) |
| ADAPTIVE | [adaptive.md](adaptive.md) | [../audit-adaptive.md](../audit-adaptive.md), [../matrice-conformite-adaptive.md](../matrice-conformite-adaptive.md) |
| BENCH | [bench.md](bench.md) | experiments: [experiments.md](experiments.md) |
| Parameters and formalisms (inventory) | [parametres-et-formalismes.md](parametres-et-formalismes.md) | |
| Capabilities, configuration, installation | [../capacites.md](../capacites.md), [../configuration.md](../configuration.md), [../installation.md](../installation.md) | |
| Users | [../user/faq.md](../user/faq.md), [../user/glossary.md](../user/glossary.md), [../user/limits.md](../user/limits.md) | |
| Delivery records | [../technical/delivery-records.md](../technical/delivery-records.md) | |
| Security notice | [../../SECURITY.md](../../SECURITY.md) | |

## State by phase
| Phase | Content | State |
|---|---|---|
| D0 | audit and proposal of the documentation tree, investigations | **Done** (proposal accepted and applied in the tree: `science/`, `technical/`, `user/`, `diagrams/current`) |
| D1 | strategy for versioned documentation and publication | **Done** as a strategy; the embedded README (which is the Marketplace page) and the setting descriptions were aligned in 0.6.12 (#125); nothing was published |
| D2 | bibliography base and metadata check | **Done within its scope**: 71 entries with a metadata check; a metadata match is not a scientific verification |
| D2b | reading of the sources and verification of the scientific claims | **Partial.** Read in part (level P): Lewis 2020, Park 2023, Packer 2023, Liu 2023, FrugalGPT, Russo 2018, PROV-DM, Henderson 2018, Kapoor 2024; abstract and reference list of Theraulaz 1998. Read in full (31 December 2026, #126): Smith 1980, Cormack 2009. **Not read, not obtained**: the response-threshold papers (body), Dung 1995, the organisation and transactive-memory sources, Simon 1955. One formula correspondence verified under conditions (TEAM competence estimate read as a Beta posterior mean when 0 < d < 1; see the notes). The origin of the HIVE response function is **not established** |
| D3 | reference page per component, ten headings, distinction inspiration / concept / hypothesis / engineering / implemented / checked / validated | **Done** for CORE, SOLO, DELEGATION, TEAM, HIVE, Knowledge Engine, ADAPTIVE, BENCH. Scientific sections stay **provisional** where the source was read at metadata level |
| D4 | related projects | **Done as a first descriptive map**: summaries by an automatic fetcher; a **source register** (repository, commit and release at the API query date of 23 December 2026, licence, documentation) now exists. Two versions must not be confused: the version **queried** (register) and the version to which a particular statement can actually be attached, which is **unknown** because the pages were read before the query and carry no date; no statement has a section-level link yet (§7 of the page) |
| D5 | user documentation (README positioning, FAQ, glossary, limits, capability matrix, configuration) | **Done within a defined scope**: capability matrix by dimension; configuration and capabilities re-read against the code; `installation.md` read and consistent with the engines field. The embedded README and setting texts were aligned later, in 0.6.12 (#125) |
| D6 | diagrams | **Done within a defined scope**: 12 component figures plus earlier ones; contrast of the palette checked deterministically; **rendering on GitHub checked on 27 December 2026** (#127): the 22 figures of `diagrams/current`, as GitHub serves them, load and draw in headless Firefox, and `hive.md` was looked at on github.com at 1280 px and 390 px wide. **Known limit, not corrected**: at phone width the figures are shrunk and their text is not readable without opening the image and zooming; a few labels touch a line or another label (for example `hive-receptivity`, `solo-loop`). The other pages were not each looked at on github.com. The limit was accepted by the maintainer on 27 December 2026 |
| D7 | consistency, checks | **Done within a defined scope**: link test over `docs/`, figure freshness test, bibliography structure test, positioning identical in the entry pages. Semantic consistency across pages is by reading, not automated |
| D8 | maintenance rules | **Rule stated** below; a narrow automatic check runs on pull requests to `dev` (`scripts/doc-rule.mjs`, #127) |

## Not verified, deferred, awaiting the maintainer
- **Not verified**: full text of most sources; section-level links for related-project statements; whether real providers behave as the four API adapters assume.
- **Studies**: [#92](https://github.com/Andrameleck/MYRMIND/issues/92) (redundancy term of HIVE, studied on 31 December 2026, not implemented: [etude-redondance-hive.md](etude-redondance-hive.md)), [#93](https://github.com/Andrameleck/MYRMIND/issues/93), [#100](https://github.com/Andrameleck/MYRMIND/issues/100) (unused `cost` weight of TEAM, kept outside milestone 0.7.0); #93 and #100 were studied and decided on 27 December 2026 (studies done, the evolutions they point to are **not** implemented): [etude-estimateurs-et-cout.md](etude-estimateurs-et-cout.md).
- **Depends on the maintainer**: activation of GitHub private vulnerability reporting (then `SECURITY.md` is updated); where delivery records are stored; any future step of the simulated-provider protocol.

## Prioritised bibliographic gaps (read when an investigation needs them)
1. Origin of the mathematical form of the response thresholds (Theraulaz 1998 body, Bonabeau 1996, Bull. Math. Biol. 1998).
2. Organisations and coordination (Hübner 2002 and related).
3. Transactive memory (Wegner 1987, Lewis 2003).
4. Bounded rationality (Simon 1955).
5. Argumentation (Dung 1995; not obtained by automated access).
6. Knowledge retrieval, beyond the partial readings of level P.
7. Experimental methodology beyond Henderson 2018 and Kapoor 2024.
An inaccessible reference stays a documented gap. The founding PDFs are not modified. The scientific documentation is **not** presented as fully validated.

## Maintenance rule
The permanent rule is in `AGENTS.md`. A change to the engine that can affect a formalism, a capability or a guarantee **updates the corresponding document in the same pull request**: the component page of the table above, the capability matrix, and `parametres-et-formalismes.md` if a parameter changes. CI checks a part of it: for a short list of files that carry a formalism (`scripts/doc-rule.mjs`), one of their pages must change too, unless a commit of the branch says `Docs-unchanged: <why>`. It checks that a page was touched, not that it is right; the rest stays a matter of review. A claim in a reference page is classified as *implemented*, *checked*, *validated experimentally* or *hypothesis*; a source read only at metadata level is never cited as establishing a property of MYRMIND.
