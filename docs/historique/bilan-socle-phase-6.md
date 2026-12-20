# Bilan de la phase 6 : stratégie TEAM

16 décembre 2026. Agents fictifs seulement. Les quatre modes utilisables n'ont pas changé.

## Fait

| Exigence | Réalisation |
|---|---|
| Orchestrateur comme autorité | lui seul crée les postes et les tâches, attribue, transfère, arbitre |
| Postes et agents à la demande | départ avec l'orchestrateur seul ; au plus 4 membres actifs |
| Mandats, compétences, priorités | profil par poste, mandat versionné, périmètre de fichiers vérifié par le moteur |
| Recouvrement partiel | chaque poste couvre son domaine et un domaine voisin |
| Critères divergents | quatre tempéraments (scientifique, développeur, optimiseur, qualité) |
| Attribution | éligibilité imposée par le moteur, score indicatif |
| Communication directe | demandes d'aide et relectures entre membres, sans passer par l'orchestrateur |
| Objections et débats | proposition, contestation, puis arbitrage avec les poids du projet ; désaccord conservé |
| Assistance, transfert | demande après un refus ; transfert après deux |
| Réaffectation, recrutement | une équipe pleine sans compétence libère un poste inoccupé et crée le bon |
| Wiki commun | contexte automatique ; les décisions y sont écrites avec leur désaccord |

TEAM diffère de DELEGATION : membres persistants, mandats, échanges entre pairs, débats arbitrés et réorganisation.

## Tests

51 sur 51 (`test-core`, `test-sim`, `test-knowledge`, `test-hive-core`, `test-team-core`), types vérifiés. `test-solo`, `test-hive` et `test-limits` des modes existants passent. Sur 200 exécutions de TEAM, les seuls refus du moteur sont ceux du budget. La tâche CI n'a jamais tourné.

## Ce que montre le simulateur (30 graines par forme)

Le taux de succès est le même pour les quatre modes dans chaque forme.

| Forme | Coût pondéré DELEGATION | TEAM | HIVE |
|---|---|---|---|
| mixte | 186 524 | 218 353 | 218 088 |
| interdisciplinaire | 186 524 | 269 657 | 217 736 |
| séquentielle | 157 476 | 183 729 | 169 758 |

TEAM coûte environ 17 % de plus que DELEGATION, et environ 45 % de plus quand il débat. Les demandes d'aide et les débats sont payés et leur effet est supposé nul (`helpGain`, `debateGain`). Sans messagerie ni débat, les coûts de TEAM et de DELEGATION sont égaux sur les graines essayées. **Ces écarts viennent des hypothèses ; ils ne disent rien sur de vrais modèles.**

## Limites

- Les postes sortent d'un gabarit : un domaine, un voisin, un tempérament à tour de rôle.
- Un débat n'a lieu que sur une tâche déclarée à arbitrage par le scénario ; rien ne le détecte.
- L'arbitrage est un calcul avec les poids du projet, sans appel de modèle ni recours à l'utilisateur.
- Du mandat, seul le périmètre de fichiers est imposé (plus l'interdiction de se relire). Droits, interdictions et budget par mandat ne le sont pas.
- Le renforcement d'un membre (le former à un domaine) n'est pas réalisé : on réaffecte ou on recrute.
- Le relecteur est le membre libre le plus compétent, sans seuil d'éligibilité.
- Le message qui suit un appel (proposition, contestation) est gardé en mémoire : après un redémarrage, il est perdu et l'appel est refait.
- L'escalade vers l'utilisateur n'est qu'un message ; personne n'y répond en simulation.
- DELEGATION a changé dans le simulateur : la planification de son orchestrateur est maintenant enregistrée, au même tarif que celle de TEAM (0 par défaut). Elle compte dans le nombre d'activations.

## Divergences avec le PDF TEAM

| N° | PDF | Réalisé |
|---|---|---|
| 1 | score d'attribution avec coût et risque | compétence, expérience, charge, risque ; le coût n'entre pas |
| 2 | renforcer, réaffecter ou recruter selon leur valeur | réaffecter, sinon recruter ; pas de comparaison chiffrée |
| 3 | arbitrage par l'orchestrateur | règle de calcul appliquée en son nom |
| 4 | mandats complets | périmètre de fichiers seulement |
| 5 | coalitions, mentorat | absents |
