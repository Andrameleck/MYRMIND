# Mesure de la latence du panneau (#113, axe 2) — 26 décembre 2026

Diagnostic seul : aucune correction n'est faite ici. Outil : `scripts/visual-harness/latency.mjs` (vrai code du panneau, vrai processus moteur, fournisseur factice, données jetables, aucun appel réel). Machine : Intel Core Ultra 7 165H, 22 cœurs logiques, Node 22.22.1, charge machine faible pendant la mesure. 5 répétitions par action (la première est dite « à froid »).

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
