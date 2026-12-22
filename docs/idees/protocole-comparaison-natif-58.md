# Protocole de comparaison : MYRMIND SOLO contre les clients natifs (#58)

**Statut : conception, version 1. Aucun appel réel, aucune autorisation expérimentale.** · 22 décembre 2026 · issue #58 (liée à #31, dont elle reprend les règles de décision) · banc : MYRMIND-BENCH (dépôt séparé).

Ce document est présenté pour validation **avant toute expérimentation**. Les seuils des §8 et les tailles d'échantillon des §9 sont des **propositions** à valider par la personne ; ils sont figés avant la première mesure ou pas du tout.

## 1. Objectif et question

Objectif de fond : déterminer **dans quelles conditions MYRMIND pourrait devenir l'environnement principal de développement**. Pour cela, deux grandeurs, sur des tâches courtes et réelles d'abord :

- **Surcoût propre de MYRMIND** = bras B − bras A : ce que l'orchestration ajoute (jetons, appels, durée, reprises) à qualité comparable.
- **Bénéfice net des optimisations** = bras C − bras A, et C − B pour la part des optimisations.

Question secondaire, traitée plus tard sur des missions plus longues : ce que MYRMIND apporte que le client natif n'apporte pas (connaissances persistantes entre missions, plusieurs agents, observabilité). Les tâches courtes ne le mesurent pas ; elles mesurent le prix d'entrée.

## 2. Bras

| Bras | Définition | Remarque |
|---|---|---|
| **A** — natif | client natif **Claude Code**, Sonnet, effort bas (`--effort low`), son propre mode de travail : une session, ses outils (lecture, édition, shell) | référence |
| **B1** — MYRMIND SOLO géré | SOLO, même modèle, même effort, `adaptive` entièrement `off`, modalité **gérée** (le moteur applique les fichiers et lance les contrôles ; le modèle n'a pas d'outil) | usage normal de MYRMIND |
| **B2** — MYRMIND SOLO en modalité native | même chose, mais le modèle garde les outils du client dans sa copie du projet | sépare le surcoût du moteur du surcoût de la modalité |
| **C** — MYRMIND SOLO optimisé | B1 avec les seules optimisations dont le **bénéfice aura été démontré** | **vide à ce jour** : #28 est négative dans les conditions testées (sonde 1A), #29 non évaluée, #30 inapplicable aux clients réels (aucun ne déclare la continuité). Le bras est défini mais **n'est pas exécuté** tant qu'une optimisation n'est pas établie |

Décomposition : A → B2 = surcoût de l'orchestration à outils comparables ; B2 → B1 = effet de la modalité gérée ; B1 → C = effet des optimisations. Si B2 est jugé trop coûteux, il est retiré après la calibration (P1), sans changer les définitions de A et B1.

**Équivalent Codex** : client natif `codex exec`, modèle `gpt-6.1-sol`, effort bas, contre SOLO sur le backend `codex` (mêmes bras A, B1, B2, C). Étape distincte, après Claude (§9).

## 3. Équivalence des tâches, outils et permissions

**Principe : égalité des conditions, pas des procédés.** Le client natif et le moteur ne travaillent pas de la même façon ; on rend égales les entrées et les contraintes, et on compare les sorties et les coûts.

| Élément | Règle commune aux bras |
|---|---|
| Énoncé | texte identique, mot pour mot : le texte de l'issue, rien d'autre (aucun indice supplémentaire, aucun test d'acceptation visible, sauf variante annoncée) |
| État initial | copie indépendante du projet au commit **parent** de la correction, hors dépôt du banc ; `HOME`, configuration du client et `MYRMIND_HOME` propres à chaque run |
| Fichiers d'instructions du projet (`CLAUDE.md`, `AGENTS.md`) | **retirés de la copie** dans tous les bras par défaut (un client natif les lirait, pas le moteur) ; variante « conditions réelles » (laissés pour A) comme analyse de sensibilité, jamais mélangée à la principale |
| Bac à sable | même enceinte (bubblewrap), mêmes liaisons en lecture seule, **sans réseau**, mêmes limites de temps ; politique de permission du client natif relâchée **à l'intérieur** de l'enceinte uniquement ; aucune lecture de `~/.codex` ni de `~/.claude`, aucune politique d'organisation visible (à vérifier à P0 par la tâche nulle) |
| Outils | A : ceux du client (lecture, édition, shell). B2 : les mêmes. B1 : aucun ; le moteur lit, applique les fichiers et exécute lui-même les contrôles déterministes. Écart **documenté, non effacé** |
| Plafonds identiques | mêmes plafonds de jetons pondérés, de durée et de nombre d'appels au modèle par run ; un run qui atteint un plafond est **échoué et compté** |
| Intervention humaine | zéro : aucune validation, aucune réponse ; un run qui attend la personne est échoué |
| Accès | abonnement existant, connexion propre au banc ; **aucun paiement à l'usage, aucune clé, aucun repli** |
| Versions | client, moteur (commit), modèle déclaré par la réponse, effort : enregistrés et **figés par campagne** ; une dérive en cours de campagne l'arrête |

## 4. Sessions et modalités d'exécution

Ce n'est pas un détail : le client natif travaille en **session persistante** (son contexte et son cache fournisseur s'accumulent d'un tour à l'autre) ; MYRMIND lance des **invocations indépendantes** (le sondage 1A l'a vérifié : aucun cache de contenu entre elles ; le client ajoute ≈ 10 000 à 15 000 jetons de ses propres instructions à *chaque* invocation, d'après les paliers antérieurs, hypothèse que P1 vérifie).

- Chaque bras tourne dans son **mode naturel** (A : une session ; B1, B2 : invocations indépendantes), parce que c'est la question posée : « et si je travaille dans MYRMIND plutôt que dans le client ? ».
- Le mode de session est une **propriété du bras**, déclarée au rapport, jamais un facteur caché.
- Contrôle optionnel A′ (client natif, une invocation par tour, session non reprise) : n'est ajouté que si l'écart A–B1 se révèle dominé par la persistance ; il isolerait cette part.
- Le moteur ne ment pas sur ce qu'il ne sait pas : « session distante » et « contexte accessible au modèle » restent distincts.

## 5. Mesures

**Principale** : **coût par tâche acceptée**, en jetons pondérés **par famille de client** (jamais additionnés entre encodages). Les échecs comptent entièrement au numérateur ; indéfini si aucun run n'est accepté, rapporté tel quel (règle de #31).

| Famille | Mesure | Source |
|---|---|---|
| Contexte | jetons d'entrée fraîche, cache lu, cache écrit ; taille de la première entrée (surcoût fixe) ; part de l'entrée propre au client, propre à MYRMIND (échafaudage), propre à la tâche (code, énoncé) | usage déclaré ; **tâche nulle** (P1) pour le fixe ; composition des prompts du moteur |
| Appels cognitifs | invocations du client, **tours** (requêtes au modèle) par invocation, jetons de sortie et de raisonnement | usage déclaré, flux d'événements du client natif |
| Opérations déterministes | nombre et durée des contrôles (tests, type, évaluateur) exécutés **hors modèle** par le moteur ; pour le natif, nombre d'appels d'outil shell (dont chacun coûte un tour) | journaux du moteur ; flux du client |
| Reprises et corrections | tours de réparation du moteur ; pour le natif, tours qui suivent un contrôle objectif en échec ; arrêts sur plafond | journal ; flux |
| Durée | durée murale, temps d'attente du modèle, temps déterministe | horloge du banc |
| Quota | variation du pourcentage de fenêtre (entier, **indicatif seulement**, agrégé) | lecture de quota avant/après |

**Pondération.** Principale : les poids du moteur (entrée 1, cache lu 0,1, cache écrit 1, sortie 5), pour la continuité avec #31. **Sensibilité préenregistrée** : poids propres au fournisseur (par exemple cache écrit à 1,25 chez Claude), car le client natif écrit et lit beaucoup de cache : un seul jeu de poids pourrait renverser la conclusion. Les jetons bruts par catégorie sont toujours donnés. Le coût monétaire notionnel d'un client n'est pas une facturation (abonnement) et reste indicatif.

**Qualité du livrable** (garde-fou, jamais « moins de jetons » seul) :
1. **Acceptation objective** : tests d'acceptation **cachés** (ceux de la correction d'origine, hors de portée du modèle) passent, suite existante sans régression, vérification de types inchangée ; oui/non.
2. **Discipline du périmètre** : fichiers modifiés hors du périmètre attendu, tests existants modifiés ou supprimés, secrets ou fichiers de données touchés : tout cela est rapporté et peut invalider l'acceptation (règle fixée par tâche).
3. **Lecture à l'aveugle du diff**, échantillon, par un juge d'un autre fournisseur que l'auteur, grille fixe (justesse, simplicité, lisibilité) ; coût du juge compté à part, jamais dans le coût des bras ; sert à repérer des livrables « acceptés mais mauvais », pas à décider seul. Un échantillon de ces diffs est relu par la personne.

**Dispersion** : variance entre **répétitions identiques seulement** (même tâche, même bras, graines différentes) ; non reconstruite à partir de tâches différentes.

## 6. Tâches : courtes d'abord, tirées du développement réel de MYRMIND

Source : l'historique de MYRMIND lui-même (premier commit : 9 décembre 2026, soit après la date de connaissance des modèles, juin 2026 : pas de contamination par entraînement ; à confirmer en P0 pour chaque tâche). Une tâche = un commit de correction ou de petite évolution, rejoué depuis son commit parent.

**Règle de sélection fixée par script, avant toute exécution** : commits qui modifient au plus 3 fichiers de production **et** ajoutent ou modifient un test ; énoncé = le texte de l'issue ; aucun choix après coup. Catégories visées :

| Catégorie | Exemple | Acceptation cachée |
|---|---|---|
| T1 correction de défaut | défaut résiduel #56 (une condition dans un adaptateur) | test de non-régression de la correction |
| T2 test manquant | ajouter un test pour un comportement existant | test qui échoue sur une mutation connue, passe sur l'original |
| T3 petite évolution | option ou garde-fou borné | test de la PR d'origine |
| T4 refonte sans changement de comportement | extraire une fonction | suite existante identique + vérification de types |
| T5 documentation ou version synchronisée | entrée de journal, version et changelog | contrôle `test-version.mjs` et vérifications textuelles |

Après les tâches courtes seulement : tâches à plusieurs fichiers (M), puis missions complexes (L, par exemple le scénario HydroSim du banc) et séquences où la **continuité** compte (connaissances de MYRMIND contre notes du projet pour le natif). Hors du périmètre de ce premier protocole.

## 7. Conduite

- Randomisation par blocs : chaque tâche × répétition passe dans tous les bras dans un ordre tiré à graine ; **appariement** par tâche et répétition ; graine, ordre et plan figés par empreinte avant lancement.
- Un run : copie neuve, clients neufs, pas d'état partagé ; aucune reprise ; échec d'infrastructure (quota, panne) rapporté à part et jamais retenté automatiquement.
- Quota : démarrage sous 50 % (fenêtre de 5 h) et 75 % (hebdomadaire), pause à 90 %, lecture avant chaque run. **Le compte Claude est aussi celui de la session de travail** : l'activité interactive consomme la même fenêtre ; elle est suspendue pendant une campagne ou le pourcentage est lu comme indicatif seulement. Les jetons, eux, sont déclarés par run et ne sont pas affectés.
- Plafonds : jamais présentés comme une garantie absolue (vérifiés entre appels). **Leçon de 1A** : l'estimation d'entrée avait sous-évalué de 18,8 % ; tout budget est calculé sur le **coût mesuré** en P1, avec une marge d'au moins 1,5 sur ce mesuré, pas sur une règle « 4 caractères par jeton ».
- Traçabilité : version et commit du moteur et du banc, version du client, modèle déclaré, effort, empreintes de l'énoncé, de la copie initiale et des tests cachés ; données brutes hors du contrôle de version, sauvegardées, empreintes dans le dépôt ; métadonnées passées jamais réécrites.

## 8. Règles de décision (proposition, à valider avant les essais)

Deux seuils distincts, comme dans #31 : **intérêt pratique** et **signification statistique** (intervalle bootstrap à 95 %, graine fixée).

| Question | Seuil proposé |
|---|---|
| Surcoût de B1 par rapport à A (rapport médian apparié des jetons pondérés par tâche acceptée) | **acceptable** ≤ + 25 % ; **notable** de + 25 % à + 50 % ; **lourd** > + 50 % |
| Durée murale | acceptable ≤ + 50 % (une partie du temps est déterministe et gratuite en jetons) |
| Acceptation | B1 non inférieur à A : écart d'acceptation ne dépassant pas **10 points** (marge de non-infériorité fixée d'avance) |
| Reprises, plafonds atteints | non supérieurs de plus d'une unité de reprise médiane ; chaque plafond atteint est un échec compté |

| Surcoût | Acceptation | Conclusion |
|---|---|---|
| acceptable, CI incluse | non inférieure | **candidat comme environnement principal pour les tâches courtes** ; reste à mesurer sur missions plus longues |
| notable | non inférieure | utilisable ; l'orchestration se paie, le bénéfice doit venir d'ailleurs (continuité, plusieurs agents) : à mesurer en M et L |
| lourd | quelle qu'elle soit | **pas un environnement principal** pour les tâches courtes ; chercher la source du surcoût (invocations répétées, échafaudage) |
| quel qu'il soit | **inférieure** | **échec** : MYRMIND dégrade la qualité ; aucun gain de coût n'y change rien |

Ni un pilote à effectifs petits (§9) ni un intervalle qui contient 0 ne valent équivalence : « non concluant » n'est pas « équivalent ». Toute adoption par défaut est une décision distincte de la personne.

## 9. Étapes, chacune avec son autorisation et son budget propres

Aucune étape n'autorise la suivante. Les tailles sont des propositions ; les budgets se calculent **après P1**, sur des coûts mesurés.

| Étape | Contenu | Appels réels |
|---|---|---|
| **P0** | sans appel : sélection des tâches par script ; validation déterministe (tests cachés **échouent** au commit parent, **passent** au commit de correction, trois fois identiques) ; banc du bras natif (lanceur du client dans la même enceinte, lecture de l'usage de chaque tour) testé avec le fournisseur de substitution ; décomposition de l'entrée des 81 appels déjà journalisés (client / échafaudage MYRMIND / tâche) ; script d'analyse écrit et testé sur données synthétiques avant tout résultat | non |
| **P1** calibration (Claude) | **tâche nulle** (« réponds OK ») et **une tâche triviale** × bras A, B1, B2 × 3 répétitions ≈ 18 runs : surcoût fixe de chaque bras, parité des déclarations d'usage, variance entre répétitions, vérification des conditions du §3 (aucune politique ni instruction d'organisation visible) | oui, budget minimal |
| **P2** pilote (Claude) | ≈ 6 tâches courtes (T1 à T5) × 3 bras × 2 répétitions ≈ 36 runs ; exploratoire, **aucune ligne du §8 n'est une décision** | oui |
| **P3** campagne (Claude) | effectif calculé d'après la variance de P2 pour détecter le seuil de 25 % | oui |
| **P4** Codex | P1 puis P2 avec `codex exec` contre SOLO Codex ; comparaison **qualitative** des rapports de ratios, jamais des jetons absolus | oui |
| **P5** | tâches à plusieurs fichiers, missions complexes, continuité (connaissances) ; C si une optimisation est établie | oui |

## 10. Limites de comparabilité

- **Entre clients** : encodeurs, instructions système, outils et caches différents : jamais d'addition ni de comparaison de jetons absolus entre Claude et Codex ; on compare des rapports B/A par famille.
- **Natif contre géré** : processus différents (le natif exécute ses contrôles par des appels d'outil qui coûtent des tours ; le moteur les exécute gratuitement en jetons). C'est une différence **réelle** du produit, pas un biais à effacer : elle est mesurée (opérations déterministes) et déclarée.
- **Cache** : celui du client natif en session persistante n'a pas de contrepartie dans les invocations indépendantes (résultat de 1A) ; l'écart est un fait du produit à ce jour, pas une conclusion générale sur MYRMIND.
- **Abonnement** : le quota est un entier de pourcentage non linéaire en jetons ; ne sert que d'indice.
- **Représentativité** : tâches de MYRMIND sur MYRMIND (JavaScript, tests Node) ; ne vaut ni pour d'autres langages ni pour de très gros projets. Contamination écartée par la date, à confirmer.
- **Un résultat négatif ou non concluant** vaut pour les conditions testées, pas pour tous les fournisseurs.

## 11. Contrôle de l'inconnu (prémortem)

| Défaillance plausible | Parade fixée d'avance |
|---|---|
| Le client natif lit les tests cachés ou l'historique Git | tests et historique hors de la copie ; la copie est un export sans `.git` |
| Le client natif charge une politique d'organisation ou la mémoire du compte | enceinte et configuration propres ; tâche nulle de P1 qui montre l'entrée réelle |
| Dérive de version de client ou de modèle en cours de campagne | versions figées, modèle déclaré enregistré, arrêt sur écart |
| Un bras reçoit plus de temps ou de budget | plafonds identiques, imposés par le lanceur et non par le client |
| Acceptation « vide » (test qui passe toujours) | validation P0 : échec au parent, succès à la correction ; mutation connue en T2 |
| Quota partagé avec la session de travail | suspendre l'activité interactive, ou lecture indicative ; portes de quota |
| Run échoué écarté silencieusement | aucun run retiré ; coût entier dans le numérateur |
| Résultat bon pour un seul jeu de poids | sensibilité préenregistrée |
| Sorties d'un client qui change de format | analyse du flux testée en P0 ; absence de données d'usage = arrêt, comme à 1A |

## 12. Ce que l'on peut déjà dire sans aucun appel

- Surcoût fixe prévisible : chaque invocation de MYRMIND répète les instructions propres du client, là où une session native les paie une fois. P1 le mesure ; P0 en donne un premier ordre de grandeur à partir des 81 appels journalisés.
- Le calcul de l'estimation en P1 doit utiliser le coût mesuré, pas un calcul au prorata des caractères.
- Aucune optimisation n'est aujourd'hui établie : le bras C est vide, et la comparaison peut commencer sans lui.
