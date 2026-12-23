# MYRMIND : les quatre modes

> **Statut : document de conception daté (14 décembre 2026), partiellement dépassé.** Il décrit une cible, pas le code actuel : plusieurs éléments (la « reine » du Hive, le forum, le chef d'équipe) ne correspondent plus à l'implémentation, où le Hive n'a ni reine ni orchestrateur permanent (voir `strategies/hive/index.mjs`). Pour l'état courant : [architecture](architecture.md) et le code. Conservé pour l'histoire des décisions ; non modifié sur le fond.

Définitions arrêtées le 14 décembre 2026. Elles décrivent la cible, pas le code actuel : rien de ceci n'est encore fait, sauf mention contraire.

## Vue d'ensemble

| Mode | Qui travaille | Qui répartit | Échanges entre agents | Qui écrit dans le wiki |
|---|---|---|---|---|
| **Solo** | le modèle choisi | personne | aucun | l'agent du chat |
| **Délégation** | des sous-agents indépendants | l'orchestrateur | aucun | l'orchestrateur, à partir des rapports |
| **Team** | une équipe hiérarchisée de spécialistes | le chef | libres, plafonnés | toute l'équipe |
| **Hive** | un essaim de castes | les agents eux-mêmes | traces, messages courts | tout l'essaim |

Le wiki et ses skills sont **communs aux quatre modes**. Chaque conversation a le sien : changer de mode dans une conversation garde ce qui a été appris.

## Solo : le chat classique

Le chat est l'agent. Il se comporte comme le chat de Claude Code ou de Codex : ses propres outils, une session continue, le cache, les permissions choisies. Aucune consigne imposée (ni questions de cadrage, ni chasse aux tokens). Seul ajout : l'accès au wiki de la conversation, qu'il consulte quand c'est utile et complète quand il apprend quelque chose de durable.

| Fournisseur | Moteur |
|---|---|
| Claude | Claude Code |
| Codex | Codex |
| API et modèles locaux | l'agent de MYRMIND, avec la même expérience |

Changer de modèle en cours de conversation, ou basculer quand un quota s'épuise, transmet l'historique au nouveau moteur. Ce passage relit tout une fois, sans cache.

## Délégation : des tâches parallèles

Le chat devient orchestrateur. Il découpe la demande en tâches indépendantes, les confie en parallèle à des sous-agents qui ne se parlent pas, puis rassemble et vérifie. Il fait lui-même les petites tâches. Il indique aux sous-agents les pages du wiki à lire, et consigne ce que leurs rapports apprennent. La répartition actuelle correspond à cette définition ; il manque le wiki.

## Team : une équipe hiérarchisée

- **Chef :** l'orchestrateur crée les tâches, les répartit et recrute.
- **Spécialistes :** chacun a un rôle et un modèle proportionné à la difficulté (petit quand cela suffit, gros quand c'est nécessaire).
- **Échanges :** les agents se parlent entre eux et avec le chef (féliciter, questionner, débattre), avec un plafond de messages.
- **Connaissance :** les actions et les discussions alimentent le wiki.

Existe déjà : grades, choix du modèle, forum, tickets, spécification par équipe. Manque : le wiki.

## Hive : la stigmergie

La **reine** (un modèle intelligent) pose le but et les premiers besoins, fait naître des agents quand des besoins restent sans preneur, et arbitre les blocages. Elle ne distribue rien et reste silencieuse tant que rien n'est bloqué.

L'**essaim** est fait de petits modèles, peu chers ou gratuits. Chaque agent choisit lui-même son travail, modifie une petite partie et laisse une trace qui guide les suivants.

| Caste | Réagit à | Laisse derrière elle |
|---|---|---|
| Exploratrice | une zone inconnue, une question | découvertes, pages de wiki, besoins |
| Architecte | des découvertes qui se recoupent | interfaces, besoins découpés |
| Bâtisseuse | un besoin prêt | code, un « à vérifier » |
| Vérificatrice | un « à vérifier » | validation ou défaut |
| Réparatrice | un défaut | correctif, à vérifier |
| Nettoyeuse | des pages ou des traces périmées | wiki propre |

Une fourmi a sa caste, mais change de rôle quand le sien n'a plus rien à faire.

**La cascade** : chaque action déclenche les suivantes, comme une réaction en chaîne. Quatre barres de contrôle l'empêchent de s'emballer :

1. une action ne crée que quelques besoins, tous issus du but ;
2. la profondeur des sous-besoins est limitée ;
3. un besoin que personne ne prend ni ne confirme s'évapore ;
4. au-delà d'un budget, la reine décide de continuer ou d'arrêter.

La réaction s'éteint quand il ne reste aucun besoin et que tout est vérifié.

**Contre les erreurs des petits modèles** : besoins minuscules à critère vérifiable ; tests exécutés par le programme ; écritures du wiki « non confirmées » jusqu'à preuve ; escalade vers un modèle moyen après deux échecs sur un même besoin.

**Limite connue :** les modèles déclarés gratuits acceptent environ 5 requêtes à la fois.

## Base commune aux quatre modes : le wiki

- Un wiki par conversation, en Markdown : pages liées, `index.md`, journal. Une nouvelle conversation part d'un wiki vide ; une conversation reprise depuis l'historique retrouve le sien.
- Trois opérations : ajouter ce qu'on apprend, consulter avant d'agir, nettoyer (contradictions, pages isolées, informations périmées).
- Chaque affirmation est datée, et liée à un commit quand elle concerne le code.
- Sources : [LLM Wiki de Karpathy](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) et le skill `chief-of-staff` de Matt Pocock (en bêta).
- Skills : `domain-modeling`, `to-spec`, `to-tickets`, `triage`, `research`.

## Avancement

- **Étape 0** : faite.
- **Étape 1** : faite en 0.3.53 (`vscode/solo.js`). En Solo avec un modèle Claude, le chat est Claude Code lui-même, avec sa session reprise. 
- **Étape 2** : faite en 0.3.56. Codex est lui-même en Solo, avec sa session reprise. Les modèles par API gardent le moteur de MYRMIND, avec des consignes réduites à celles d'un chat.
- **Étape 3, avancée en 0.3.54** : un wiki par conversation (`.myrmind/wiki/<conversation>/`, consignes dans `dsh/wiki.md`), la vue **Wiki**, et un journal d'usage propre à la conversation. Restent : le nettoyage périodique, et le suivi de l'auteur et de la confirmation de chaque page.
- **Étape 5, avancée en 0.3.61** : Team reçoit le wiki. Les décisions, objections et rapports y sont écrits par le programme, car les petits modèles ignorent la consigne. Essai réel (Haiku, « Approve for me », 12 minutes, environ 570 000 tokens pondérés pour une fonction de quelques lignes) : le vérificateur a trouvé un vrai cas limite, corrigé avant la clôture. Le coût et la durée restent à comparer à la Délégation.

- **Étape 6, faite** : le Hive est réécrit à partir de sa définition (`forum/hive.mjs`), à la place de l'ancien (récupérable dans git, comme la « colonie »). Une seule unité, le besoin ; la vérification et la réparation sont des besoins créés par le programme. Le programme n'exécute lui-même les tests qu'en « Full access » : sinon la vérificatrice les lance dans son propre bac à sable. Testé avec des agents simulés ; pas encore avec de vrais modèles, ni mesuré.

## Explorer le wiki dans l'interface

Un bouton **Wiki**, dans la ligne du haut de la fenêtre, ouvre le wiki de la conversation, qui se construit au fil du travail :

- la liste des pages (l'index), puis la page choisie, avec ses liens cliquables ;
- les pages nouvelles ou modifiées depuis la dernière visite sont signalées, et la vue se met à jour pendant qu'une équipe ou un essaim travaille ;
- chaque page montre sa date, son auteur et, en Hive, la mention « non confirmé » ;
- un bouton ouvre le fichier dans l'éditeur, pour le corriger à la main.

## Ordre de travail

Chaque étape est validée avant la suivante.

| Étape | Contenu | Terminée quand |
|---|---|---|
| 0 | Commiter le travail en cours | le dépôt est propre |
| 1 | Solo avec Claude Code | une conversation de plusieurs messages garde sa session et ses permissions |
| 2 | Solo avec Codex, puis les API ; passage d'un moteur à l'autre | même résultat avec chaque fournisseur, et l'historique suit un changement de modèle |
| 3 | Wiki, en Solo | une conversation reprise retrouve son wiki, une nouvelle part à vide, et le bouton Wiki montre les pages |
| 4 | Délégation avec le wiki | les tâches partent en parallèle, les petites restent à l'orchestrateur, les rapports alimentent le wiki |
| 5 | Team sur le wiki | les essais de mesure produisent un résultat qui fonctionne |
| 6 | Nouvelle Hive, à côté de l'actuelle | mesurée contre l'actuelle et contre la Délégation |
| 7 | Remplacement de l'ancienne Hive | seulement si les mesures le justifient |

**Mesures** (étapes 5 à 7) : mêmes projets d'essai pour chaque mode, tests cachés, coût pondéré, durée, au moins deux essais.

## À décider en cours de route

- **Emplacement du wiki** (étape 3) : je propose `.myrmind/wiki/<conversation>/` dans le projet, non versionné par défaut.
- **Plafonds** (étapes 5 et 6) : messages par équipe, profondeur, évaporation, budget. Valeurs de départ proposées à l'étape concernée, puis ajustées par les mesures.
