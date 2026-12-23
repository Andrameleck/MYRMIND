# Capacités, outils natifs et opérations du moteur

Origine : le palier 0 de MYRMIND-BENCH (18 décembre 2026) a montré que DÉLÉGATION, ÉQUIPE et RUCHE s'arrêtaient après leur premier appel en modalité gérée. Analyse complète dans `docs/analyse-palier0.md`.

## Cinq notions séparées
| Notion | Question | Où |
|---|---|---|
| Capacités intrinsèques du modèle | Que sait faire le modèle seul ? (`code`) | registre des modèles (`capabilities`) |
| Outils natifs du fournisseur | Le client apporte-t-il ses propres outils (shell, recherche) dans le bac à sable ? | capacité `tools`, hors modalité gérée seulement |
| Opérations du moteur | Que fait MYRMIND **pour** l'agent, quel que soit le fournisseur ? | `core/operations.mjs`, champ `operations` de la ressource |
| Permissions effectives | Qu'a le droit de toucher cet agent, cette tâche ? | `rights`, jeu de fichiers (`writeSet`), périmètre de lecture, bac à sable : bornent toute opération |
| Modalité | Laquelle de ces choses un appel a-t-il réellement ? | `managed`, `hybrid`, `native` |

Une tâche déclare les **opérations** dont elle a besoin (`requirements.operations`). Elle ne réclame un outil natif (`capabilities: ['tools']`) que pour ce que seul le client fait (`search`, `shell`).

## Matrice de compatibilité
`E` = faite par le moteur ; `N` = outil natif du client, dans la copie privée et le bac à sable ; `—` = non offerte dans cette modalité.

| Opération | Gérée | Hybride | Native | Remarque |
|---|---|---|---|---|
| Lecture de fichiers (`read`) | E | N | N | gérée : les fichiers que l'agent nomme lui sont donnés, dans le périmètre de lecture |
| Modification de fichiers (`write`) | E | E | E | toujours dans le jeu de fichiers de la tâche |
| Recherche dans le projet (`search`) | — | N | N | en gérée, l'agent lit la liste des fichiers et nomme ce qu'il veut |
| Exécution de tests (`check`) | E | E (+N) | E (+N) | une commande proposée par l'agent, lancée par le moteur sur une copie, sans réseau |
| Exécution de commandes (`shell`) | — | N | N | bac à sable, sans réseau |
| Accès réseau (`network`) | — | — | — | jamais offert comme capacité à l'outil : l'enceinte n'a pas d'accès direct au réseau externe ; seul subsiste le canal autorisé vers le fournisseur de l'abonnement, par lequel des données peuvent encore transiter |
| Lecture de connaissances (`knowledge.read`) | E | E | E | le wiki est mis dans le contexte par le moteur |
| Écriture de connaissances (`knowledge.write`) | E | E | E | affirmations et leçons posées par le moteur |
| Outils externes (`external`) | — | — | — | jamais offert |

Aucune exigence n'est supprimée pour rendre une tâche admissible : un besoin qu'aucune configuration n'offre reste dans la tâche et la rend **impossible à placer**.

## Tâche impossible à placer
Quand une tâche prête ne peut être faite par aucune configuration déclarée (`task.unplaceable`) : le moteur journalise **une fois** la tâche, ses exigences et le motif de rejet de chaque ressource ; la tâche passe en attente (la mission se ferme `BLOCKED` si rien d'autre n'avance) ; aucun appel supplémentaire n'est dépensé ; aucun droit n'est élargi ; le routage fixe est respecté (pas de repli). La reformulation ou la découpe d'une telle tâche reste à décider par une personne ou par un nouveau plan.

## Le planificateur
Le plan ne demande plus « a-t-il besoin d'outils ? ». Il reçoit la liste des opérations offertes et non offertes dans sa configuration, et déclare `needs` (vide dans la plupart des cas). L'ancien drapeau `tools` est accepté et lu pour ce qu'il voulait dire : regarder et lancer une vérification, c'est-à-dire `read` et `check`, que le moteur fait.

## Livraison, validation interne, évaluation externe, acceptation
- **Livraison** : le travail est écrit dans le projet.
- **Validation interne** : le moteur a lancé la commande de vérification proposée par l'agent, sur une copie, et en garde le résultat **structuré** dans le résultat de la tâche (`checks`: commande, réussite, code de sortie). `delivery.internalValidation` vaut `passed` seulement si une vérification lancée par le moteur a réussi, `failed` si elle a été lancée sans réussir, `none` sinon : des fichiers ou des tests écrits par un agent, ou un avis imitant celui du moteur dans son texte, ne comptent pas (0.3.70, après le palier 0 bis). Ce statut est distinct de l'acceptation : dans le palier 0 bis, des tâches ont été acceptées sur le jugement d'un agent alors que la vérification exécutée par le moteur avait réussi à côté, sans que l'une fonde l'autre. Aucune affirmation de connaissance n'est tirée de la vérification (limite connue).
- **Évaluation externe** : jamais faite par le moteur (un banc, un relecteur).
- **Acceptation** : une personne (ou une revue autorisée). Une tâche livrée et validée en interne qui attend la personne (`WAITING_USER`) n'est pas un travail inachevé ; `describe()` expose ces quatre étages par tâche (`delivery`). Aucun champ « commande de test » n'est réintroduit dans l'interface.
