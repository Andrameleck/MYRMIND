# Bilan de la phase 5 : stratégie HIVE

16 décembre 2026. Agents fictifs seulement. Les quatre modes utilisables n'ont pas changé.

## Fait

| Exigence | Réalisation |
|---|---|
| Ni reine ni orchestrateur | chaque agent choisit seul ; le moteur arbitre les baux |
| Un agent au départ, population élastique | homéostasie avec hystérésis, plafond 8 |
| Profils | cinq profils (seuils, poids, température), sans adaptation |
| Phéromones | neuf canaux, dépôts sur événements, évaporation, planchers d'après l'état |
| Seuils et choix | `S²/(S²+θ²)`, utilité, softmax à T = 0,3, repos possible |
| Tâches autonomes | un agent propose les sous-problèmes qu'il découvre |
| Dormance | agents endormis et réveillés, identité conservée |
| Aide et communication | demande après un refus, réponse comme action choisie |
| Fin | vérification finale de l'objectif ; succès seulement sans tâche ouverte et critères prouvés |

## Tests

45 sur 45 (`test-core`, `test-sim`, `test-knowledge`, `test-hive-core`), types vérifiés. La tâche CI n'a jamais tourné.

## Ce que montre le simulateur (30 graines par forme)

Succès identiques pour les quatre modes. Avec la messagerie, **HIVE coûte environ 8 à 18 % de plus** : les réponses aux demandes d'aide ont un effet supposé nul. Sans messagerie, les coûts sont égaux. Sur un problème séquentiel, HIVE est plus lent (33,5 min logiques contre 19,7) : le repos, l'évaluation toutes les 30 s et le réveil des agents. **Ces écarts viennent des hypothèses et de réglages non calibrés ; ils ne disent rien sur de vrais modèles.**

## Limites

- Diffusion, adaptation des seuils, génome social, coalitions et forums : absents.
- L'action « consolider » est choisie et payée mais ne produit rien encore.
- Signaux sur les tâches seulement ; rien sur les fils, assertions ou artefacts.
- Le coût est le même pour toutes les actions candidates : il ne fait que favoriser ou non le repos. Le terme de redondance n'est porté que par le canal d'activité.
- La charge `L/C` du document n'est pas estimée : le travail indépendant en tient lieu.
- La forme `evolving` ajoute des notes fausses à des tâches découvertes ; aucun fichier ne change en cours de route.
- Toutes les valeurs sont celles du document ou de départ, non calibrées.

## Divergences avec le PDF HIVE

| N° | PDF | Réalisé |
|---|---|---|
| 1 | p.8 : diffusion sur le graphe | désactivée |
| 2 | p.10 : tirage de réceptivité puis sélection d'un profil libre | chaque agent éveillé tire pour lui ; l'homéostasie ne choisit un profil qu'à la création ou au réveil |
| 3 | p.12 : seuils adaptatifs | fixes |
| 4 | p.17 : adresse par compétence | message à un pair désigné par le moteur (le premier éveillé) |
| 5 | p.22 : attente de réponse non bloquante | respectée ; l'aide peut arriver après la reprise |
