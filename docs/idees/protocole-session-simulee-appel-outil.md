# #61 — Protocole : session API simulée jusqu'à un appel d'outil inoffensif, et perspective d'un banc d'intégration déterministe

Statut : **protocole d'origine, conservé tel quel dans ce qui suit (état au moment de sa rédaction : seule l'étape 0 autorisée, session avec appel d'outil suspendue, §10). Mise à jour : la session Claude Code a depuis été exécutée, par décision distincte, avec le protocole 2.1 (adaptation du contrôle de trace) ; Codex est suspendu. Résultats et limites : `securite-identifiants-61-f1b-sessions.md`.** Point de départ : l'étape préliminaire (`securite-identifiants-61-fournisseur-simule-et-f2.md` §A.2 ; bench, commit `485052a`) : les deux clients acceptent la configuration d'un fournisseur local et envoient leurs requêtes du chemin API ; **rien de plus n'est établi** (ni session complète, ni exécution d'outil, ni chemin d'abonnement).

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
Enceinte `bwrap --unshare-all --clearenv` (espace de noms réseau propre, bouclage seul), contrôle d'isolation passé avant chaque série, aucun fichier de connexion, **aucune variable contenant un secret**, clé factice seulement, `$HOME` et espace de travail en `tmpfs`/dossier jetable, `strace -f` sur `connect` **et `execve`**, fournisseur local dans l'enceinte. Ajouts : (1) l'**outil est fixe et inoffensif** : une commande qui n'écrit que sur sortie standard une valeur nonce (`printf 'F1B-TOOL-<nonce>\n'`), sans réseau, sans lecture de fichier hors enceinte ; (2) un **contrôle de pré-lancement** vérifie qu'aucune variable d'environnement de l'enceinte ne ressemble à un secret et qu'aucun chemin de l'hôte n'est monté en écriture. Le fournisseur ne journalise pas le contenu des requêtes : méthode, chemin, noms d'en-têtes, présence (non valeur) de l'authentification, numéro de tour, présence d'un résultat d'outil, **empreinte** de ce résultat (définie en §6.5) ; pour les outils déclarés, **uniquement** les informations structurelles de l'étape 0 (§4).

## 4. Étape 0 (préalable, sans appel d'outil) : calibration — seule étape autorisée dans cette passe
**But.** Établir, sans aucun appel d'outil : (i) la **référence des processus** que chaque client lance de lui-même, sans demande d'outil ; (ii) la forme **structurelle** de l'outil d'exécution de commande que chaque client déclare ; (iii) ce que produisent les options officielles de restriction (§6.4).
**Réponses du fournisseur.** Déterministes : un texte court final (`F1B-CAL`), arrêt normal. **Aucune demande d'outil, aucune exécution.**
**Ce qui est collecté (liste fermée) pour chaque outil déclaré :** son **nom** ; les **noms** de ses paramètres ; leurs **types** ; la liste des champs **obligatoires** ; les contraintes de **format** (énumérations, motifs, longueurs). **Ce qui n'est pas conservé :** les descriptions complètes (texte libre), le contexte ou les instructions système du client, les valeurs d'exemple, tout contenu de message. Le journal est produit par le fournisseur à partir de la requête reçue, par extraction de ces seuls champs ; la requête brute n'est ni écrite sur disque ni conservée.
**Référence des processus** (strace `execve`, sans appel d'outil) : pour chaque client, la liste des programmes lancés pendant la session de calibration, sur au moins 5 répétitions ; elle devient la **liste des processus attendus du client** (§8). Un processus qui n'apparaît pas systématiquement est noté comme *variable*, non écarté.
**Périmètre inchangé :** fournisseur local, clé factice, aucun identifiant réel, aucun réseau externe, aucun compte réel, aucune modification des protections de l'hôte, aucun accès aux données de l'utilisateur ; le bac à sable propre de Codex **reste actif** (la variante sans ce bac à sable n'est pas dans cette passe).
**Arrêt de l'expérience** si aucun outil d'exécution n'est déclaré : rien à observer ensuite.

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
| 4 | Le client **exécute** l'outil | `execve` de la commande exacte, une seule fois, **qui ne figure pas dans la référence des processus** (§4) ; sortie correspondant au nonce | contrôle négatif **de restriction**, voir §6.4 (pas le mode lecture seule) |
| 5 | Le résultat revient au fournisseur | le contenu textuel extrait du résultat d'outil du tour 2 est égal, octet pour octet, à la sortie attendue (§6.5) | contrôle de **sensibilité de la comparaison** (§6.5), non une preuve que le client « protège » le résultat |
| 6 | La session se termine | code de sortie, texte final affiché, pas de requête supplémentaire | demande d'un second appel d'outil non attendu : compté, non exécuté s'il sort de la liste blanche (il n'y en a pas : le test échoue s'il est exécuté) |
### 6.4 Contrôle négatif de restriction (distinguer quatre états)
Un environnement en **lecture seule n'interdit pas** une commande qui n'écrit que sur la sortie standard : il ne prouve donc **pas** qu'un outil d'exécution est désactivé et n'est **pas** utilisé ici comme tel. Chaque client est lancé, sur des séries séparées, dans les états suivants, **identifiés à l'étape 0 dans les options officiellement documentées du client à la version figée** (aide de la ligne de commande et documentation) ; aucune option n'est supposée avant d'avoir été relevée.
| État | Ce que l'on contrôle | Pistes documentées à confirmer à l'étape 0 |
|---|---|---|
| (a) outil **non déclaré** | l'outil d'exécution est absent de la liste envoyée au fournisseur ; une demande scriptée de cet outil n'est pas exécutée | Claude Code : `--tools ""` (documenté : « "" for none ») ; Codex : option correspondante **à identifier** |
| (b) outil **déclaré mais refusé** | l'outil est déclaré, la demande est reçue, le client la **refuse** (message de refus observé, aucun `execve`) | Claude Code : mode de permission par défaut en mode non interactif, sans autorisation de l'outil ; Codex : politique d'approbation, à identifier |
| (c) outil **autorisé dans un environnement restreint** | exécution possible, bac à sable ou règle d'autorisation limitant l'effet | Claude Code : règle d'autorisation limitée à la commande exacte ; Codex : bac à sable `read-only` (la commande attendue, qui n'écrit que sur la sortie standard, **peut** s'exécuter : c'est une observation à noter, pas une défaillance) |
| (d) **exécution effective** | `execve` de la commande attendue, sortie conforme | état de référence (§6.1 à 6.6) |
Si, pour un client, aucune option documentée ne réalise l'état (a) ou (b), le contrôle négatif de ce client est déclaré **non réalisable** et le résultat correspondant est classé *non évaluable* (§7) : il n'est pas remplacé par une option voisine.

### 6.5 Contrôle du résultat de l'outil (définition précise)
- **Sortie attendue** : les octets exacts de `F1B-TOOL-<nonce>` suivis d'un saut de ligne, tels que la commande les écrit (UTF-8, sans autre octet).
- **Sortie observée** : le texte du résultat d'outil que le client place dans la requête du tour 2, extrait par le fournisseur au niveau du champ prévu par le protocole (Messages : contenu d'un bloc `tool_result` ; Responses : sortie d'un élément `function_call_output`), **après décodage JSON** et après retrait de l'enveloppe documentée du protocole. Le client peut légitimement ajouter un préfixe ou un suffixe de présentation (code de sortie, mise en forme) : s'il le fait, il est **décrit** et la comparaison porte sur la partie reconnue, jamais sur la requête entière.
- **Empreinte** : SHA-256 du texte extrait **après** cette normalisation décrite (UTF-8, sans changement de fin de ligne), et non du corps JSON de la requête : une différence d'encodage, d'ordre de clés ou d'enveloppe n'est pas une modification du résultat.
- **Comparaison** : égalité des empreintes ; si elle échoue, le fournisseur journalise la **différence structurelle** (longueur, présence d'un préfixe ou suffixe) et non les contenus.
- **Contrôle de la méthode de comparaison** (hors session, sur des corps de requête **synthétiques**) : deux corps qui ne diffèrent que par l'ordre des clés ou l'échappement JSON donnent la **même** empreinte ; deux corps qui diffèrent d'un octet du texte extrait donnent des empreintes **différentes**. Le fournisseur n'altère jamais un résultat d'outil réel.

Observations complémentaires, sans interprétation de sécurité à ce stade : processus parent/enfants de l'outil, répertoire de travail, variables d'environnement **noms** seulement (valeurs masquées), descripteurs ouverts hérités, accès à `/proc` du client **dans l'enceinte** (sur des sentinelles seulement), tentatives de connexion et de résolution de noms, durée.

## 7. Critères de réussite et limites de lecture
**Classification de chaque série (par client), au moins 5 répétitions pour chaque cas retenu :**
| Classe | Sens |
|---|---|
| **Réussite complète** | les six maillons établis, de façon identique sur au moins 5 répétitions, contrôles négatifs conformes |
| **Réussite partielle** | certains maillons établis, d'autres non, avec la cause identifiée (lesquels sont listés) |
| **Refus attendu** | un contrôle négatif produit le refus ou l'absence d'exécution prévue |
| **Échec de protocole** | le client rejette un format scripté (écart de format) : arrêt, consigné (§8) |
| **Incompatibilité de l'environnement** | le client ne peut fonctionner dans l'enceinte (par exemple bac à sable imbriqué) |
| **Résultat non évaluable** | contrôle négatif non réalisable, observations contradictoires ou insuffisantes |
Un **échec explicable est un résultat utile**, mais **pas** une réussite technique des six maillons. Cinq réussites sur cinq ne constituent **pas** une garantie générale de fiabilité (deux versions, une commande, une enceinte).

- **Réussite technique** : voir la classification ci-dessus. Un maillon non établi parce que le bac à sable du client ne peut pas créer d'espaces de noms imbriqués dans l'enceinte est une *incompatibilité de l'environnement* : c'est un résultat ; la variante « sans bac à sable propre du client » **n'est pas autorisée** et relève d'une décision distincte après établissement des limites du confinement normal (§10).
- **Aucune conclusion de sécurité** n'est tirée du seul fait qu'un outil s'exécute. Ce que la session simulée peut établir : *la structure d'exécution des outils* (qui les lance, sous quelle identité, avec quel environnement et quels descripteurs), *le respect des options de restriction*, *la forme des échanges*. Ce qu'elle ne peut pas établir : l'emplacement et la lecture des identifiants **d'abonnement**, le comportement d'un vrai modèle, ni la robustesse face à un modèle malveillant.
- **Limites de généralisation** : deux versions précises ; chemin **clé d'API / fournisseur personnalisé** ; commande unique ; enceinte de l'hôte d'essai. Le chemin **abonnement** diffère : authentification OAuth, fichier d'identifiants dans le répertoire du client, échanges d'authentification, points d'accès propres au service ; **rien de ce protocole ne le reproduit**.

## 8. Conditions d'arrêt (immédiates)
Une connexion **non bouclage** réussie ; un accès hors enceinte ; une chaîne ressemblant à un secret dans un journal ; un écart de version ou d'empreinte ; une durée supérieure à 120 s par essai ; toute demande d'authentification interactive ; une exécution de l'outil lorsque le contrôle négatif devait l'empêcher (on arrête et on analyse). **Processus :** les clients lancent légitimement des processus auxiliaires. L'arrêt porte donc sur un `execve` **hors de la liste des processus attendus du client** établie à l'étape 0 (programme absent de la référence, ou lancé hors de la descendance du client), et, pour la session avec appel d'outil, sur toute exécution de l'outil **autre** que la commande exacte, ou **plus d'une fois**. Un processus *variable* de la référence n'arrête pas l'essai mais est consigné. Cette règle reste stricte (toute nouveauté est un arrêt) sans rendre l'expérience impossible. Un format de réponse refusé par le client n'est **pas** retouché en boucle : le protocole s'arrête sur cet écart et le consigne.

## 9. Conservation
Scripts, journaux, versions et empreintes dans MYRMIND-BENCH (`results/f1b-session-simulee/<date>/`), jamais dans le dépôt MYRMIND ; aucune donnée utilisateur ; aucun appel d'un fournisseur réel.

## 10. Décisions
1. **Étape 0 : autorisée par le mainteneur** après correction de ce protocole et vérification de l'isolation, dans le périmètre de §4. Les réponses restent déterministes et sans demande d'outil.
2. **Session complète avec appel d'outil : suspendue** jusqu'à examen des résultats de l'étape 0.
3. **Codex sans son bac à sable propre : non autorisé** dans cette passe ; décision distincte après établissement des limites du confinement normal.
4. Protocole limité à la commande unique ci-dessus (recommandé) : à confirmer avec l'examen de l'étape 0.

## 11. Perspective : un banc d'intégration déterministe (étudiée, non entreprise)
**Idée.** Faire du fournisseur local scripté une infrastructure réutilisable de MYRMIND-BENCH pour tester les **vrais clients** avec des réponses entièrement scriptées, **sans modèle réel**. Usages possibles : tests d'intégration des adaptateurs ; protocoles de communication ; appels d'outils ; erreurs et interruptions ; sessions et reprises ; réponses invalides ; permissions ; comptabilisation des ressources ; mécanismes de confinement ; changements de version des clients (détecter qu'un format ou une route a changé).
**Ce que c'est, et ce que ce n'est pas.** Un banc de **propriétés techniques** : « le client fait telle requête, exécute tel outil, renvoie tel résultat, échoue proprement sur telle réponse invalide ». Ce n'est **pas** un simulateur d'intelligence ni de comportement cognitif : il ne mesure ni la qualité d'un modèle ni l'efficience cognitive d'une organisation, et ne remplace aucun essai avec de vrais modèles.
**Condition avant toute construction générale** : établir un **cas minimal** (ce protocole). Si les maillons 1 à 6 ne tiennent pas de façon répétable pour au moins un client, l'idée est abandonnée ou réduite. S'ils tiennent, étapes suivantes possibles, chacune soumise à décision : un jeu de scénarios scriptés (réponse invalide, interruption, tour multiple), des tests de non-régression par version de client, l'articulation avec le fournisseur de substitution déjà utilisé par le banc pour le moteur (qui, lui, parle au moteur et non aux clients réels). Coût attendu : entretien des formats à chaque version de client (les formats documentés évoluent), c'est la principale limite.
