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

## 3. Conventions de statut (capacités)

| Statut | Sens | Exigence |
|---|---|---|
| **Implémenté** | présent dans le code et couvert par un test | renvoi test |
| **Implémenté, non validé en réel** | testé avec simulation, jamais avec le service réel | dire lequel |
| **Expérimental** | disponible, sans bénéfice démontré | résultats ou « aucun » |
| **Partiel** | une partie du périmètre | périmètre écrit |
| **Non implémenté** | proposé | jamais décrit au présent |
| **Non évalué** | comportement non établi | jamais traité comme sûr |
| **Historique** | décrit l'état d'une version passée | version et date |

## 4. Page « Capacités et limites » (structure)

1. Ce que MYRMIND fait aujourd'hui (tableau : capacité · statut · version · source).
2. Ce qu'il ne fait pas (constructeur d'organisations, bac à sable universel, garantie d'économie).
3. Plateformes (Linux + bubblewrap pour les clients ; API : tous systèmes — à vérifier).
4. Sécurité : frontières établies maintenant ; routes ouvertes (#61) ; non évalué.
5. Budgets : limite vérifiée avant chaque activation, dépassement d'un appel possible.
6. Résultats expérimentaux : renvoi, avec la mention « aucun bénéfice démontré ».
7. Moyens d'accès et protocoles, avec niveaux de validation (configuré · implémenté · testé simulé · validé en réel).
8. Limites connues liées aux issues ouvertes (#61, #18, #67).

## 5. Structure future du README

Titre et définition → devise → ce que c'est / ce que ce n'est pas → trois dimensions → démarrage (installation, première mission) → les quatre organisations (schéma + tableau) → capacités et limites (renvoi) → sécurité en bref (sans garantie absolue) → science et résultats (renvoi, avertissement) → documentation (index, lexique, FAQ) → contribuer → licence.

## 6. Avertissement scientifique (proposition)

> MYRMIND est un outil d'étude autant que d'usage. Les organisations qu'il propose résultent d'hypothèses de recherche ; aucune n'a démontré un avantage de qualité ou de jetons. Les résultats expérimentaux publiés sont limités à leurs conditions, y compris les résultats négatifs ; ils ne valent pas au-delà. Les références citées sont un point de départ, non une revue exhaustive.

## 7. FAQ (structure d'abord)

Qu'est-ce que MYRMIND ? · En quoi diffère-t-il d'un autre outil multi-agents ? (sans affirmation de supériorité ni d'absence de fonctionnalité chez un tiers) · Faut-il un abonnement ou une clé ? · Quelle organisation choisir ? · Qu'est-ce qu'ADAPTIVE ? · Mes identifiants sont-ils en sécurité ? (réponse bornée par #61) · Que signifie le niveau `full` ? · Le budget est-il un plafond ? · Quelles plateformes ? · Où sont mes données ? · Comment reproduire une expérience ?

## 8. Convention graphique

Formes par rôle : modèle = rectangle arrondi bleu ; programme ou fichier = rectangle vert ; utilisateur = orange ; état partagé = gris. Flèche pleine = message ou transmission directe ; **flèche pointillée = coordination indirecte par l'état partagé** ; trait vert épais = règle imposée par le moteur. Légende dans chaque schéma ; l'information ne repose **jamais sur la couleur seule** (forme, trait, libellé) ; contrastes vérifiés en clair et en sombre (`prefers-color-scheme`) ; marquage **courant / conceptuel / futur** ; titre et description accessibles dans le SVG (`<title>`, `<desc>`) ; sources versionnées et **génération reproductible** (`scripts/docs/schemas.mjs`) ; rendu GitHub à vérifier ; schémas d'organisations sans échelle de performance ; courbes théoriques étiquetées « théorique », issues des équations implémentées, sans donnée de performance inventée ; schémas de sécurité limités aux frontières établies, S2b et S2c séparés (prototypes expérimentaux), routes F0 et limites ouvertes visibles.

**Premier schéma fourni pour valider le style** : [organisations.svg](schemas/organisations.svg) (HIVE sans reine, coordination indirecte ; TEAM avec hiérarchie et échanges ; DELEGATION avec mandats et sous-agents indépendants ; SOLO avec vérification, sans sous-agent inventé ; moteur commun en bandeau). Les 11 autres schémas visés restent à produire après validation du style.

## 9. Contrôles documentaires (préparation, rien d'implémenté)

Déterministes, sans modèle : (1) versions citées, seulement pour les pages qui se disent « courantes » ; (2) paramètres et états cités, **sensibles au statut** (non rejetés dans l'historique, les propositions et les exemples de migration) ; (3) bibliographie : clés, champs requis, identifiants, références manquantes, doublons — sans prétendre que la source soutient l'affirmation ; (4) schémas : sources présentes, SVG valides, génération reproductible, liens, légende, texte alternatif ; (5) liens relatifs (existant : `test-docs.mjs`). Infrastructure proportionnée : extension de `test-docs.mjs`, pas de nouvel outil.

## 10. Politique de langue (validée)

Anglais pour README, README de l'extension, FAQ, guide, lexique, documentation scientifique et technique courantes ; français conservé pour fondateurs, journaux, protocoles et bilans existants, décisions historiques ; résumés anglais des documents français cités ; pas de traduction mécanique des ~108 000 mots ; pas deux jeux complets.
