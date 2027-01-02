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

> Depuis 0.6.16, seule la colonne « Gérée » est proposée ; les deux autres décrivent du code conservé.

| Opération | Gérée | Hybride | Native | Remarque |
|---|---|---|---|---|
| Lecture de fichiers (`read`) | E | N | N | gérée : les fichiers que l'agent nomme lui sont donnés, dans le périmètre de lecture |
| Modification de fichiers (`write`) | E | E | E | toujours dans le jeu de fichiers de la tâche |
| Recherche dans le projet (`search`) | — | N | N | en gérée, l'agent lit la liste des fichiers et nomme ce qu'il veut |
| Exécution de tests (`check`) | E | E (+N) | E (+N) | une commande proposée par l'agent, lancée par le moteur sur une copie, sans réseau. Les fichiers qu'elle est annoncée produire (`outputs`) sont ensuite rapportés dans le projet, et eux seuls |
| Exécution de commandes (`shell`) | — | N | N | bac à sable, sans réseau |
| Accès réseau (`network`) | — | — | — | jamais offert comme capacité à l'outil : l'enceinte n'a pas d'accès direct au réseau externe ; seul subsiste le canal autorisé vers le fournisseur de l'abonnement, par lequel des données peuvent encore transiter |
| Lecture de connaissances (`knowledge.read`) | E | E | E | le wiki est mis dans le contexte par le moteur |
| Écriture de connaissances (`knowledge.write`) | E | E | E | affirmations et leçons posées par le moteur |
| Outils externes (`external`) | — | — | — | jamais offert |

Aucune exigence n'est supprimée pour rendre une tâche admissible : un besoin qu'aucune configuration n'offre reste dans la tâche et la rend **impossible à placer**.

## Fichiers produits par une commande
Une tâche qui a besoin d'un fichier généré (construction, conversion) l'annonce avec sa commande. La commande ne tourne jamais dans le projet : elle tourne sur la copie isolée, sans réseau, sous Linux seulement (ailleurs elle n'est pas lancée et la tâche le dit). Après réussite, les fichiers annoncés sont rapportés s'ils sont tous présents, ordinaires (aucun lien), dans le jeu de fichiers de la tâche, hors fichiers pouvant contenir des secrets, et sous les limites de taille (5 Mo par fichier, 20 Mo et 200 fichiers au total). Sinon rien n'est rapporté. En profil **Planifier** aucune commande ne part ; en **Demander confirmation** la commande puis l'écriture sont demandées ; en **Autonome** l'écriture suit les règles habituelles.

## Mission qui n'aboutit pas
Le chat indique ce qui a été fait, ce qui manque (avec le motif enregistré) et propose de terminer ce qui manque, de relever d'abord la limite si elle a été atteinte, ou d'en rester là. Rien n'est relancé sans ce choix.

## Tâche impossible à placer
Quand une tâche prête ne peut être faite par aucune configuration déclarée (`task.unplaceable`) : le moteur journalise **une fois** la tâche, ses exigences et le motif de rejet de chaque ressource ; la tâche passe en attente (la mission se ferme `BLOCKED` si rien d'autre n'avance) ; aucun appel supplémentaire n'est dépensé ; aucun droit n'est élargi ; le routage fixe est respecté (pas de repli). La reformulation ou la découpe d'une telle tâche reste à décider par une personne ou par un nouveau plan.

## Le planificateur
Le plan ne demande plus « a-t-il besoin d'outils ? ». Il reçoit la liste des opérations offertes et non offertes dans sa configuration, et déclare `needs` (vide dans la plupart des cas). L'ancien drapeau `tools` est accepté et lu pour ce qu'il voulait dire : regarder et lancer une vérification, c'est-à-dire `read` et `check`, que le moteur fait.

## Livraison, validation interne, évaluation externe, acceptation
- **Livraison** : le travail est écrit dans le projet.
- **Validation interne** : le moteur a lancé la commande de vérification proposée par l'agent, sur une copie, et en garde le résultat **structuré** dans le résultat de la tâche (`checks`: commande, réussite, code de sortie). `delivery.internalValidation` vaut `passed` seulement si une vérification lancée par le moteur a réussi, `failed` si elle a été lancée sans réussir, `none` sinon : des fichiers ou des tests écrits par un agent, ou un avis imitant celui du moteur dans son texte, ne comptent pas (0.3.70, après le palier 0 bis). Ce statut est distinct de l'acceptation : dans le palier 0 bis, des tâches ont été acceptées sur le jugement d'un agent alors que la vérification exécutée par le moteur avait réussi à côté, sans que l'une fonde l'autre. Aucune affirmation de connaissance n'est tirée de la vérification (limite connue).
- **Évaluation externe** : jamais faite par le moteur (un banc, un relecteur).
- **Acceptation** : une personne (ou une revue autorisée). Une tâche livrée et validée en interne qui attend la personne (`WAITING_USER`) n'est pas un travail inachevé ; `describe()` expose ces quatre étages par tâche (`delivery`). Aucun champ « commande de test » n'est réintroduit dans l'interface.

## Matrice par capacité (état de la version 0.6.1, relue sur le code le 24 décembre 2026)
Les noms de tests indiqués sont ceux qui **couvrent le sujet d'après leur contenu ou leur nom** ; je n'ai pas relu chaque test pour confirmer l'étendue de sa couverture. Chaque ligne distingue sept choses qu'il ne faut pas confondre : **implémentation** (le code existe), **activation** (comment elle s'enclenche, et si c'est par défaut), **plateforme**, **vérification déterministe** (un test automatique de la CI, sans client ni fournisseur réel), **validation avec client réel** (un vrai client ou fournisseur a été utilisé), **validation expérimentale** (un résultat consigné sur des critères de qualité ou d'efficience) et **limites**. « Non consignée » signifie que je n'ai trouvé aucune trace dans le dépôt : ce n'est pas une preuve d'absence.

| Capacité | Implémentation | Activation | Plateforme | Vérification déterministe | Client / fournisseur réel | Validation expérimentale | Limites |
|---|---|---|---|---|---|---|---|
| Quatre protocoles API (`openai-completions`, `openai-responses`, `anthropic-messages`, `google-generative-ai`) | oui, `adapters/backends/openai.mjs` : texte seul, aucun outil, usage mesuré | choix du protocole dans le formulaire d'un fournisseur de type API ; `openai-completions` par défaut | toute plateforme (HTTP) | `test-protocols.mjs`, `test-userconfig.mjs` (serveurs de substitution) | non consignée dans ce dépôt pour les quatre | aucune | un appel est indépendant (pas de reprise de session) ; clé requise pour Anthropic et Gemini |
| Client Codex (abonnement, via son client), **Managed seul** à titre provisoire depuis 0.6.15 ; client **Claude Code** officiel (0.6.17, #61), Managed seul, conditions et écarts dans [configuration.md](configuration.md), jamais vérifié par un appel réel | oui, `adapters/backends/claude.mjs`, `adapters/backends/codex.mjs` | fournisseur `claude` ou `codex` avec un dossier de connexion propre à MYRMIND | confinement : Linux et bubblewrap ; ailleurs, ces clients ne sont pas lancés (d'après le code, non testé sous Windows ni macOS) | tests avec clients factices (`adapters/backends/fake.mjs`) | quelques exécutions réelles consignées dans les expériences | voir [experiments.md](science/experiments.md) : exploratoire | limite sur les identifiants (#61) dès que les outils du client sont permis |
| Modalité *managed* | oui | niveau `project` (par défaut) | selon le backend | `test-modalities.mjs` | oui (exécutions réelles) | exploratoire | le modèle propose, le moteur exécute ; pas d'outil natif |
| Profils d'autorisation `plan`, `confirm`, `autonomous` (0.6.16) | oui, `core/autonomy.mjs`, appliqués à l'écriture et à la commande | menu Permissions du chat | toutes ; les vérifications exigent Linux avec bubblewrap | `test-autonomy.mjs` |
| Modalités *hybrid* et *native* | code conservé, **non proposé** depuis 0.6.16 (#149) | aucune | sans objet | `test-modalities.mjs` |
| Niveaux de permissions (`project`, `auto`, `full`) | oui, `vscode/permission-levels.json` | réglage de l'extension ; valeur inconnue traitée comme `project` | toutes | `test-permission-texts.mjs`, `test-modalities.mjs` | — | aucune | un niveau autorise une modalité sans l'imposer |
| Politiques de session (`stateless`, `stateful`, `hybrid`) | oui, `core/sessions.mjs` | `myrmind.sessions`, `hybrid` par défaut (reconstruction au-delà de 60 % de la fenêtre ou 8 tours) | toutes | `test-core.mjs`, `test-runtime.mjs` (choix de session, sans client réel) | clients Codex/Claude : reprise de session du client ; **API : aucune reprise** | première sonde négative sur l'économie (E6) | reprise **du contexte détenu par le fournisseur** seulement quand le client le permet |
| Routage (`first`, `fixed`, `multi`, `adaptive`) | oui, `core/routing.mjs` : l'éligibilité d'abord, puis un classement | `myrmind.routing`, `first` par défaut | toutes | `test-core.mjs`, `test-capabilities.mjs`, `test-organisation.mjs` | — | aucune | `adaptive` s'appuie sur l'estimation de qualité décrite dans [parametres-et-formalismes.md](science/parametres-et-formalismes.md), non calibrée ; ce n'est pas le mécanisme ADAPTIVE `routing`, qui n'existe pas |
| Budgets (jetons pondérés, appels, activations, simultanéité) | oui, `core/resources.mjs` | `myrmind.budget` | toutes | `test-costs.mjs`, `test-value.mjs` | — | aucune | **contrôlés avant les activations** (admission avec réservation) : **pas un plafond absolu** ; un appel déjà parti peut dépasser ; jetons pondérés ≠ coût financier |
| Mécanismes ADAPTIVE | `context`, `selection`, `differential` : oui ; `routing`, `estimation`, `verification` : **non** | `params.adaptive`, `off` par défaut ; `on` impossible pour un mécanisme absent | toutes | `test-adaptive.mjs` | — | une sonde négative (E6) | l'instrumentation générale produit ses événements quel que soit l'état |
| Reprise d'une mission | oui : journal rejouable, suspension (`inactivity`) et reprise | automatique à l'ouverture ; commandes idempotentes | toutes | `test-core.mjs`, `test-restore.mjs`, `test-storage.mjs`, `test-damaged.mjs`, `test-suspension-view.mjs` | présentation de la suspension et action de reprise dans la vue (0.6.2) ; une pause n'est pas consignée donc non affichée | aucune | voir « Reprise » ci-dessous |
| Marquage du risque des sauvegardes de fichiers (#18) | oui : `core/backup-risk.mjs`, écrit par `adapters/agent.mjs` après chaque copie fidèle ; un index agrégé par activation dans `backup-risk/<mission>/<activation>.json` ; seulement les fichiers remplacés via `apply()` (pas les créations, pas les anciennes sauvegardes, pas les sauvegardes SQLite) | automatique, rien à activer ; suppression manuelle d'une activation marquée par la palette de commandes (« Delete a backup marked at risk… », confirmation obligatoire, irréversible : plus d'annulation pour cette activation ; `test-backup-delete.mjs`, `test-maintenance.mjs`) | toutes | `test-backup-risk.mjs` (secrets synthétiques : catégories, résultats mixtes, interruption, échec d'écriture, fidélité des copies, sauvegardes existantes inchangées) | aucun client réel concerné | aucune | formes de clés usuelles seulement ; **aucun état ne vaut « sans secret »** ; pas d'analyse des sauvegardes antérieures ni des copies de base `backups/*.sqlite` ; l'index n'est lu par aucune restauration |
| Connaissance (affirmations, preuves, statuts, wiki) | oui | toujours active dans une mission | toutes | `test-knowledge.mjs` | — | aucune (effet **non mesuré**) | récupération lexicale par règles, pas de recherche sémantique ; détection de secrets heuristique |
| Organisations SOLO, DELEGATION, TEAM, HIVE | oui | choix de l'organisation au lancement | toutes | `test-solo-loop.mjs`, `test-team-core.mjs`, `test-hive-core.mjs`, `test-organisation.mjs` | exécutions réelles limitées | exploratoire, sans comparaison contrôlée | aucun avantage général démontré |

### Reprise : quatre choses distinctes
1. **Reconstruction de l'état local** : à partir du journal, toujours possible.
2. **Reprise d'une session distante** : seulement si l'accès le permet (client Codex conservant ses sessions, politique `stateful` ou `hybrid`) et si la session est encore ouverte et sur la même ressource ; les accès API n'en ont pas.
3. **Reconstruction du contexte** : à partir des tâches, résultats et connaissances, par le moteur.
4. **Perte éventuelle** du contexte qui n'était détenu que par le fournisseur : possible quand la session n'est pas reprise ; elle n'est pas toujours perdue, et MYRMIND ne prétend pas la restaurer quand il ne peut pas le vérifier.

Dans la vue, quatre moments portent chacun leurs mots (0.6.12) : ouverture d'une conversation, préparation d'une reprise (rien ne s'exécute encore), moteur lancé sans agent au travail, exécution. Pendant l'ouverture et la préparation, l'envoi est désactivé ; il n'y a pas de boîte de confirmation.
