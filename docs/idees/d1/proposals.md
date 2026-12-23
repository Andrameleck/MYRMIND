# D1 — Positioning, documentary structure and conventions (proposals)

Statut : **propositions provisoires pour validation**, 23 déc. 2026. Ce ne sont pas des textes définitifs ; le README final attend les phases scientifique et technique. Aucun changement fonctionnel. Complète [la proposition D0](../refonte-documentaire-d0-proposition.md).

## 1. Positionnement et identité documentaire

- **Définition** et **devise** : voir le [lexique provisoire](lexicon-draft.md) (validées).
- **Trois dimensions** à présenter ensemble, jamais confondues : (1) utilité pratique, (2) étude des mécanismes organisationnels, (3) efficience cognitive recherchée — une ambition et un objet d'évaluation, **non un bénéfice démontré**.
- **À ne pas dire** : cadre universel, constructeur d'organisations, bac à sable universel, révolution, garantie d'économie de jetons, supériorité intrinsèque d'une organisation.
- **Ton** : factuel, daté, avec ses limites ; chaque affirmation de capacité porte un statut (§ 3).

## 2. Architecture documentaire cible (validée en principe)

| Dossier | Rôle | Langue |
|---|---|---|
| `docs/user/` | installation, configuration, FAQ, guide, limites | EN |
| `docs/science/` | motivations, hypothèses, bibliographie (BibTeX), positionnement | EN (résumés EN des sources FR) |
| `docs/technical/` | architecture, contrats, moteur, sécurité | EN |
| `docs/experiments/` | protocoles et résultats | FR conservé ; résumés EN |
| `docs/diagrams/` | sources et SVG des schémas | — |
| racine de `docs/` | index, lexique, page capacités et limites, guide de contribution | EN |
Les chemins déjà référencés sont **préservés** : les anciennes pages deviennent des points d'entrée qui renvoient au successeur. Les six PDF fondateurs ne bougent pas. Aucun déplacement avant la phase qui le décide, et jamais sans contrôle des références.

**Rôle de chaque document** (en tête, une ligne) : référence courante · documentation utilisateur · scientifique · technique · résultat expérimental · document fondateur · historique · proposition future · remplacé (→ successeur).

**Sources de vérité** : le code fait foi pour le comportement implémenté ; le lexique pour la terminologie ; la documentation scientifique pour motivations et hypothèses ; les résultats expérimentaux pour les observations ; la page des limites synthétise. Plusieurs sources techniques peuvent coexister si leurs relations sont dites ; une constante dans le code ne suffit pas à documenter un comportement.

## 3. Conventions de statut (capacités) : une matrice, pas un statut unique

Un statut unique est ambigu : une capacité peut être partiellement implémentée, expérimentale, désactivée par défaut **et** non évaluée avec des modèles réels. Chaque capacité est décrite sur des **dimensions indépendantes** :

| Dimension | Valeurs indicatives |
|---|---|
| État d'implémentation | absent · partiel · présent · historique |
| État d'activation | non applicable · désactivé par défaut · activé par défaut · à la demande |
| Couverture de tests | aucune · simulée (modèle de substitution) · automatique complète · avec service réel |
| Niveau de validation | non évalué · observé ponctuellement · validé dans un périmètre écrit |
| Niveau de preuve | affirmation · conception · argument architectural · observation expérimentale · démonstration (au sens d'un résultat répliqué dans son périmètre) |
| Périmètre | organisation, plateforme, client, modèle, conditions |
| Limitations | texte libre, obligatoire dès que la validation n'est pas « validé » |

« Expérimental », « partiel » et « non évalué » ne s'excluent pas : ce sont des valeurs de dimensions différentes. « Implémenté » ne signifie pas « testé » ; ce sont deux colonnes. Une cellule non examinée est marquée **NE**. La [matrice provisoire](capabilities-matrix-draft.md) applique ces colonnes ; elle n'est pas exhaustive.

## 4. Page « Capacités et limites » (structure)

1. Ce que MYRMIND fait aujourd'hui : la [matrice provisoire](capabilities-matrix-draft.md) (implémentation · activation · tests · validation · périmètre · limites · source).
2. Ce qu'il ne fait pas (constructeur d'organisations, bac à sable universel, garantie d'économie).
3. Plateformes (Linux + bubblewrap pour les clients ; API : tous systèmes — à vérifier).
4. Sécurité : frontières établies maintenant ; routes ouvertes (#61) ; non évalué.
5. Budgets : limite vérifiée avant chaque activation, dépassement d'un appel possible.
6. Résultats expérimentaux : renvoi, avec la mention « aucun bénéfice démontré ».
7. Moyens d'accès et protocoles, avec niveaux de validation (configuré · implémenté · testé simulé · validé en réel).
8. Limites connues liées aux issues ouvertes (#61, #18, #67).

## 5. Structure future du README

Titre et définition → devise → ce que c'est / ce que ce n'est pas → trois dimensions → démarrage (installation, première mission) → les quatre organisations (schéma + tableau) → capacités et limites (renvoi) → sécurité en bref (sans garantie absolue) → science et résultats (renvoi, avertissement) → documentation (index, lexique, FAQ) → contribuer → licence.

## 6. Avertissement scientifique (proposition, anglais)

> **What MYRMIND is, and what it is not yet shown to be.** MYRMIND is a tool you can use to orchestrate agents powered by language models. Some of its mechanisms are also objects of study: they come from research hypotheses and are evaluated as such.
>
> Some observations and specific results exist, each valid within its stated conditions, including negative ones. What has **not** been demonstrated is a general superiority of any organisation, a systematic improvement in quality, a token saving that holds across contexts, or an efficiency independent of the task and the model. Nothing here should be read as a promise of any of these.
>
> The references cited are a starting point, not an exhaustive review. Where a statement is a design choice, a hypothesis, an internal observation or a behaviour of the software, the documentation says which.

Version française, pour la relecture : MYRMIND est un outil utilisable ; certains de ses mécanismes sont aussi des objets d'étude. Des observations ponctuelles existent, dans leur périmètre, y compris négatives ; ne sont pas démontrées une supériorité générale, une amélioration systématique, une économie de jetons généralisable ni une efficacité indépendante du contexte.

## 7. FAQ (structure d'abord ; réponses après D2–D5)

Qu'est-ce que MYRMIND ? · Pourquoi développer MYRMIND alors que d'autres outils existent ? · MYRMIND est-il meilleur que Ruflo ? (réponse : aucune comparaison de supériorité ; renvoi à la page des projets apparentés) · MYRMIND est-il un framework ? · Peut-on créer sa propre organisation ? (non : quatre organisations ; pas de constructeur) · Plusieurs agents sont-ils toujours préférables ? · HIVE est-il meilleur que TEAM ? · MYRMIND économise-t-il réellement des jetons ? · Pourquoi utiliser parfois un modèle plus performant ? · Pourquoi privilégier certaines opérations déterministes ? · Tous les fournisseurs sont-ils compatibles ? · Que signifie une validation scientifique dans le contexte de MYRMIND ? · Que se passe-t-il lorsqu'une hypothèse est invalidée ? · Faut-il un abonnement ou une clé ? · Quelle organisation choisir ? · Qu'est-ce qu'ADAPTIVE ? · Mes identifiants sont-ils en sécurité ? (réponse bornée par F0, F1 et #61 : voies observées ouvertes dans l'architecture actuelle avec un client de substitution ; prototype de séparation non intégré) · Que signifie le niveau `full` ? · Le budget est-il un plafond ? · Quelles plateformes ? · Où sont mes données ? · Comment reproduire une expérience ?

## 8. Convention graphique

Formes par rôle (jamais la couleur seule) : **agent** = rectangle arrondi bleu ; **modèle / ressource cognitive** = hexagone violet ; **opération cognitive** = ellipse en tirets ; **composant déterministe** = rectangle vert à angles droits ; **tâche / mandat** = feuille à coin plié ; **état partagé** = cylindre gris ; **utilisateur** = rectangle orange avec une tête. Un agent n'est pas un modèle : les deux ont des formes distinctes. Flèche pleine = message ou transmission directe ; **flèche pointillée = coordination indirecte par l'état partagé** ; trait vert épais = règle imposée par le moteur. Légende dans chaque schéma ; l'information ne repose **jamais sur la couleur seule** (forme, trait, libellé) ; contrastes vérifiés en clair et en sombre (`prefers-color-scheme`) ; marquage **courant / conceptuel / futur** ; titre et description accessibles dans le SVG (`<title>`, `<desc>`) ; sources versionnées et **génération reproductible** (`scripts/docs/schemas.mjs`) ; rendu GitHub à vérifier ; schémas d'organisations sans échelle de performance ; courbes théoriques étiquetées « théorique », issues des équations implémentées, sans donnée de performance inventée ; schémas de sécurité limités aux frontières établies, S2b et S2c séparés (prototypes expérimentaux), routes F0 et limites ouvertes visibles.

**Schémas fournis pour valider le style** (générés par `scripts/docs/schemas.mjs`, un seul fichier, deux sorties) :
- [organisations.svg](schemas/organisations.svg) : entrée utilisateur commune aux quatre organisations ; panneaux 2×2 pour rester lisibles à largeur réduite ; formes distinctes pour agent, composant déterministe, opération cognitive, tâche/mandat, état partagé, utilisateur ; **HIVE** avec deux flèches par agent (perception de l'état, puis action qui le modifie) et signaux présentés comme non-messages ; **TEAM** avec échanges dans les deux sens et attribution, arbitrage, état partagé et vérification distingués ; **DELEGATION** avec mandats, sous-agents, dépendance facultative, intégration, indépendance *organisationnelle* et non sécuritaire, délégation facultative ; **SOLO** avec vérifications déterministes « si définies » et revue cognitive « si demandée », sans sous-agent ; nombres d'agents illustratifs (DELEGATION : au plus quatre, d'après les règles du moteur) ; bandeau du moteur partageant les responsabilités : règles d'admissibilité, régulation des ressources, mécanismes déterministes, preuves, journal, dimensionnement de la population HIVE ; les agents choisissent leur action dans ce cadre.
- [agent-model-provider.svg](schemas/agent-model-provider.svg) : un agent n'est pas un modèle ; l'activation mobilise une ressource cognitive (modèle atteint par un moyen d'accès d'un fournisseur) ; le moteur réserve le budget avant l'appel et règle après.
Vérifications faites : rendu clair (PNG), thème sombre par `prefers-color-scheme` (feuille de style, rendu GitHub à confirmer à la fusion), rendu à 450 px, texte alternatif `<title>`/`<desc>`, régénération identique. Les 10 autres schémas visés restent à produire après validation du style ; les schémas conservent le statut **provisoire**.

## 9. Contrôles documentaires (préparation, rien d'implémenté)

Déterministes, sans modèle : (1) versions citées, seulement pour les pages qui se disent « courantes » ; (2) paramètres et états cités, **sensibles au statut** (non rejetés dans l'historique, les propositions et les exemples de migration) ; (3) bibliographie : clés, champs requis, identifiants, références manquantes, doublons — sans prétendre que la source soutient l'affirmation ; (4) schémas : sources présentes, SVG valides, génération reproductible, liens, légende, texte alternatif ; (5) liens relatifs (existant : `test-docs.mjs`). Infrastructure proportionnée : extension de `test-docs.mjs`, pas de nouvel outil.

## 10. Politique de langue (validée)

Anglais pour README, README de l'extension, FAQ, guide, lexique, documentation scientifique et technique courantes ; français conservé pour fondateurs, journaux, protocoles et bilans existants, décisions historiques ; résumés anglais des documents français cités ; pas de traduction mécanique des ~108 000 mots ; pas deux jeux complets.
