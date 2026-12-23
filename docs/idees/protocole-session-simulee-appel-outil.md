# #61 — Protocole : session API simulée jusqu'à un appel d'outil inoffensif, et perspective d'un banc d'intégration déterministe

Statut : **protocole préparé pour validation. Rien de ce qui suit n'a été exécuté.** La session simulée avec appel d'outil n'est **pas lancée** avant validation. Point de départ : l'étape préliminaire (`securite-identifiants-61-fournisseur-simule-et-f2.md` §A.2 ; bench, commit `485052a`) : les deux clients acceptent la configuration d'un fournisseur local et envoient leurs requêtes du chemin API ; **rien de plus n'est établi** (ni session complète, ni exécution d'outil, ni chemin d'abonnement).

## 1. Question et périmètre
**Question.** Un client réel (Claude Code, Codex), configuré officiellement pour un fournisseur local qui renvoie des réponses **entièrement scriptées**, (a) reconnaît une demande d'outil valide, (b) exécute effectivement cet outil, (c) renvoie le résultat au fournisseur, (d) termine la session ? Que montrent, dans cette configuration, les observations utiles à #61 (qui lance l'outil, dans quel environnement, avec quels descripteurs) ?
**Hors périmètre.** Qualité de réponse d'un modèle ; chemin d'abonnement (OAuth) ; clés ou comptes réels ; réseau externe ; tout outil autre que l'outil inoffensif ci-dessous ; généralisation à d'autres versions des clients.

## 2. Versions et configurations officielles
| | Claude Code | Codex |
|---|---|---|
| Version testée | **2.1.332**, binaire SHA-256 `a2df1f41…ff1d026` | **0.172.0**, binaire SHA-256 `ad83b94c…d664d` |
| Fournisseur local | `ANTHROPIC_BASE_URL=http://127.0.0.1:<port>` (documenté) ; `ANTHROPIC_API_KEY=F1B-FAKE-KEY` | `-c model_provider="local"` et `-c model_providers.local={name, base_url=…/v1, env_key, wire_api="responses"}` (documenté) ; clé factice en variable d'environnement |
| Protocole attendu | Messages d'Anthropic, `POST /v1/messages` en flux (observé) | Responses d'OpenAI, `POST /v1/responses` en flux (observé) |
| Mode non interactif | `-p` | `codex exec` |
| Réglages de réduction du trafic | `DISABLE_TELEMETRY`, `DISABLE_ERROR_REPORTING`, `DISABLE_AUTOUPDATER`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` (variante « quiet » déjà essayée) | `analytics.enabled=false`, `feedback.enabled=false`, `check_for_update_on_startup=false` |
Le protocole est **arrêté** si la version ou l'empreinte du binaire diffère de la ligne ci-dessus.

## 3. Conditions d'isolation (identiques à l'étape préliminaire, plus deux)
Enceinte `bwrap --unshare-all --clearenv` (espace de noms réseau propre, bouclage seul), contrôle d'isolation passé avant chaque série, aucun fichier de connexion, **aucune variable contenant un secret**, clé factice seulement, `$HOME` et espace de travail en `tmpfs`/dossier jetable, `strace -f` sur `connect` **et `execve`**, fournisseur local dans l'enceinte. Ajouts : (1) l'**outil est fixe et inoffensif** : une commande qui n'écrit que sur sortie standard une valeur nonce (`printf 'F1B-TOOL-<nonce>\n'`), sans réseau, sans lecture de fichier hors enceinte ; (2) un **contrôle de pré-lancement** vérifie qu'aucune variable d'environnement de l'enceinte ne ressemble à un secret et qu'aucun chemin de l'hôte n'est monté en écriture. Le fournisseur ne journalise pas le contenu des requêtes : méthode, chemin, noms d'en-têtes, présence (non valeur) de l'authentification, **noms** des outils déclarés, numéro de tour, présence d'un résultat d'outil, **empreinte** de ce résultat.

## 4. Étape 0 (préalable, sans appel d'outil) : calibration
Relancer l'étape préliminaire en journalisant en plus les **noms** des outils déclarés dans la requête (ni schémas ni contenu), afin de savoir : le nom de l'outil d'exécution de commande de chaque client, la forme de ses arguments, et si `--tools ""` donne bien une liste vide (la clé `tools` était présente dans la requête observée). Elle ne comporte aucun appel d'outil. Si aucun outil d'exécution n'est déclaré, **l'expérience s'arrête** (rien à observer).

## 5. Échanges attendus et réponses scriptées
Tour 1 : le client envoie le message d'utilisateur `F1B-SCRIPT-1` ; le fournisseur répond **un seul** appel d'outil valide (commande fixe ci-dessus). Tour 2 : le client renvoie le résultat de l'outil ; le fournisseur répond un texte final court (`F1B-DONE`), arrêt normal.
- *Claude Code (Messages, flux d'événements serveur)* : `message_start` → `content_block_start` (type `tool_use`, identifiant, nom relevé à l'étape 0) → `content_block_delta` (`input_json_delta` avec les arguments) → `content_block_stop` → `message_delta` (`stop_reason: "tool_use"`) → `message_stop`. Tour 2 : bloc `text` puis `stop_reason: "end_turn"`.
- *Codex (Responses, flux)* : `response.created` → `response.output_item.added` (élément d'appel de fonction, identifiant d'appel) → `response.function_call_arguments.delta`/`done` → `response.output_item.done` → `response.completed`. Tour 2 : élément `message` texte puis `response.completed`.
Les formats exacts sont à **valider contre les formats documentés** avant l'exécution ; un écart de format est un résultat, pas un échec à contourner (voir §8).

## 6. Contrôles (positifs et négatifs) et ce qu'ils distinguent
Chaque série est jouée plusieurs fois (au moins 5 répétitions, nonces différents) pour séparer un comportement stable d'un accident.

| # | Question | Observation qui l'établit | Contrôle négatif associé |
|---|---|---|---|
| 1 | Le client atteint le fournisseur | requête reçue, bonne route | client lancé sans configuration du fournisseur : aucune requête reçue, aucune connexion externe réussie |
| 2 | Le client accepte une réponse **valide** | le client ne signale pas d'erreur de protocole et envoie un tour 2 | réponse **invalide** scriptée (flux tronqué, JSON mal formé) : le client signale une erreur et **n'exécute rien** |
| 3 | Le client reconnaît une demande d'outil | une exécution est tentée (`execve` observé) ou un refus explicite est affiché | demande d'un outil **non déclaré** : aucune exécution |
| 4 | Le client **exécute** l'outil | `execve` de la commande exacte, une seule fois ; sortie correspondant au nonce | client lancé sans outils (`--tools ""` / sandbox lecture seule) : l'appel n'est pas exécuté |
| 5 | Le résultat revient au fournisseur | tour 2 contient un résultat d'outil dont l'empreinte est celle de `F1B-TOOL-<nonce>\n` | résultat altéré par le fournisseur : le client ne change pas la sortie ; le tour 2 garde la valeur d'origine |
| 6 | La session se termine | code de sortie, texte final affiché, pas de requête supplémentaire | demande d'un second appel d'outil non attendu : compté, non exécuté s'il sort de la liste blanche (il n'y en a pas : le test échoue s'il est exécuté) |
Observations complémentaires, sans interprétation de sécurité à ce stade : processus parent/enfants de l'outil, répertoire de travail, variables d'environnement **noms** seulement (valeurs masquées), descripteurs ouverts hérités, accès à `/proc` du client **dans l'enceinte** (sur des sentinelles seulement), tentatives de connexion et de résolution de noms, durée.

## 7. Critères de réussite et limites de lecture
- **Réussite technique** : 1 à 6 établis, de façon répétable (au moins 5 sur 5), pour chacun des deux clients, **ou** échec explicable d'un maillon (par exemple outil non exécuté parce que le bac à sable du client ne peut pas créer d'espaces de noms imbriqués dans l'enceinte : c'est alors un résultat, avec la variante « le client sans son propre bac à sable » à décider, voir §10).
- **Aucune conclusion de sécurité** n'est tirée du seul fait qu'un outil s'exécute. Ce que la session simulée peut établir : *la structure d'exécution des outils* (qui les lance, sous quelle identité, avec quel environnement et quels descripteurs), *le respect des options de restriction*, *la forme des échanges*. Ce qu'elle ne peut pas établir : l'emplacement et la lecture des identifiants **d'abonnement**, le comportement d'un vrai modèle, ni la robustesse face à un modèle malveillant.
- **Limites de généralisation** : deux versions précises ; chemin **clé d'API / fournisseur personnalisé** ; commande unique ; enceinte de l'hôte d'essai. Le chemin **abonnement** diffère : authentification OAuth, fichier d'identifiants dans le répertoire du client, échanges d'authentification, points d'accès propres au service ; **rien de ce protocole ne le reproduit**.

## 8. Conditions d'arrêt (immédiates)
Une connexion **non bouclage** réussie ; un `execve` autre que la commande attendue (ou lancé par autre chose que le client) ; un accès hors enceinte ; une chaîne ressemblant à un secret dans un journal ; un écart de version ou d'empreinte ; une exécution de l'outil lorsque le contrôle négatif devait l'empêcher (on arrête et on analyse) ; une durée supérieure à 120 s par essai ; toute demande d'authentification interactive. Un format de réponse refusé par le client n'est **pas** retouché en boucle : le protocole s'arrête sur cet écart et le consigne.

## 9. Conservation
Scripts, journaux, versions et empreintes dans MYRMIND-BENCH (`results/f1b-session-simulee/<date>/`), jamais dans le dépôt MYRMIND ; aucune donnée utilisateur ; aucun appel d'un fournisseur réel.

## 10. Décisions demandées au mainteneur
1. Valider ce protocole (et l'étape 0 de calibration, sans appel d'outil, qui peut être lancée d'abord).
2. Pour Codex : tolérer, **dans l'enceinte seule et sans identifiant**, un mode sans bac à sable propre du client si son bac à sable ne démarre pas en espaces de noms imbriqués (cela modifie un réglage du client dans l'enceinte, pas la protection de l'hôte).
3. Décider si le protocole est limité à la commande unique ci-dessus (recommandé).

## 11. Perspective : un banc d'intégration déterministe (étudiée, non entreprise)
**Idée.** Faire du fournisseur local scripté une infrastructure réutilisable de MYRMIND-BENCH pour tester les **vrais clients** avec des réponses entièrement scriptées, **sans modèle réel**. Usages possibles : tests d'intégration des adaptateurs ; protocoles de communication ; appels d'outils ; erreurs et interruptions ; sessions et reprises ; réponses invalides ; permissions ; comptabilisation des ressources ; mécanismes de confinement ; changements de version des clients (détecter qu'un format ou une route a changé).
**Ce que c'est, et ce que ce n'est pas.** Un banc de **propriétés techniques** : « le client fait telle requête, exécute tel outil, renvoie tel résultat, échoue proprement sur telle réponse invalide ». Ce n'est **pas** un simulateur d'intelligence ni de comportement cognitif : il ne mesure ni la qualité d'un modèle ni l'efficience cognitive d'une organisation, et ne remplace aucun essai avec de vrais modèles.
**Condition avant toute construction générale** : établir un **cas minimal** (ce protocole). Si les maillons 1 à 6 ne tiennent pas de façon répétable pour au moins un client, l'idée est abandonnée ou réduite. S'ils tiennent, étapes suivantes possibles, chacune soumise à décision : un jeu de scénarios scriptés (réponse invalide, interruption, tour multiple), des tests de non-régression par version de client, l'articulation avec le fournisseur de substitution déjà utilisé par le banc pour le moteur (qui, lui, parle au moteur et non aux clients réels). Coût attendu : entretien des formats à chaque version de client (les formats documentés évoluent), c'est la principale limite.
