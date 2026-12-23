# Refonte documentaire, D0 et préparation de D1 : propositions (23 décembre 2026)

**Statut :** propositions soumises à la validation du mainteneur (chantier #76). L'audit est dans [refonte-documentaire-d0-audit.md](refonte-documentaire-d0-audit.md). Rien n'est réécrit ; aucune phase suivante n'est engagée.

## 1. Architecture documentaire cible
Principe : **ne rien déplacer de ce qui est référencé** (issues, PR, journal, résultats expérimentaux, tests de liens). On ajoute des points d'entrée par public et on classe les pages existantes par un **index** et par des **bandeaux de statut**, pas par des déplacements.

```text
README.md                    entrée publique, EN, ≈ 1 200 mots, 2 schémas
CONTRIBUTING.md  FAQ.md      (nouveaux) ; SECURITY.md (nouveau, court, renvoie à docs/technical/security.md)
CHANGELOG.md  AGENTS.md      inchangés (AGENTS.md reçoit la convention documentaire, D8)
vscode/README.md             page Marketplace, alignée sur le README, distribuée dans le VSIX
docs/
  README.md                  index par public : utilisateur, scientifique, technique, expérimental, historique
  glossary.md                lexique unique (organisation, modalité, mode d'ADAPTIVE, agent, profil, session…)
  limitations.md             source unique des limites et des états de capacité (matrice du § 26 de la demande)
  user/        (D5)          installation, démarrage, fournisseurs et modèles, organisations, modalités, permissions, sessions, connaissances, statistiques, données et sauvegardes, dépannage
  science/     (D2, D3)      vision, fondements, une page par composante (core, solo, delegation, team, hive, knowledge-engine, adaptive), efficacité, related-work, references.bib
  technical/   (D4)          architecture, moteur, stratégies, adaptateurs, persistance, événements, sécurité, développement
  experiments/ (D3, D8)      index qui RENVOIE vers les protocoles et résultats existants (docs/idees, docs/connaissance, bilans), sans les déplacer
  diagrams/    (D6)          sources versionnées + SVG générés ; les anciens diagrammes passent dans diagrams/historical/
  historique/ models/ journal/ idees/ connaissance/    inchangés
  <pages actuelles de docs/>   restent en place ; chacune reçoit un bandeau « statut / date / remplacée par »
```
Choix : une page `science/` par composante (7 pages), pas une page par mécanisme ; `technical/` à 8 pages au plus. Les PDF fondateurs ne sont **pas** modifiés ; une page `science/foundations.md` (D3) documente les écarts entre eux et le code (ex. : `conception-modes.md` du 14 décembre décrit HIVE avec une reine, contraire au PDF HIVE et au code). Toute actualisation d'un document fondateur : **nouvelle version distincte**, datée, avec la liste des différences.

**Sources de référence uniques** (une information importante, un endroit ; les autres endroits la reprennent ou la citent) :

| Information | Source de référence | Reprise dans |
|---|---|---|
| Version | `package.json` (contrôlée par `test-version.mjs`) | README, CHANGELOG, VSIX |
| Réglages et valeurs par défaut | `vscode/package.json` `contributes.configuration` + `app/userconfig.mjs` | `user/`, infobulles |
| Organisations (liste) | `strategies/index.mjs` | README, FAQ, `science/` |
| Modalités, niveaux de permission | `app/userconfig.mjs` (`MODALITIES`, `PERMISSIONS`) | `user/permissions.md`, textes de l'interface |
| États et causes d'une mission | `core/missions.mjs` (`STATUSES`, `CAUSES`, `CAUSES_SUSPENDED`) | schéma 5, `technical/` |
| Mécanismes ADAPTIVE et leur état | `core/adaptive.mjs` (`MECHANISMS`) | `science/adaptive.md`, matrice des capacités |
| Limites et états de capacité | `docs/limitations.md` | README, `vscode/README.md`, FAQ |
| Bibliographie | `docs/science/references.bib` | toutes les pages scientifiques |
Pas de générateur de documentation : des **contrôles déterministes** suffisent (§ 7).

**Politique linguistique.** Anglais = langue de référence du README, de `vscode/README.md`, de la FAQ, de `user/`, de `science/` (vue d'ensemble) et du lexique. Le français est conservé tel quel pour `models/`, `journal/`, `idees/`, `historique/`, `connaissance/`, `spec-socle.md` et les protocoles expérimentaux ; chaque page porte en tête sa langue et sa version de référence. Pas de double jeu complet : un **résumé anglais** (≤ 300 mots) pour les pages françaises que la documentation publique cite (spécification, vivacité de HIVE, résultats de #31). Les traductions complètes sont reportées.

## 2. Positionnement : section « Related projects and positioning »
Règles : un projet ne figure que si son dépôt officiel, sa documentation et, le cas échéant, sa publication ont été lus à une date indiquée ; on décrit **ce qu'il documente**, jamais ce qu'il ne ferait pas ; aucune comparaison de performance ; les recoupements (délégation, mémoire partagée, rôles, graphes, essaims) sont reconnus ; une inspiration directe n'est affirmée que si elle est établie (historique du projet, journal).

État au 23 décembre 2026 : **seules les métadonnées des dépôts officiels ont été lues** (aucune fonctionnalité ni mécanisme n'est encore décrit ni comparé) :

| Projet | Dépôt officiel | Métadonnée lue | À faire en D2 |
|---|---|---|---|
| AutoGen | `microsoft/autogen` | **dépôt archivé**, dernière version `python-v0.7.5` (30 sept. 2025), licence CC-BY-4.0 (code : à vérifier) | établir son successeur et son statut ; publication (arXiv 2308.08155, venue à vérifier) |
| CrewAI | `crewAIInc/crewAI` | version `1.15.54` (19 déc. 2026), MIT | documentation officielle |
| LangGraph | `langchain-ai/langgraph` | version `1.3.6` (22 déc. 2026), MIT | documentation officielle |
| CAMEL | `camel-ai/camel` | version `v0.2.90` (22 mars 2026), Apache-2.0 | publication (arXiv 2303.17760, venue à vérifier) |
| MetaGPT | `FoundationAgents/MetaGPT` (déplacé de `geekan/`) | MIT, dernier push 21 janv. 2026 | publication (arXiv 2308.00352, venue à vérifier) |
| Ruflo | `ruvnet/ruflo` | version `v3.88.1` (22 déc. 2026) ; se présente comme « the original agent harness… multi-player swarms… adaptive memory, self-learning » | **lire sa documentation et son code** avant toute phrase ; établir son lien avec le projet dont il est issu, ne rien affirmer d'ici là |
À ajouter après recherche : travaux de synthèse sur les systèmes multi-agents à base de LLM, projets de blackboard / mémoire partagée (déjà dans `science.md` : Han & Zhang), protocoles de délégation (Contract Net, ci-dessous), agents de développement logiciel à rôle (ChatDev, OpenHands…, à vérifier). Un dépôt archivé (AutoGen) et un dépôt déplacé (MetaGPT) montrent que **chaque ligne doit porter sa date de consultation**.

## 3. Stratégie bibliographique
1. **Deux couches** : (a) fondations disciplinaires (stigmergie, seuils de réponse, rationalité limitée, coordination, délégation, mémoire transactive, intelligence collective, provenance, planification expérimentale, évaluation) ; (b) travaux LLM (déjà couverts par `science.md`, 22 références) à étendre pour la délégation, la mémoire, le routage, la mesure.
2. **Une base unique** `docs/science/references.bib`, clé stable, champs `doi`/`eprint`, `note` = statut (article évalué, préprint, rapport industriel) et **date et niveau de consultation** (reprendre les niveaux F/A/M/B de `science.md`).
3. **Matrice affirmation → source** par page scientifique : chaque phrase non triviale renvoie à une clé ; une affirmation sans clé est classée : **définition**, **décision de conception**, **observation expérimentale interne**, **comportement du logiciel** (soutenu par le code et les tests) ou **hypothèse**.
4. **Vérification** : existence, auteurs, titre, année, venue, DOI/identifiant, statut ; puis **lecture du passage** qui soutient l'affirmation ; mention explicite si le texte n'a pu être consulté. Les références des six PDF fondateurs ([1]–[19]) sont recoupées, pas reprises.
5. **Contre-évidence** recherchée pour chaque page (coûts de coordination, échecs collectifs, cas où l'organisation simple suffit) ; lorsqu'aucune source pertinente n'est trouvée, la page le dit et décrit les **limites de la recherche** au lieu d'en imposer une ; analogies biologiques et organisationnelles marquées comme analogies.

### Première liste de références vérifiées (existence et métadonnées seulement)
Vérifiées le 23 décembre 2026 par interrogation de Crossref (DOI) et de l'API arXiv : **existence, titre, année, venue, pages et, lorsque la notice les fournit, auteurs**. Deux informations manquent : les **auteurs** de la notice Crossref de Bonabeau et al. 1996, et la **venue** des trois préprints de frameworks (non vérifiée). Cela **ne vaut ni validation de leur pertinence scientifique, ni vérification qu'elles soutiennent une affirmation de MYRMIND** : c'est le travail de D2. Cette liste est un **point de départ**, pas la bibliographie définitive ; les références de `science.md` et des six PDF fondateurs restent à examiner en D2. Niveau de consultation de toutes ces entrées : **M** (métadonnées) au sens de `science.md`.

| Domaine | Référence | Identifiant | Remarque |
|---|---|---|---|
| Stigmergie | Grassé, P.-P. (1959). *La reconstruction du nid et les coordinations interindividuelles chez* Bellicositermes natalensis *et* Cubitermes *sp. La théorie de la stigmergie.* Insectes Sociaux 6:41–80 | doi:10.1007/BF02223791 | origine du terme ; insectes, pas LLM |
| Stigmergie | Theraulaz, G., Bonabeau, E. (1999). *A Brief History of Stigmergy.* Artificial Life 5(2):97–116 | doi:10.1162/106454699568700 | histoire et usages du concept |
| Seuils de réponse | Bonabeau, E., Theraulaz, G., Deneubourg, J.-L. (1996). *Quantitative study of the fixed threshold model for the regulation of division of labour in insect societies.* Proc. R. Soc. B 263:1565–1569 | doi:10.1098/rspb.1996.0229 | **auteurs absents de la notice Crossref : à confirmer** ; formulation à comparer à `receptivity = s²/(s²+θ²)` du code (`strategies/hive/agent.mjs`) |
| Division du travail | Gordon, D. M. (1996). *The organization of work in social insect colonies.* Nature 380:121–124 | doi:10.1038/380121a0 | |
| Rationalité limitée | Simon, H. A. (1955). *A Behavioral Model of Rational Choice.* QJE 69(1):99–118 | doi:10.2307/1884852 | fondement d'ADAPTIVE, pas une validation |
| Coordination | Malone, T. W., Crowston, K. (1994). *The interdisciplinary study of coordination.* ACM Computing Surveys 26(1):87–119 | doi:10.1145/174666.174668 | coordination comme gestion de dépendances |
| Agents | Wooldridge, M., Jennings, N. R. (1995). *Intelligent agents: theory and practice.* Knowl. Eng. Rev. 10(2):115–152 | doi:10.1017/S0269888900008122 | |
| Délégation / allocation | Smith, R. G. (1980). *The Contract Net Protocol.* IEEE Trans. Computers C-29(12):1104–1113 | doi:10.1109/TC.1980.1675516 | |
| Blackboard | Hayes-Roth, B. (1985). *A blackboard architecture for control.* Artificial Intelligence 26(3):251–321 | doi:10.1016/0004-3702(85)90063-3 | déjà cité dans `science.md` (consultation : métadonnées) |
| Intelligence collective | Woolley, A. W., Chabris, C. F., Pentland, A. et al. (2010). *Evidence for a Collective Intelligence Factor in the Performance of Human Groups.* Science 330:686–688 | doi:10.1126/science.1193147 | groupes humains : non transposable aux LLM sans démonstration |
| Échelle des agents LLM | Kim, Y., Gu, K., Park, C. et al. (2026). *Capable language models can outgrow the benefits of collaboration.* Nat. Mach. Intell. 8:1157–1172 | doi:10.1038/s42256-026-01268-y | déjà dans `science.md` ; préprint arXiv 2512.08296 |
| Échecs MAS | Cemri, M. et al. (2025). *Why Do Multi-Agent LLM Systems Fail?* | arXiv:2503.13657 | venue de `science.md` : NeurIPS 2025 D&B (non revérifié ici) |
| Frameworks | Wu, Q. et al. (2023). *AutoGen* | arXiv:2308.08155 | **venue non vérifiée** |
| | Li, G. et al. (2023). *CAMEL* | arXiv:2303.17760 | **venue non vérifiée** |
| | Hong, S. et al. (2023). *MetaGPT* | arXiv:2308.00352 | **venue non vérifiée** |
Les 22 références de `docs/science.md` (contrôlées le 12 décembre 2026) ne sont pas recontrôlées en D0, sauf Hayes-Roth et Kim et al. ci-dessus.
**Lacunes à combler en D2** : mémoire transactive, provenance et révision des connaissances, valeur de l'information et décision sous incertitude, sélection de modèles et cascades, planification expérimentale et statistique pour l'évaluation de systèmes LLM, ordonnancement, coût de communication dans les équipes humaines (littérature sur les réunions, la loi de Brooks).

## 4. Structure proposée du README (EN, ≈ 1 200 mots)
1. Nom, logo, devise. 2. Définition en une phrase : « MYRMIND is an open-source, provider-independent tool for orchestrating agents powered by large language models (LLMs). » 3. Vision et question centrale. 4. Principes (organisation = moyen ; indépendance ; mesure ; honnêteté des résultats). 5. **Schéma 1**. 6. Les quatre organisations (**schéma 3** réduit). 7. Moteur, connaissances, ADAPTIVE (trois lignes chacun, avec état). 8. Efficience cognitive (une phrase, pas de formule). 9. Ce qui est disponible aujourd'hui (matrice courte renvoyant à `limitations.md`). 10. Fournisseurs actuellement pris en charge, distingués de l'architecture. 11. Installation et démarrage (état de publication établi avant). 12. État et limites. 13. **Disclaimer scientifique** (visible, avant l'installation). 14. Projets apparentés (3 lignes + lien). 15. Documentation. 16. Contribuer. 17. Licence.
Ton : factuel, humble, sans superlatif ; aucune promesse d'économie ; aucune capacité inexistante (pas de « build your own organisation »).

## 5. Schémas : liste et convention
| # | Question à laquelle il répond | Support | Phase | Notes de vérification (code) |
|---|---|---|---|---|
| 1 | Qu'est-ce que MYRMIND, en une image ? | Mermaid | D1/D7 | README |
| 2 | Quelles responsabilités, quelles couches ? | SVG (source script) | D4 | UI → `app/cli.mjs` → `strategies/` → `core/` → `adapters/` → backends ; distinguer des organisations d'agents |
| 3 | En quoi les quatre organisations diffèrent-elles ? | SVG | D3 | HIVE sans hiérarchie ; **remplace** `docs/diagrams/overview.svg` |
| 4 | Agent ≠ modèle ≠ fournisseur ? | SVG | D3/D4 | profil, session, ressource (`core/resources.mjs`) |
| 5 | Cycle de vie d'une mission | Mermaid état | D4 | statuts du moteur : `SUCCESS, PARTIAL, BLOCKED, BUDGET_EXHAUSTED, CANCELLED, FAILED` ; la **suspension n'est pas un statut** : événement `plan.noted` (`kind: 'suspended'`) lu par `describe().suspended` ; distinguer de l'interface (#67) |
| 6 | Boucle stigmergique de HIVE | SVG | D3 | environnement → signaux → réceptivité → utilité (softmax) → action → trace |
| 7 | Seuils de réponse | graphique par script reproductible | D3 | `r = s²/(s²+θ²)`, exposant 2 (`EXPONENT`), tirage par époque ; **courbe théorique**, étiquetée comme telle |
| 8 | Circulation des connaissances | SVG | D3 | revendications, preuves, niveaux (`core/knowledge.mjs`, `niveaux-de-preuve.md`) ; wiki = représentation |
| 9 | ADAPTIVE | SVG | D3 | `off/observe/on`, `recommendation.recorded` / `outcome` ; routage appris et mécanismes non implémentés en pointillé |
| 10 | Modalités `managed/hybrid/native` | tableau + SVG | D5 | qui décide, exécute, lit, écrit ; permission ≠ garantie |
| 11 | Frontières de sécurité | SVG | D4 | établies vs limites (#61 ouvert : ne pas dessiner les identifiants isolés) |
| 12 | Méthodologie expérimentale | Mermaid | D3/D8 | prévu vs réalisé |
Aucun graphique de performance sans données. Les exemples synthétiques sont étiquetés « illustratif ».

**Convention graphique** : forme = rôle, **jamais la couleur seule**. Agent : rectangle arrondi ; modèle (consomme des ressources cognitives) : hexagone ; composant déterministe : rectangle ; tâche : parallélogramme ; connaissance : cylindre ; utilisateur : cercle ; frontière de confiance : cadre en tirets longs. Flèches : ordre (plein, pointe pleine), échange (double pointe), observation (pointillé fin), modification d'état (trait épais). **Statut** : implémenté = trait plein ; conceptuel = tirets ; futur = pointillé + étiquette « future ». Palette à contraste vérifié, définie par variables CSS dans les SVG (`prefers-color-scheme`) ; une **légende** par schéma. Sources : Mermaid dans le Markdown ou SVG écrit à la main avec classes CSS, ou généré par un script `scripts/docs/` sans dépendance ; **pas de PNG opaque**.

## 6. Incohérences à corriger avant ou pendant D1 (corrections de faible risque)
Proposition : un **correctif documentaire immédiat** (hors VSIX, sans version) limité à : bandeau « historique » sur `conception-modes.md` et sur `historique/modes.md` et ses diagrammes ; correction de la ligne HIVE du tableau du README (A-3) ; bandeau « audit au 0.4.0 » sur deux pages ; statut de `vivacite-hive.md` ; contradiction d'index (D-4). Les textes de l'interface (C-1, C-2) et `vscode/README.md` **ne sont pas touchés** : ils relèvent d'une décision de livraison.

## 7. Contrôles automatiques proposés (déterministes, CI, sans LLM)
Étendre `test-docs.mjs` en tenant compte du **statut de chaque page** (courante, historique, proposition, migration, résultat expérimental, fondatrice) : liens relatifs de tous les Markdown (README, vscode) ; ancres ; fichiers cités ; en-tête de statut présent (hors `models/`, `journal/`) ; **version citée = `package.json` seulement pour une page qui se déclare courante ou décrit la version distribuée** (les pages historiques, protocoles et résultats gardent leurs versions) ; réglages, organisations, modalités et statuts cités ⊂ listes du code **sauf** pour les pages historiques, propositions, exemples de migration et fonctionnalités supprimées ; bibliographie : clés citées ⊂ `references.bib`, champs obligatoires, identifiants, doublons, références manquantes (sans prétendre qu'une référence valide soutient son affirmation) ; diagrammes : sources présentes, fichiers valides, SVG régénérés identiques, légende et description alternative présentes. Éviter toute infrastructure disproportionnée. Ces contrôles ne garantissent pas l'exactitude scientifique.

## 8. Découpage et critères de validation
| Phase | Contenu | Critères d'acceptation | Dépend de |
|---|---|---|---|
| **D0** (faite) | audit, propositions | matrice complète, états comparés, propositions soumises | — |
| **D1** | lexique, `limitations.md`, bandeaux de statut, correctif de § 6, README (structure + disclaimer), FAQ (brouillon), politique linguistique | lexique validé ; aucune affirmation absolue non démontrée ; liens valides | D0, décisions § 9 |
| **D2** | `references.bib`, matrice affirmation → source, `related-work.md` | chaque référence vérifiée sur le texte ou signalée comme non consultée ; chaque projet comparé lu à date | D1 |
| **D3** | `science/` : une page par composante et efficience, schémas 3, 4, 6–9, 12 | structure en 13 points du § 13 de la demande ; équations = code ; limites et contre-évidence présentes | D2 |
| **D4** | `technical/`, schémas 2, 5, 11 | correspondance code ; sécurité conforme à #61/#18 | D1 (parallèle D3) |
| **D5** | `user/`, schéma 10 | chaque procédure exécutée sur l'interface actuelle ; aucun réglage inexistant | D4, décision C-1/C-2 |
| **D6** | transversale : schémas produits **avec** les pages | sources versionnées, SVG reproductibles, légende, accessibilité | D1 |
| **D7** | README final, FAQ, `vscode/README.md`, textes embarqués | correspondance avec le VSIX livré ; décision de livraison explicite | D3–D5 |
| **D8** | contrôles CI, AGENTS.md, bilan | CI verte ; audit de cohérence ; critères du § 36 de la demande | D7 |
Une PR par phase (D3 et D4 éventuellement scindées), sous l'issue parente #76 ; des sous-issues seulement pour D2, D5 et D7 si leur taille le justifie. Les phases touchant le VSIX (D7) passent par une **décision de livraison** et une version.

## 9. Décisions du mainteneur (23 décembre 2026) et compléments
Validées : définition (« MYRMIND is an open-source, provider-independent tool for orchestrating agents powered by large language models (LLMs). »), devise (« Exploring when, how, and whether AI agents should work together. »), architecture documentaire dans son principe, politique linguistique, BibTeX, stratégie bibliographique en deux couches, Mermaid + SVG scripté, convention graphique, terminologie ci-dessous. Précisions : (a) la page des limitations **synthétise** ; le code reste la référence du comportement, le lexique celle de la terminologie, les documents scientifiques celle des hypothèses, les résultats expérimentaux celle des observations ; plusieurs sources techniques peuvent coexister, leurs **relations** sont à documenter ; (b) les contrôles de versions et de paramètres tiennent compte du **statut du document** (état courant vs historique, proposition, migration) ; (c) une affirmation sans référence n'est pas forcément une hypothèse : définition, décision de conception ou observation interne ; (d) les licences se vérifient dans les fichiers `LICENSE` appropriés (la licence affichée par GitHub pour AutoGen, CC-BY-4.0, est celle du dépôt de documentation et de code mêlés : à examiner) ; (e) D2 n'est pas autorisée en entier ; (f) les schémas S2b et S2c sont des prototypes expérimentaux, jamais dessinés dans l'architecture actuelle.

**Terminologie de référence** (convention documentaire ; les identifiants du moteur ne sont pas renommés) :

| Concept | Français | English |
|---|---|---|
| SOLO, DELEGATION, TEAM, HIVE | Organisation | Organisation |
| `managed`, `native`, `hybrid` | Modalité d'exécution | Execution modality |
| `myrmind.sessions` | Politique de session | Session policy |
| `myrmind.routing` | Politique de sélection des ressources | Resource selection policy |
| `myrmind.cognition` | Politique de décision cognitive | Cognitive decision policy |
| ADAPTIVE | Démarche et mécanismes d'adaptation cognitive | Cognitive adaptation |
| `off`, `observe`, `on` | État d'activation d'un mécanisme ADAPTIVE | ADAPTIVE mechanism activation state |
| `project`, `auto`, `full` | Niveau d'autorisation | Permission level |
Ne pas écrire « mode » sans préciser ; ADAPTIVE n'est pas une cinquième organisation ; la modalité `hybrid` et la politique de session `hybrid` sont deux choses distinctes.

## 10. Suite décidée
Ordre fixé par le mainteneur : fusion de #75 (faite) puis de la présente PR ; protocole F1b (préparation seule) ; investigations non fonctionnelles (`full`, `routing: adaptive`, budgets, publication) ; correctif documentaire immédiat en PR distincte ; D1 (lexique, structure, page des limitations, convention graphique, premiers schémas, README structuré, FAQ structurée, contrôles préparés). D2, D3, D4, D5, D7 et D8 ne sont pas autorisées en entier ; D6 est transversale. Le correctif du § 6 ne touche ni l'interface, ni les textes embarqués, ni le README du VSIX, ni les PDF fondateurs, ni les résultats historiques.
