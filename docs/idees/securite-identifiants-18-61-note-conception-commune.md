# #18 et #61 — note de conception commune (26 décembre 2026)

Statut : **note de conception, aucune modification du moteur. Les cinq décisions du §9 ont été validées par la personne le 26 décembre 2026** (« ok pour tous les points ») ; le choix d'architecture d'isolation (h) reste ouvert, conditionné au résultat de F2. Elle précède toute modification du moteur (plan d'assainissement, phase 6). Elle ne remplace pas les notes existantes : elle les **relie** et sépare ce qui relève de chaque issue.

Sources : `securite-identifiants-61-conception.md` (pistes S1–S6), `securite-identifiants-61-f0.md`, `-f1.md`, `-f1b-resultats.md` (mesures), `marquage-sauvegardes-proposition.md` (#18), `docs/secrets-journal.md` (#10), code lu le 26 décembre : `adapters/backends/{codex,claude}.mjs`, `adapters/sandbox.mjs`, `app/storage.mjs`, `app/mission.mjs`.

**Ce qui est vérifié** : le code lu (§1) et les tests de `dev`. **Ce qui ne l'est pas** : le comportement d'un client réel authentifié (interdit : aucun appel ni identifiant réel). Toute affirmation sur un client réel ci-dessous est une **hypothèse** et est marquée comme telle.

## 1. État réel du code (lu, non supposé)

| Sujet | Codex | Claude Code |
|---|---|---|
| Où est l'identifiant à l'exécution | `auth.json` du dossier de connexion de MYRMIND (`~/.local/share/myrmind/codex-home`) **monté tel quel** dans l'enceinte (`--bind … /sandbox/home/.codex/auth.json`, `codex.mjs:76`), en **écriture** (pour que le client le renouvelle) | **copie récursive** du dossier de connexion dans `<home>/config` (`cpSync`, `claude.mjs:43`) |
| Où cette copie survit | nulle part : le dossier temporaire est supprimé en fin d'appel (`rmSync`) | **dans `~/.local/share/myrmind/clients/<projet>/<agent>/config` tant que les sessions sont conservées** (`homeDir`, `mission.mjs:214`), donc entre les appels et après la mission |
| Enceinte | `bwrap --unshare-all --clearenv`, réseau fermé sauf prise vers un mandataire à hôtes listés ; **le client et les outils qu'il lance partagent la même enceinte et le même espace de processus** | idem |
| Ce que voient les outils du modèle (`native`, `hybrid`) | l'identifiant, par lecture, copie, affichage et `/proc/<client>/environ` (caractérisé avec sentinelles, #61) | idem |
| `managed` (sans outils) | non concerné | non concerné |

**Sauvegardes de projet (#18)** : `adapters/agent.mjs` `apply()` copie fidèlement les fichiers remplacés dans `backup/<mission>/<activation>/` (0600/0700). Livré en 0.6.3 (#110) : index de risque `backup-risk/…` (marquage par forme, **information et non confinement**), `backup-risk` dans `PRIVATE_PATHS`, test de garde d'export (`test-private-export-guard.mjs`) : `backup/`, `clients/` et tout nom non listé restent hors du dépôt de données partagé. **Non traité** : chiffrement, référence, proposition de ne pas conserver.

**Conséquence importante, jamais encore écrite noir sur blanc** : le périmètre de contrôle des données de `scripts/user-data-scope.mjs` exclut `codex-home` et `clients` de l'empreinte (par prudence : jamais lus). Les identifiants sont donc dans **trois familles d'endroits** : (1) dossier de connexion (source), (2) copie de session `clients/…/config` (Claude), (3) fichiers que le modèle peut y copier pendant un appel (projet, `backup/`, `runs/`). Seule la famille (1) est la source ; les familles (2) et (3) sont de la **persistance non voulue**.

## 2. Deux problèmes distincts, à ne pas confondre

| | **A. Confinement à l'exécution** | **B. Persistance et partage** |
|---|---|---|
| Question | Les commandes lancées à la demande du modèle peuvent-elles lire/copier/afficher l'identifiant du client ? | Où des secrets restent-ils après l'appel, et peuvent-ils sortir avec un export, une synchronisation, une sauvegarde ? |
| Issue | **#61** | **#18** (secrets *du projet* dans `backup/`) + la part de #61 sur `clients/` (secret *du fournisseur* copié et conservé) |
| Nature du secret | identifiant du fournisseur | A : fichier du projet (`.env`…) copié fidèlement ; B' : identifiant du fournisseur copié dans une session conservée |
| Mesure effective | séparation des privilèges (hors de portée des outils) | ne pas conserver / ne pas exporter / marquer |
| Preuve possible sans client réel | partielle (prototypes F1 sur client de substitution) | **complète** pour ce que MYRMIND écrit lui-même (tests de fichiers) |

Le lien : **B' est de la persistance d'un secret de classe A**. Une isolation parfaite à l'exécution (A) n'empêche pas qu'une copie du jeton reste dans `clients/<agent>/config`, hors de l'enceinte, lisible par tout processus de l'utilisateur et par les sauvegardes du dossier personnel. Inversement, ne pas conserver la copie (B') ne protège pas pendant l'appel (A).

## 3. Invariants proposés (propriétés à garantir, indépendantes de la mesure choisie)

- **I1** MYRMIND ne **crée** aucune copie persistante d'un identifiant de fournisseur hors de son emplacement d'origine. Toute copie nécessaire à un appel est **éphémère** (durée de l'appel, répertoire 0700, supprimée en `finally`, y compris sur échec et sur annulation).
- **I2** Un identifiant de fournisseur ne figure jamais dans une zone partageable : dépôt de données, VSIX, export, journal, base, `runs/`, `backup/`, rapport. (Partiellement testé ; à étendre à `clients/`.)
- **I3** Les outils exécutés à la demande du modèle ne détiennent ni l'identifiant ni un moyen de le lire. Si l'architecture ne peut pas l'établir pour un client donné, le produit **dit** que la protection n'existe pas (pas d'affirmation implicite) et la modalité à outils avec identifiant réel est **déclarée à risque connu**.
- **I4** Échec **fermé** : si la protection attendue n'est pas disponible (enceinte absente, version du client non vérifiée, séparation non établie), l'appel ne démarre pas, il ne se dégrade pas silencieusement.
- **I5** Les secrets **du projet** (#18) sont conservés fidèlement dans `backup/` (nécessaire à l'annulation), jamais exportés, jamais modifiés ni supprimés sans décision de la personne ; le marquage décrit le risque sans jamais le confiner.
- **I6** Aucun masque, détecteur ou marquage n'est présenté comme une preuve d'isolation.
- **I7** Aucune migration ne supprime ni ne déplace de donnée de l'utilisateur sans décision explicite et sauvegarde préalable (AGENTS.md).

## 4. Problème B — persistance (#18 et part de #61)

### 4.1 Secrets du projet dans `backup/` (#18)
Options pour le critère « chiffrer ou référencer, ou proposer de ne pas conserver » :

| Option | Effet | Limites (analysées) | Avis |
|---|---|---|---|
| **Chiffrement au repos** | protège une copie du dossier de données qui sort de la machine | la clé doit être lisible par MYRMIND donc, sur la même machine et sous le même utilisateur, par tout processus de même identité : **aucun gain contre un outil lancé par le modèle** ; gestion de clé (perte = perte de l'annulation) ; migration des sauvegardes existantes (données à ne pas altérer) | gain **limité au cas des copies sorties de la machine**, que la garde d'export couvre déjà ; **non recommandé** maintenant |
| **Référence au lieu d'une copie** | pas de copie du secret | impossible pour un fichier non suivi par Git (le cas typique d'un secret : `.env`) ; la référence à un blob Git ne restaure pas ce qui n'était pas validé | **non viable** en général |
| **Ne pas conserver (proposé à la personne)** | supprime le risque au prix de l'annulation | action sur donnée de l'utilisateur : doit être **explicite, par sauvegarde, jamais automatique** (I5) ; suppression = décision de la personne | **recommandé** comme seule action nouvelle, en opt-in |
| **Statu quo + marquage + garde d'export** (livré) | information et exclusion des exports | ne confine pas | maintenu |

**Proposition #18** : conserver la politique du 24 décembre (fidélité + espace privé + marquage + garde d'export), ajouter **un seul** mécanisme : permettre à la personne, **sur une sauvegarde marquée `potential-secret-indicator`**, de la supprimer **après confirmation** (action manuelle, journalisée sans contenu, jamais en lot silencieux). Le chiffrement et la référence sont **écartés avec leur motif** (tableau ci-dessus). Cette écartement **modifie le critère initial de l'issue** : il requiert l'accord de la personne (voir §9).

### 4.2 Copie d'identifiant conservée dans `clients/<projet>/<agent>/config` (famille #61)
C'est la **violation la plus nette de I1** dans le code actuel, et la plus simple à traiter sans toucher à l'architecture d'isolation :
- Claude copie tout le dossier de connexion dans le dossier de session pour que le client puisse renouveler le jeton « chez lui » ; cette copie persiste tant que les sessions sont conservées.
- **Piste (hypothèse à vérifier avec le client de substitution, pas avec un client réel)** : ne conserver dans `clients/…` que ce dont la reprise a besoin (les sessions), et fournir l'identifiant **à chaque appel** depuis le dossier de connexion de MYRMIND (copie éphémère, I1), en **rapportant** à la source le jeton renouvelé seulement si le client l'a modifié. Risque : un jeton renouvelé et perdu = connexion à refaire (échec visible, non destructif) ; à décider avec la personne.
- **Données existantes** : les copies déjà présentes dans `clients/` sont des données de l'utilisateur : **mise à l'écart ou suppression seulement sur décision explicite**, après sauvegarde, jamais par la migration seule. Elles ne sont ni lues ni hachées par les outils de contrôle (stat seulement).

## 5. Problème A — confinement (#61)

### 5.1 Ce que les mesures établissent (client de substitution, un seul hôte)
D'après F1/F1b : **S2b** (superviseur hors des deux enceintes ; enceinte d'**outil** séparée, sans le dossier des identifiants, sans réseau, espace de processus propre) ferme toutes les voies évaluées et conserve les capacités mesurées (fils, interpréteur, `git`, `/tmp`, projet). S2c (Landlock sur l'outil seul) ferme les voies de fichier et de réseau avec des limites propres. S2a (enceintes imbriquées) est **non réalisable** sur cet hôte. S2d (confinement natif de Codex) **ne protège pas la lecture**. Ce sont des résultats de **prototype**, pas de client réel.

### 5.2 Ce qui bloque la décision (non établi)
Pour S2b/S2c il faut un **point d'insertion** : le moteur doit pouvoir imposer que *chaque* outil lancé par le client réel passe par l'enceinte d'outil, y compris ceux que le client lance par ses propres mécanismes. F1b ne l'a pas établi. Il n'est établissable qu'avec une session de client (réel ou serveur factice compatible), donc **F2**, non autorisée à ce jour.

### 5.3 Recommandation de séquence (non décidée)
1. **Immédiat, sans client et sans toucher à l'isolation** : appliquer I1 à `clients/` (§4.2), étendre la garde d'export à toutes les copies d'identifiant, et **dire dans l'interface et la documentation** que `native`/`hybrid` avec un identifiant réel exposent cet identifiant aux commandes du modèle (I3). Cela réduit le risque réel sans promesse d'isolation.
2. **Conditionnel à une autorisation explicite de F2** (fournisseur factice local, aucun compte) : vérifier le point d'insertion de S2b sur Codex et Claude Code. Sans point d'insertion, **S1** (mandataire d'authentification : le client ne détient qu'un jeton leurre) est la seule piste qui retire le secret de l'enceinte ; elle dépend de ce que le client accepte (point à vérifier) et des conditions d'utilisation du fournisseur (à lire avant tout essai).
3. **Recours** : S5 (n'offrir que `managed` quand aucune séparation n'est établie) est une décision de **produit** ; elle réduit la capacité et ne doit être prise que par la personne.
4. Rien n'est implémenté avant l'accord sur le choix 1/2/3 et sur les critères du §7.

## 6. Prémortem — modes d'échec à fixer dans le contrat

| Défaillance plausible | Comportement exigé |
|---|---|
| Jeton renouvelé par le client dans une copie éphémère puis perdu à la suppression | échec visible « connexion à renouveler », jamais de suppression silencieuse de l'original ; test avec client de substitution qui réécrit le fichier |
| Interruption (annulation, arrêt, plantage) pendant un appel | la copie éphémère est supprimée au prochain démarrage si orpheline (balayage borné au dossier temporaire propre à MYRMIND) ; aucune lecture du contenu |
| `bwrap` ou l'espace de noms indisponible, version du client non vérifiée | l'appel est refusé (I4), message explicite |
| Client mis à jour automatiquement : emplacements d'identifiant différents | liste d'emplacements **par version**, test d'inventaire ; une version inconnue = non vérifiée = refus |
| Un secret copié par le modèle dans le projet puis dans `backup/` | marquage (déjà), jamais d'export, suppression manuelle proposée (§4.1) |
| Faux sentiment de sécurité (« marqué » = « sûr ») | aucun état ne signifie « sûr » (déjà dans la proposition de marquage) ; I6 |
| Données de l'utilisateur dans `clients/` supprimées par une mise à jour | interdit (I7, AGENTS.md) ; mise à l'écart seulement, sur décision |
| Plateformes sans `bwrap` (macOS, Windows) | non couvertes : dire que l'isolation n'existe pas, ne pas simuler |

## 7. Critères d'acceptation proposés (distincts, traçables)

**#18 (secrets du projet dans les sauvegardes)** — critères initiaux conservés, réponse proposée :
- (a) test d'export échoue si `backup/` sort du dossier privé : **fait** (0.6.3, #110).
- (b) marquage du risque : **fait** (0.6.3).
- (c) « chiffrer ou référencer ou proposer de ne pas conserver » : **proposition de ne pas conserver, manuelle, par sauvegarde marquée** ; chiffrement et référence **écartés avec motif** : décision de la personne requise.
- (d) aucune donnée existante supprimée ni modifiée silencieusement : test avec données factices.

**#61 (identifiants fournisseurs)** :
- (e) I1 pour `clients/` : plus aucune copie persistante d'identifiant créée ; test avec client de substitution.
- (f) migration contrôlée des copies existantes : décision de la personne, sauvegarde préalable, jamais de suppression par la mise à jour.
- (g) I3 et I4 : déclaration explicite du risque restant en `native`/`hybrid` avec identifiant réel ; refus si la protection annoncée est indisponible.
- (h) isolation effective (S1 ou S2b) : **non critère de cette étape** ; conditionnée à F2 et à l'autorisation de la personne.

**Commun** :
- (i) rejouer la caractérisation sentinelle sur le moteur modifié : lecture, copie, affichage et environnement échouent pour les outils (seulement si (h) est entreprise).

## 8. Effet sur les données et la livraison
Aucune migration implicite, aucun changement de schéma. Toute intervention sur `clients/` ou `backup/` existants est une **action de la personne**. Chaque étape fonctionnelle suit AGENTS.md (version, changelog, livraison, empreinte des données inchangée). La finalisation de la 0.6.0 reste distincte de l'autorisation de publication Marketplace : le risque #61 appelle une **décision explicite avant toute publication publique**.

## 9. Décisions (validées le 26 décembre 2026 : accord sur les cinq points)
1. **#18** : accepter d'écarter le chiffrement et la référence (motifs §4.1) au profit de la suppression manuelle proposée pour les sauvegardes marquées ? (modifie le critère initial de l'issue)
2. **#61, I1** : accepter de ne plus conserver la copie d'identifiant dans `clients/…/config` (identifiant fourni à chaque appel) ? Et pour les copies déjà présentes : les mettre de côté sur demande, jamais automatiquement ?
3. **#61, déclaration du risque** : afficher dans l'interface que `native`/`hybrid` avec identifiant réel exposent l'identifiant aux commandes du modèle ?
4. **F2** (fournisseur factice local, aucun compte) : l'autorisez-vous, pour vérifier le point d'insertion de S2b et la compatibilité de S1 ? (sans cette autorisation, l'isolation effective reste hors d'atteinte et la reprise des expériences avec de vrais fournisseurs reste conditionnée à la déclaration de risque)
5. **Découpage** : créer des issues distinctes pour (e)/(f), (g), (h), en gardant #18 et #61 pour le cadre ?

## 10. Limites de cette note
Un seul hôte (noyau 7.0, Landlock ABI 8, bubblewrap 0.11.1) et des clients de substitution pour les mesures ; rien n'a été essayé avec une session réelle ; les propriétés de renouvellement de jeton et d'emplacements d'identifiants des clients sont des hypothèses. Le code lu peut changer avec la version.

## 11. Suites décidées
Issues distinctes (jalon 0.7.0), #18 et #61 gardées comme cadre : suppression manuelle d'une sauvegarde marquée (#18, critère c) ; fin de la copie d'identifiant conservée dans `clients/` et mise à l'écart sur demande (e, f) ; déclaration du risque en `native`/`hybrid` (g) ; vérification du point d'insertion avec un fournisseur factice local, F2 (h). F2 reste sans compte ni appel réel ; aucune hypothèse sur un client réel n'est confirmée avant ses résultats.
