# Mesure de la latence du panneau (#113, axe 2) — 26 décembre 2026

Diagnostic (puis, section « Après la tranche 2 », mesure de la correction 0.6.7). Outil : `scripts/visual-harness/latency.mjs` (vrai code du panneau, vrai processus moteur, fournisseur factice, données jetables, aucun appel réel). Machine : Intel Core Ultra 7 165H, 22 cœurs logiques, Node 22.22.1, charge machine faible pendant la mesure. 5 répétitions par action (la première est dite « à froid »).

## Référence
- `node -e 0` : 127 ms. Une requête moteur isolée (`config.get`) : 277 ms. Chaque appel au moteur est un **processus Node distinct**.

## Résultats (du message posté par la page jusqu'au premier état renvoyé)
| Action | Froid | Chaud (médiane) | Processus moteur |
|---|---|---|---|
| Option (`lean`), conversation de 1 mission | 2,87 s | 2,93 s | 10 |
| Niveau de permission, conversation de 1 mission | 2,89 s | 2,87 s | 10 |
| Option (`lean`), conversation de 2 missions | 3,00 s | 3,04 s | 11 |
| Niveau de permission, conversation de 2 missions | 3,02 s | 2,99 s | 11 |
| Suppression d'une conversation (première) | 4,90 s | — | 17 |

Le froid et le chaud sont identiques : il n'y a pas de cache à amortir, le coût est structurel. Chaque mission de la conversation affichée ajoute un processus (`show`, ~0,33 s, lancés ensemble).

## Où va le temps (séquence d'une option, durées de processus mesurées)
1. `config.get` (0,42 s) puis `config.save` (0,57 s) : **séquentiels**, 1,0 s.
2. Pendant ce temps, la page demande aussi `storage` (0,7–1,0 s) et `models.list` (0,6–0,9 s) : deux appels déclenchés par l'état précédent, sans rapport avec l'option changée.
3. Reconstruction complète de l'état : `config.get` (0,53), puis `storage`, `conversations.list`, `presets`, `skills.list` (0,3–0,55 chacun), puis un `show` par mission : environ 1,5 s en plus.
4. Les processus se gênent entre eux : un `config.get` coûte 277 ms seul et 420–550 ms quand plusieurs tournent ensemble.

La suppression d'une conversation fait en plus : un `storage` d'abord (la boîte de confirmation d'abord, puis) `conversations.forget` (0,7 s), `storage` (1,0 s) et deux reconstructions complètes d'état (la seconde commence à +3,5 s) : 17 processus.

## Lecture
- La lenteur ressentie (plusieurs secondes) est reproduite : ~3 s pour une option, ~5 s pour une suppression, avec un moteur local et sans fournisseur. Sur une machine distante (SSH) ou plus chargée, chaque processus coûte davantage.
- Ce n'est pas le rendu de la page ni l'interface : c'est le nombre de processus moteur sur le chemin de chaque action (10 à 17), dont une partie est **redondante** (état reconstruit en entier pour un seul réglage ; `config.get` répété ; `storage` demandé plusieurs fois ; `models.list` relancé sans rapport avec l'action).
- Pistes de correction (non faites, à décider séparément) : réponse locale immédiate de l'interface avant la confirmation du moteur ; ne reconstruire que la partie modifiée ; supprimer les appels redondants ; un moteur persistant (un seul processus) à la place d'un processus par appel — ce dernier point touche l'architecture du moteur et exige une note préalable.

## Limites
Fournisseur factice ; conversations de 1 et 2 missions seulement (pas de grosses conversations) ; machine locale en SSH non mesurée ; les 25,4 s de la reprise de mission ne sont pas expliqués par ces chiffres et restent à instrumenter (moteur de reprise, pas panneau).

## Après la tranche 2 (0.6.7), mêmes mesures
| Action | Avant (premier retour visible) | Après | Processus moteur avant → après |
|---|---|---|---|
| Option (`lean`) / niveau inchangé, 1 mission | 2,87 s | **0,57 s** (confirmation moteur ~1,4 s) | 10 → 3 |
| Option, 2 missions | 3,00 s | **0,58 s** | 11 → 3 |
| Suppression d'une conversation | 4,90 s | **0,16 s** (carte retirée) ; reconstruction ~2,1 s | 17 → 6 |

Changements : option affichée tout de suite (sauf niveau de permission, affiché une fois enregistré) ; reconstruction partielle de l'état après un réglage ; mise en cache des appels qui changent rarement (présélections, compétences, emplacement et état du stockage) ; suppression sans instantané complet ; un réglage n'efface plus les catalogues de modèles.

Reste (non fait) : la confirmation d'une option coûte encore 3 processus en série (`config.get`, `config.save`, `config.get`), ~1,4 s ; l'ouverture d'une conversation (~2,5 s) et la reprise de mission (25,4 s) ; un moteur persistant (un processus pour tous les appels) supprimerait l'essentiel, mais touche l'architecture du moteur et exige une note préalable.

## Ouverture et reprise (0.6.12, #113)
Outil : `node scripts/visual-harness/resume-latency.mjs --reps 6` (vrai panneau, vraie page, vrai moteur, fournisseur factice, HIVE, données jetables, machine locale). Six répétitions, avant puis après, mêmes conditions.

| Mesure | Avant | Après |
|---|---|---|
| Ouvrir la conversation à 2 missions (première ouverture) | 2,20–2,28 s | 1,83–1,95 s |
| Ouvrir la conversation à 1 mission | 1,30–1,43 s | 0,93–1,01 s |
| Clic « Resume » → lancement du moteur | 2,57–2,64 s (5 processus en série) | 1,26–1,30 s (1 puis 2 en parallèle) |
| Lancement → première requête au fournisseur | 0,54–0,60 s | 0,52–0,57 s |
| **Clic → première requête** | **3,12–3,25 s** | **1,78–1,85 s** |

Changements : les missions d'une conversation sont lues en un seul processus (`conversations.shown`) au lieu de 1 + N ; le stockage est vérifié en un appel (`storage`/`ready`) au lieu de `status` puis `ensure` ; consentement et configuration sont demandés ensemble. Une tentative intermédiaire (rafraîchir la vue dès le démarrage du premier agent) retardait la première requête de 0,5 à 1,1 s par concurrence avec le moteur : elle a été retirée.

**Attente propre à HIVE, non modifiée.** Deux répétitions (une avant, une après, hors des tableaux) ont donné environ 20 s entre lancement et première requête, la requête partant juste après une frontière d'évaluation de 30 s : quand aucun agent ne tire d'action, le moteur attend l'évaluation suivante. C'est la politique stochastique de HIVE. Les 25,4 s observées dans VS Code sont compatibles avec cette attente, sans que cela soit démontré.

Reste : chaque appel du panneau lance un processus (~0,4–0,7 s).

### Mesure dans VS Code réel (0.6.12, 31/12/2026)
Une reprise, hôte de développement sur poste distant, fournisseur factice, données jetables, HIVE. Instants relevés par des traces dans les processus du moteur ; le clic est approché par le démarrage du premier processus qu'il provoque.

| Mesure | Durée |
|---|---|
| Clic → lancement du moteur | 1,2 s |
| Lancement → première requête au fournisseur | 16,1 s |
| **Clic → première requête** | **17,3 s** |

**Reliquat expliqué.** HIVE découpe le temps en tranches fixes de 30 s de l'horloge (`Math.floor(now / 30000)`, `strategies/hive/index.mjs`) et les tirages dépendent de la tranche. La première requête est partie 0,1 s après une frontière : quand personne n'agit dans la tranche en cours, la mission attend la suivante, soit 0 à 30 s par tranche vide selon l'instant du clic. La partie préparation (1,2 s) concorde avec le harnais. Les 25,4 s observées auparavant entrent dans cet intervalle ; leur cause exacte n'a pas été tracée. La politique n'est pas modifiée. Une seule mesure : ce n'est pas une distribution.

