# Protocole de comparaison : MYRMIND SOLO contre les clients natifs (#58)

**Statut : conception, version 2 (corrections de la personne du 22 décembre 2026). P0 autorisée sans aucun appel réel ; aucune étape réelle (P1 et suivantes) n'est autorisée.** · 22 décembre 2026 · issue #58 (liée à #31, dont elle reprend les règles de décision) · banc : MYRMIND-BENCH (dépôt séparé).

Les seuils du §8 sont ceux **validés par la personne** (22 décembre 2026). Les effectifs de P1b, P2 et P3 ne sont pas fixés : ils sont **déterminés progressivement à partir des mesures** (§9).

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
| **B2** — MYRMIND SOLO en modalité native | même chose, mais le modèle garde les outils du client dans sa copie du projet | rapproche les outils de ceux de A ; **n'est pas une isolation causale parfaite** (voir ci-dessous) |
| **C** — MYRMIND SOLO optimisé | B1 avec les seules optimisations dont le **bénéfice aura été démontré** | **vide à ce jour** : #28 est négative dans les conditions testées (sonde 1A), #29 non évaluée, #30 inapplicable aux clients réels (aucun ne déclare la continuité). Le bras est défini mais **n'est pas exécuté** tant qu'une optimisation n'est pas établie |

**Ce que A → B2 permet et ne permet pas.** A → B2 donne le surcoût de MYRMIND *à outils voisins* ; B2 → B1 donne l'effet de la modalité gérée ; B1 → C l'effet des optimisations. Ces écarts ne sont **pas des effets causaux purs** tant que les politiques de session, les outils réels, les instructions du client et le déroulé (boucle produire-contrôler-réparer du moteur) diffèrent entre bras : A → B2 mélange le moteur, la politique de session et la boucle. Ils sont lus comme des **décompositions descriptives**, jamais comme l'effet d'un seul facteur. Conserver A, B1 et B2 ; C reste un bras **futur, non exécuté** tant qu'aucune optimisation n'a démontré son bénéfice.

**La comparaison principale représente le fonctionnement naturel actuel des produits**, sans imposer à MYRMIND une configuration défavorable : chaque bras tourne avec ses réglages par défaut, tels qu'un utilisateur les trouverait (§4). Les variantes non naturelles sont des analyses de sensibilité.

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

**Audit du code (22 décembre 2026, lecture seule).**
- Le cœur connaît trois politiques de session : `stateless`, `stateful`, `hybrid` (`core/sessions.mjs`). Un appel reprend la session du client seulement si la politique n'est pas `stateless`, si l'accès sait reprendre (`capabilities.resume`, vrai pour les clients Codex et Claude de MYRMIND qui conservent leurs sessions dans le projet), s'il existe une session ouverte du même agent sur la même ressource, et, en `hybrid`, tant que le contexte reste sous 60 % de la fenêtre et sous 8 tours ; sinon une nouvelle session démarre avec un point de reprise (« où l'on en est »), non la conversation.
- **Le défaut du produit est `hybrid`** (`app/mission.mjs`, `myrmind.sessions` de l'extension), **non `stateless`**. Les campagnes du banc (paliers, essai SOLO 0.4.0) ont utilisé `stateless` : leurs mesures ne représentent donc pas le fonctionnement naturel actuel pour ce qui touche aux sessions et au cache.
- La reprise est **confirmée par la réponse** (identifiant rendu par le client), pas par la demande ; elle est perdue si le client répond « session introuvable ». L'effet réel d'une reprise sur le contexte envoyé et sur le cache fournisseur **n'a jamais été mesuré** (les 81 appels journalisés sont tous sans reprise).
- La sonde 1A ne démontre que le comportement d'**appels indépendants** dans ses conditions : elle ne dit rien de `hybrid`.

**Conséquences pour le protocole.**
- Bras naturels : A en session persistante du client (son mode natif) ; B1 et B2 avec `sessions = hybrid` (défaut du produit), reprise activée.
- Variante de sensibilité **S0** : B1/B2 en `stateless` (comparable aux anciennes mesures et à 1A). Elle sert à lire ce que la reprise change ; elle n'est pas le résultat principal.
- Le **comportement réel de la reprise** (la session est-elle reprise, quel contexte est renvoyé, quel cache est lu) est vérifié en P0 sur le fournisseur de substitution et, en P1b seulement, en réel sur un enchaînement produire-réparer de la tâche triviale.
- Contrôle optionnel A′ (client natif, une invocation par tour, session non reprise) : seulement si l'écart A–B1 est dominé par la persistance.
- Le mode de session est une **propriété du bras**, déclarée au rapport, jamais un facteur caché ; « session distante » et « contexte accessible au modèle » restent distincts.

## 5. Mesures

**Estimateur principal.** Pour un bras et une famille de client :

> **coût par tâche acceptée = (somme des jetons pondérés de TOUS les runs du bras, acceptés ou non) ÷ (nombre de runs acceptés du bras)**

Les échecs comptent entièrement au numérateur ; indéfini si aucun run n'est accepté, rapporté tel quel (règle de #31). Le **surcoût** est le rapport de ces deux sommes (B ÷ A − 1). Ce n'est **pas** la médiane de ratios calculés sur les seules tâches réussies : celle-ci n'est qu'une analyse secondaire (« paires où les deux runs sont acceptés »), présentée à côté, jamais seule.

**Analyse statistique.** Intervalle bootstrap à 95 %, graine fixée, **en rééchantillonnant les paires (tâche × répétition) entières** : l'appariement est conservé à chaque tirage, le numérateur et le dénominateur des deux bras sont recalculés ensemble, et les runs échoués restent dans leur paire. Par famille de client.

**Trois natures de chiffres, toujours étiquetées** : *déclaré* (usage rapporté par le client), *estimé* (composition du prompt, part client/échafaudage/tâche : une décomposition, pas une mesure du fournisseur), *conventionnel* (jetons pondérés par les poids du moteur : une convention de comparaison, pas une facture). Aucune estimation n'est présentée comme une mesure.

| Famille | Mesure | Source |
|---|---|---|
| Contexte | jetons d'entrée fraîche, cache lu, cache écrit ; taille de la première entrée (surcoût fixe) ; part de l'entrée propre au client, propre à MYRMIND (échafaudage), propre à la tâche (code, énoncé) | usage déclaré ; **tâche nulle** (P1) pour le fixe ; composition des prompts du moteur |
| Appels cognitifs | invocations du client, **tours** (requêtes au modèle) par invocation, jetons de sortie et de raisonnement | usage déclaré, flux d'événements du client natif |
| Opérations déterministes | nombre et durée des contrôles (tests, type, évaluateur) exécutés **hors modèle** par le moteur ; pour le natif, nombre d'appels d'outil observés ; **on ne suppose pas qu'un appel d'outil égale exactement un tour supplémentaire** : on mesure les requêtes au modèle effectivement observables dans le flux et dans l'usage déclaré | journaux du moteur ; flux du client |
| Reprises et corrections | tours de réparation du moteur ; pour le natif, tours qui suivent un contrôle objectif en échec ; arrêts sur plafond | journal ; flux |
| Durée | durée murale, temps d'attente du modèle, temps déterministe | horloge du banc |
| Quota | variation du pourcentage de fenêtre (entier, **indicatif seulement**, agrégé) | lecture de quota avant/après |

**Pondération.** Conventionnelle principale : les poids du moteur (entrée 1, cache lu 0,1, cache écrit 1, sortie 5), pour la continuité avec #31. **Sensibilité préenregistrée** : poids propres au fournisseur (par exemple cache écrit à 1,25 chez Claude), car le client natif écrit et lit beaucoup de cache : un seul jeu de poids pourrait renverser la conclusion. Les jetons bruts par catégorie sont toujours donnés. Le coût monétaire notionnel d'un client n'est pas une facturation (abonnement) et reste indicatif.

**Qualité du livrable** (garde-fou, jamais « moins de jetons » seul) :
1. **Acceptation objective** : tests d'acceptation **cachés** (ceux de la correction d'origine, hors de portée du modèle) passent, suite existante sans régression, vérification de types inchangée ; oui/non.
2. **Discipline du périmètre** : fichiers modifiés hors du périmètre attendu, tests existants modifiés ou supprimés, secrets ou fichiers de données touchés : tout cela est rapporté et peut invalider l'acceptation (règle fixée par tâche).
3. **Lecture à l'aveugle du diff**, échantillon, par un juge d'un autre fournisseur que l'auteur, grille fixe (justesse, simplicité, lisibilité) ; coût du juge compté à part, jamais dans le coût des bras ; sert à repérer des livrables « acceptés mais mauvais », pas à décider seul. Un échantillon de ces diffs est relu par la personne.

**Dispersion** : variance entre **répétitions identiques seulement** (même tâche, même bras, graines différentes) ; non reconstruite à partir de tâches différentes.

## 6. Tâches : courtes d'abord, tirées du développement réel de MYRMIND

Source : l'historique de MYRMIND lui-même. Le premier commit date du 9 décembre 2026, postérieur à la date de connaissance déclarée des modèles (juin 2026) : c'est un **indice** d'absence de contamination, **pas une preuve** (le dépôt est public, des fragments ont pu circuler, les modèles ont pu être mis à jour) ; la contamination reste une limite déclarée. Une tâche = un commit de correction ou de petite évolution, rejoué depuis son commit parent.

**Règle de sélection fixée par script, avant toute exécution** : commits qui modifient au plus 3 fichiers de production **et** ajoutent ou modifient un test ; énoncé = le texte de l'issue ; aucun choix après coup. **Critères d'écart fixés avant les essais** (une tâche qui en viole un est écartée, sans regarder les résultats) :
1. l'énoncé **ne contient pas directement la solution** (pas de diff, pas de code de la correction, pas de nom de la ligne à changer) ;
2. l'énoncé **correspond exactement au périmètre** de la correction étudiée (ni plus large, ni plus étroit) ; un énoncé qui couvre aussi d'autres changements est écarté ;
3. aucune ambiguïté : deux lecteurs indépendants qui lisent l'énoncé et la liste des fichiers attendus s'accordent ; sinon écartée ;
4. **les tests cachés évaluent le comportement attendu, pas une implémentation particulière** : pas d'assertion sur un nom privé, un texte d'erreur non dit dans l'énoncé, un ordre d'appels interne ; chaque test est relu par ce critère, et la validation P0 exige qu'une **autre implémentation correcte** (écrite à la main pour une tâche d'essai) le passe ;
5. la correction d'origine ne dépend d'aucun changement hors de la copie (autre commit, donnée absente).
Catégories visées :

| Catégorie | Exemple | Acceptation cachée |
|---|---|---|
| T1 correction de défaut | défaut résiduel #56 (une condition dans un adaptateur) | test de non-régression de la correction |
| T2 test manquant | ajouter un test pour un comportement existant | test qui échoue sur une mutation connue, passe sur l'original |
| T3 petite évolution | option ou garde-fou borné | test de la PR d'origine |
| T4 refonte sans changement de comportement | extraire une fonction | suite existante identique + vérification de types |
| T5 documentation ou version synchronisée | entrée de journal, version et changelog | contrôle `test-version.mjs` et vérifications textuelles |

**Ultérieurement** : une comparaison **en conditions réelles**, avec les fichiers d'instructions du projet (`CLAUDE.md`, `AGENTS.md`) conservés pour les bras qui les lisent, est prévue comme étape distincte, non mélangée à la principale. Après les tâches courtes seulement : tâches à plusieurs fichiers (M), puis missions complexes (L, par exemple le scénario HydroSim du banc) et séquences où la **continuité** compte (connaissances de MYRMIND contre notes du projet pour le natif). Hors du périmètre de ce premier protocole.

## 7. Conduite

- Randomisation par blocs : chaque tâche × répétition passe dans tous les bras dans un ordre tiré à graine ; **appariement** par tâche et répétition ; graine, ordre et plan figés par empreinte avant lancement.
- Un run : copie neuve, clients neufs, pas d'état partagé ; aucune reprise ; échec d'infrastructure (quota, panne) rapporté à part et jamais retenté automatiquement.
- **Compte Claude.** Pendant chaque fenêtre expérimentale autorisée, les **autres utilisations interactives de Claude sur le même compte sont suspendues** (la personne en est prévenue au début et à la fin de la fenêtre). Pendant P0 et entre les campagnes, le développement continue normalement.
- Quota : démarrage sous 50 % (fenêtre de 5 h) et 75 % (hebdomadaire), pause à 90 %, lecture avant chaque run. Le pourcentage de quota reste indicatif ; les jetons, déclarés par run, ne dépendent pas de l'activité du compte.
- Plafonds : jamais présentés comme une garantie absolue (vérifiés entre appels). **Leçon de 1A** : l'estimation d'entrée avait sous-évalué de 18,8 % ; tout budget est calculé sur le **coût mesuré** (P1a, puis P1b), avec une marge d'au moins 1,5 sur ce mesuré, pas sur une règle « 4 caractères par jeton ».
- Traçabilité : version et commit du moteur et du banc, version du client, modèle déclaré, effort, empreintes de l'énoncé, de la copie initiale et des tests cachés ; données brutes hors du contrôle de version, sauvegardées, empreintes dans le dépôt ; métadonnées passées jamais réécrites.

## 8. Règles de décision (validées le 22 décembre 2026)

Deux seuils distincts, comme dans #31 : **intérêt pratique** et **signification statistique** (intervalle bootstrap à 95 %, appariement conservé, graine fixée). On distingue **toujours** trois dimensions : l'**efficience économique** (jetons, durée), la **qualité** (acceptation, reprises) et les **fonctionnalités supplémentaires** (connaissances persistantes, plusieurs agents, observabilité) : un déficit sur l'une n'est jamais compensé par une autre dans la conclusion.

Catégories du surcoût en jetons pondérés (B1 ÷ A − 1, estimateur du §5) :

| Surcoût | Catégorie |
|---|---|
| < 0 % | **économie** |
| de 0 à 10 % | **surcoût faible** |
| > 10 % et ≤ 25 % | **surcoût modéré** |
| > 25 % et ≤ 50 % | **surcoût important** |
| > 50 % | **surcoût excessif** |

Autres seuils : durée supplémentaire acceptable **≤ 50 %** ; **marge de non-infériorité de l'acceptation : 5 points de pourcentage** ; reprises supplémentaires **≤ 1 unité médiane**. Chaque plafond atteint est un échec compté.

| Surcoût | Acceptation (non-infériorité à 5 points) | Conclusion |
|---|---|---|
| économie ou faible | non inférieure | **candidat comme environnement principal pour les tâches courtes** ; reste à mesurer sur missions plus longues |
| modéré | non inférieure | utilisable ; le prix de l'orchestration doit être justifié par les fonctionnalités (mesurées en M et L, dimension séparée) |
| important ou excessif | quelle qu'elle soit | **pas un environnement principal** pour les tâches courtes ; chercher la source du surcoût |
| quel qu'il soit | **inférieure** | **échec** : MYRMIND dégrade la qualité, aucun gain de coût n'y change rien |

**Un pilote ne permet pas de conclure à une non-infériorité statistique** : avec quelques paires, l'intervalle est trop large, et P2 ne produit que des estimations exploratoires ; seule P3, dimensionnée à partir des mesures, peut établir une non-infériorité. Un intervalle qui contient 0, ou une absence de différence, n'est pas une équivalence : « non concluant » n'est pas « équivalent ». Toute adoption par défaut est une décision distincte de la personne.

## 9. Étapes, chacune avec son autorisation et son budget propres

Aucune étape n'autorise la suivante. **Les effectifs de P1b, P2 et P3 ne sont pas fixés ici** : ils sont déterminés progressivement à partir des mesures de l'étape précédente. Les budgets se calculent sur des coûts mesurés, avec une marge d'au moins 1,5.

| Étape | Contenu | Appels réels | État |
|---|---|---|---|
| **P0** | sans appel : sélection des tâches par script et critères d'écart du §6 ; copies isolées ; tests d'acceptation cachés (échouent au parent, passent à la correction, avec une autre implémentation correcte) ; lanceur du client natif dans l'enceinte ; collecteurs de mesures ; contrôles d'équivalence des permissions ; vérification des mécanismes de session ; analyse statistique sur données synthétiques ; tests de sécurité et d'isolation (le client atteint son seul fournisseur, sans accès réseau général des outils du modèle ni identifiants du compte) ; contrôle des budgets et arrêt | non | **autorisée** |
| **P1a** | **une tâche nulle, une exécution par bras A, B1 et B2** (3 runs) : surcoût fixe de chaque bras, parité des déclarations d'usage, vérification des conditions du §3 | oui, minimal | non autorisée |
| **P1b** | répétitions de la tâche nulle et **tâche triviale**, avec un enchaînement produire-réparer pour vérifier la reprise de session réelle ; décidée **après examen de P1a** | oui | non autorisée |
| **P2** pilote (Claude) | tâches courtes T1 à T5 ; effectif déduit de P1b ; exploratoire, **aucune ligne du §8 n'est une décision** | oui | non autorisée |
| **P3** campagne (Claude) | effectif calculé d'après la variance mesurée pour détecter les seuils du §8 | oui | non autorisée |
| **P4** Codex | P1a, P1b, P2 avec `codex exec` contre SOLO Codex ; comparaison **qualitative** des rapports de ratios, jamais des jetons absolus | oui | non autorisée |
| **P5** | tâches à plusieurs fichiers, missions complexes, continuité, conditions réelles avec fichiers d'instructions ; C si une optimisation est établie | oui | non autorisée |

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
| Le client natif charge une politique d'organisation ou la mémoire du compte | enceinte et configuration propres ; tâche nulle de P1a qui montre l'entrée réelle |
| Dérive de version de client ou de modèle en cours de campagne | versions figées, modèle déclaré enregistré, arrêt sur écart |
| Un bras reçoit plus de temps ou de budget | plafonds identiques, imposés par le lanceur et non par le client |
| Acceptation « vide » (test qui passe toujours) | validation P0 : échec au parent, succès à la correction ; mutation connue en T2 |
| Quota partagé avec la session de travail | autres usages interactifs du compte suspendus pendant les fenêtres autorisées seulement ; portes de quota |
| Run échoué écarté silencieusement | aucun run retiré ; coût entier dans le numérateur |
| Résultat bon pour un seul jeu de poids | sensibilité préenregistrée |
| Sorties d'un client qui change de format | analyse du flux testée en P0 ; absence de données d'usage = arrêt, comme à 1A |

## 12. Ce que l'on peut dire sans aucun appel

- Surcoût fixe : chaque **nouvelle** session de MYRMIND répète les instructions propres du client, là où une session native les paie une fois. En `hybrid` (défaut), une reprise évite en principe de recommencer ; **l'effet réel de la reprise sur l'entrée et le cache n'a jamais été mesuré**. P0 en donne un premier ordre de grandeur à partir des journaux (tous sans reprise), P1a/P1b le mesurent.
- Les budgets se calculent sur le coût mesuré, jamais au prorata des caractères.
- Aucune optimisation n'est aujourd'hui établie : le bras C est vide, et la comparaison peut commencer sans lui.

## 13. Bilan de P0 (23 décembre 2026, sans aucun appel réel ; complété après validation)

Outillage et tests : dépôt du banc, `docs/p0-comparaison-natif.md`, 101 tests du banc passent.

**Sessions (audit, vérifié par test).** Le défaut du produit est `hybrid` (reprise de la session du client) ; les campagnes antérieures du banc étaient `stateless`. Un client ne reprend que s'il conserve ses sessions ; `hybrid` repart d'une session neuve à 8 tours ou 60 % de la fenêtre. L'effet réel de la reprise sur l'entrée et le cache reste **à mesurer en réel (P1b)**.

**Tâches.** Règle de l'énoncé, fixée avant tout essai : *énoncé = titre de l'issue + texte qui précède la première section de solution ou de cause*. Sur l'historique de `dev` : 30 commits candidats ; 10 sans issue liée, 12 écartés par le contrôle mécanique du critère 4, 1 non reproductible dans l'enceinte ; **7 validées mécaniquement** (tests cachés en échec au parent, en succès à la correction, trois fois). **La validation mécanique ne vaut pas validation de la tâche** : à la lecture, une seule est recommandée (#56), une est conditionnelle (#40), cinq sont à écarter en l'état parce que l'énoncé de l'issue ne décrit pas ce que les tests exigent (ou, pour #49, parce que le périmètre de l'énoncé dépasse celui de la correction). Fiches complètes pour la validation humaine : [taches-58-candidates.md](taches-58-candidates.md). **Décision à prendre avant tout essai** : ne garder que les tâches dont l'énoncé suffit, ou autoriser des énoncés rédigés par une personne à partir des comportements testés (changement de règle). La validation des tâches ne bloque pas P1a (tâche nulle).

**Identifiants fournisseurs : problème de sécurité ouvert, [#61](https://github.com/Andrameleck/MYRMIND/issues/61).** Caractérisation avec des secrets sentinelles (aucune connexion réelle) :
- Le modèle n'a **pas de réseau général** (espace de noms réseau vide, proxy limité à une liste d'hôtes : hôte inconnu, port non autorisé et boucle locale refusés) ; rien de l'hôte n'est visible ; seule la copie du projet est inscriptible.
- **Mais** : dans les modalités outillées (`native`, `hybrid`), le fichier de connexion du client est **lisible, copiable dans le projet et affichable** par les commandes que le modèle demande d'exécuter. Ces commandes tournent sous le même utilisateur que le client. L'absence de réseau général supprime l'exfiltration directe ; **elle ne garantit pas** que le jeton ne se retrouve pas dans le contexte du modèle, ses requêtes suivantes, des fichiers produits (livrable, sauvegardes), des journaux (masqués par forme seulement) ou une session conservée. Une connexion jetable limite les conséquences, pas l'exposition.
- Les protections propres aux clients natifs ne sont pas vérifiées (elles exigent un client réel) ; MYRMIND ne peut pas garantir une isolation que le client ne permet pas.
- **Conséquence pour #58 : P1a reste bloquée.** Les bras A et B2 sont en modalité outillée. Aucune connexion Claude n'est créée pour le banc. Les modalités outillées avec connexion réelle ne seront pas utilisées avant que la question de #61 soit traitée ou que la personne accepte expressément le risque résiduel pour une connexion jetable.

**Quotas Claude : déclaration manuelle.** Pas de lecteur automatique. La personne déclare ses pourcentages (fenêtre de 5 h, semaine) **avant le premier run, entre chaque run et après le dernier** ; chaque valeur est enregistrée avec son horodatage et son origine « manuelle ». Pas de run suivant si la déclaration manque, est périmée (plus de 15 minutes), antérieure à la fin du run précédent, d'origine non manuelle ou au-dessus d'un seuil (50 % et 75 % au départ, 90 % entre les runs). La déclaration n'ouvre rien d'autre : autorisation écrite, plafonds, arrêt au premier échec, absence de relance et de repli restent exigés.

**Plan de P1a assemblé et testé sur exécuteurs simulés** (vrai moteur contre fournisseur de substitution pour B1 et B2, client de substitution dans la vraie enceinte pour A) : trois bras, énoncé identique reçu par chacun (empreinte), projet inchangé (empreinte de l'arbre), usage collecté, arrêt au premier échec (erreur, absence d'usage, réponse inexacte, projet modifié), aucune relance, aucun repli ni clé, exécuteur réel refusé dans une étape simulée. **Les exécuteurs réels ne sont pas écrits.**

**Plafonds : ce qui est imposé et ce qui est constaté après coup.**
- *Imposés* : liste des runs de l'autorisation écrite ; échéance par run (le processus est tué) ; arrêt au premier échec.
- *Constatés après réception de l'usage* : jetons pondérés par run et au total (le run suivant est refusé si le dépensé plus le coût du dernier run franchirait le plafond ; un run peut dépasser) ; appels au modèle par run pour A (non imposables) ; pour B1 et B2, le moteur reçoit un budget entre ses appels, que le moteur applique.
- Aucun plafond de jetons n'est une garantie absolue.

**Proposition pour P1a** (non autorisée) : 3 runs ; plafond total 350 000 jetons pondérés, 120 000 par run, au plus 3 appels par run et 8 au total, 15 minutes par run ; départ sous 50 % (5 h) et 75 % (semaine) déclarés ; aucune relance. Enveloppe haute, sans mesure Claude préalable.

Aucune modification du moteur.

## 14. Révision du §6 : énoncés rédigés par une personne (23 décembre 2026)

Avant tout essai, le critère de sélection « énoncé = texte de l'issue » est assoupli : l'énoncé d'une tâche peut être rédigé par une personne à partir des comportements attendus et des critères d'acceptation. La règle (conservation de l'énoncé historique, documentation des modifications, figeage avant essai, absence de divulgation, concordance entre énoncé et tests cachés, retrait des tests qui imposent une implémentation) et l'examen des sept tâches sont dans `taches-58-redaction.md`. Les critères d'écart 1 à 5 du §6 restent applicables à l'énoncé rédigé. Résultat de l'examen : deux tâches candidates (#56 telle quelle ; #49 après réécriture et retrait d'un test), cinq écartées. Aucune expérimentation réelle n'est autorisée ni lancée.
