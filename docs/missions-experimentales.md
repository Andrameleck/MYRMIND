# Missions expérimentales : mode d'emploi

Le nouveau socle est utilisable depuis l'extension, à côté des quatre modes existants, qui restent inchangés et servent de repli.

## Activer

1. Réglage `curia.experimental.newCore` : activé.
2. Déclarer au moins un accès dans `curia.experimental.accesses` (réglages utilisateur) :

```jsonc
[
  // Modèle local ou serveur compatible (Ollama, LM Studio, offre gratuite, API)
  { "id": "local", "backend": "openai", "model": "nom-du-modele", "baseURL": "http://localhost:11434/v1" },
  // Abonnement Codex, avec une connexion propre à MYRMIND
  { "id": "codex", "backend": "codex", "model": "gpt-6.1-sol", "effort": "low" },
  // Abonnement Claude (non vérifié avec un appel réel)
  { "id": "claude", "backend": "claude", "model": "sonnet" }
]
```

3. Pour un abonnement, créer la connexion propre à MYRMIND, une fois :
   - `CODEX_HOME=~/.local/share/myrmind/codex-home codex login`
   - `CLAUDE_CONFIG_DIR=~/.local/share/myrmind/claude-config claude auth login`
4. Commande « MYRMIND: Experimental mission (new core) ».

Le premier accès admissible est utilisé. Pour un accès payant, c'est vous qui le déclarez : rien ne bascule vers lui de soi-même.

## Le panneau

Six onglets, les mêmes pour les quatre organisations ; seul le cadre « organisation » de l'onglet Mission change.

| Onglet | Contenu |
|---|---|
| Mission | mode, modalité, politique de routage, objectif, test ; Démarrer / **Pause** / **Stop** ; journal en direct ; tâches (accepter, refuser, répondre, rouvrir) ; cadre propre à l'organisation |
| Agents & tâches | chaque agent (rôle, état, poste ou profil, configuration, ce qu'il fait, ce qu'il tient, appels) et les tâches |
| Communications | les échanges entre agents, par fil |
| Knowledge | les assertions du wiki, leur statut, leur portée |
| Resources | budget (tokens pondérés, appels, simultanéité), mesures par source, appels et leur routage |
| Configuration | accès (modèle, effort, **modalités**), politique de routage, sessions, **qui décide l'organisation**, estimation de délégation, budgets — enregistrés dans vos réglages |

**Pause** annule les appels en cours et laisse la mission ouverte (**Resume** la reprend). **Stop** la clôt.

## Trois façons d'agir (modalités)

- **managed** : le modèle propose, MYRMIND exécute (fichiers, tests). Fonctionne avec tout modèle, même sans outils.
- **native** : le client (Codex, Claude) utilise ses propres outils, dans une **copie privée** du projet, à l'intérieur du bac à sable de MYRMIND. Ce qu'il a changé est comparé à l'original ; seul ce que la tâche peut écrire est gardé, le reste n'est pas appliqué et met la tâche en quarantaine.
- **hybrid** : ses outils pour explorer et exécuter, MYRMIND pour modifier.

`curia.experimental.modality` (ou le menu de l'onglet Mission) fixe la modalité ; `auto` laisse le routeur choisir parmi ce que chaque accès offre (`modalities`). Une tâche qui demande des outils n'est routée que vers native ou hybrid.

## Qui décide l'organisation

`curia.experimental.cognition` : pour `team`, `hive`, `delegation`, `rules` (déterministe seul), `adaptive` (par défaut : un modèle est sollicité quand la situation est incertaine, au plus `maxSteers` / `maxDecisions` fois), `always`.

- **Team** : l'orchestrateur reçoit la situation et donne des ordres (recruter, affecter, transférer, renforcer, libérer, annuler, assister, arbitrer, terminer). Chaque ordre est vérifié selon son sens (tâche ouverte, membre éligible, configuration déclarée, quatre membres au plus) puis soumis aux règles du moteur ; un ordre refusé est journalisé avec sa raison. Il est sollicité si un besoin n'est pas couvert, si une tâche est refusée plusieurs fois, ou pour un arbitrage ; sinon les règles agissent seules.
- **Hive** : aucun chef. Un agent dont le choix est ambigu (écart d'utilité faible, forte incertitude) peut décider lui-même avec un modèle : choisir une action, proposer une tâche, interroger ou informer un pair, se mettre en repos. Sinon sa règle de seuils décide, sans appel.
- **Delegation** : le parent estime ce que la délégation fait gagner (temps) contre ce qu'elle coûte (appel de planification, mise en contexte de chaque sous-agent) et note ses chiffres. Il fait seul ce qui ne vaut pas d'être délégué. Une tâche refusée trois fois est redécoupée par lui. La jointure vérifie la forme des résultats, la base, les conflits de fichiers et le périmètre.

## Ce qui se passe

- En **managed**, le modèle n'a aucun outil : il demande des fichiers, propose leur nouveau contenu ; MYRMIND l'écrit dans le périmètre de la tâche.
- Avec une commande de test, elle s'exécute sur une copie du projet, sans réseau, et fait preuve. Sans elle, vous acceptez ou refusez (Solo), ou un autre agent relit (les autres modes).
- Tout est dans `.myrmind/` du projet : journal, connaissances communes aux missions, textes échangés, sessions des clients, et la version remplacée de chaque fichier (`backup/`).
- Les fichiers qui ressemblent à des secrets (`.env`, clés, `auth.json`) ne sont ni montrés ni écrits.
- Les clients Codex et Claude gardent leurs sessions dans le projet et les reprennent par leur identifiant quand la politique `sessions` le demande.

## La mémoire du projet

La mémoire cumulative (connaissances, journaux, agents, reprise, métriques) **appartient au projet**, pas à l'installation de l'extension. Rien n'est créé dans votre projet sans votre accord.

- **Premier usage** : une notification demande « Créer .myrmind/ dans votre projet ? » avec *Autoriser*, *Refuser*, *Plus tard*. Le choix est retenu par projet (et par racine dans un espace de travail à plusieurs projets). *Refuser* n'est pas redemandé ; *Plus tard* l'est une fois par session.
- **Autoriser** : données dans `<projet>/.myrmind/`. **Refuser ou plus tard** : données dans `~/.local/share/myrmind/projects/<identité>/` (hors dépôt, hors répertoire de l'extension). **Un même consentement pour toute l'extension** : Solo, Delegation, Team et Hive (moteur d'origine) et les nouvelles missions posent la même question, retiennent la même réponse et écrivent au même endroit (leur wiki de conversation est dans l'emplacement autorisé, jamais ailleurs).
- **Identité** : quatre choses distinctes. La *mémoire* a un UUID persistant (`u-…`), écrit dans le registre et dans `store.json` ; la *copie de travail* est son chemin réel ; le *dépôt distant* et le *premier commit* ne sont que des indices (pour proposer un rattachement), jamais une clé ; l'*emplacement physique* est le dossier des données. Deux clones d'un même dépôt ont donc deux mémoires. Un dossier déplacé avec son `.myrmind/` retrouve sa mémoire (dossier d'origine disparu) ; un dossier **dupliqué** (l'original existe encore) reçoit sa propre identité et le dit. Hors du projet, un projet déplacé ne retrouve **pas** sa mémoire tout seul : le panneau propose les mémoires que plus aucune copie ne revendique (« Link it to this project ») ; si le projet a déjà une mémoire, elle est d'abord copiée dans `~/.local/share/myrmind/replaced/` et la confirmation est exigée.
- **Projet avec un `.myrmind/` d'une ancienne version** (wiki, `current`, base) : la question devient « Un dossier .myrmind/ existe déjà… Continuer à l'utiliser ? ». *Refuser* ne supprime rien, n'écrit plus rien dans ce dossier et ne le recrée jamais ; l'extension propose de **copier** les données vers le stockage externe (copie vérifiée fichier par fichier, original intact).
- **Contenu** : `core.sqlite` (base du Knowledge Engine, journal, agents, états de reprise, métriques), `knowledge/` (wiki Markdown), `config.json` (configuration du projet, jamais un identifiant), `store.json` (format et identité, sans chemin), `backups/` (copies cohérentes), `runs/`, `backup/`. Les homes des clients Codex/Claude, qui peuvent contenir une connexion, sont **hors du projet**.
- **Git** : MYRMIND ne modifie jamais le `.gitignore` du projet. Une règle propre au dossier `.myrmind/.gitignore` suit la politique choisie : *rien partagé* (défaut), *partager connaissances et configuration* (la base, les journaux, les sessions, les caches restent privés), ou *aucune règle* (déconseillé, avec avertissement si des données privées pourraient être commitées).
- **Pérennité** : le schéma de la base a sa propre version (6). Une base plus ancienne est migrée après une copie cohérente, en une transaction vérifiée ; un échec laisse la base intacte. Une version plus ancienne de MYRMIND ne touche jamais une base plus récente. Rien n'est réinitialisé à cause d'une version.
- **Sauvegarde, restauration, export, import** (onglet Configuration, « Memory of this project ») : une restauration garde d'abord ce qu'elle remplace ; l'export Markdown garde la provenance (auteur, mission, conditions, preuves, liens) ; l'import n'accepte rien comme validé : tout arrive en `candidate`, avec l'origine en rapport.
- **Protection** : les agents n'écrivent jamais dans `.myrmind/` (chemin refusé, absent de la copie privée des clients à outils) ; wiki, preuves, journaux, budgets passent par les services du socle.
- **Preuves** : trois choses distinctes. La *pertinence* (la référence concerne-t-elle l'assertion ?), la *validité* (l'assertion est-elle établie ? son statut) et l'*étendue* (ce qui a réellement été montré : `executed`, `fingerprint`, `judged`, `cited`, `reported`). Un fichier ou une source cités par un agent ne soutiennent rien tant qu'un autre que leur auteur (un autre agent, ou vous) n'a pas jugé la référence pertinente (onglet Knowledge : *Relevant* / *Not relevant*). **Exception déterministe** : une assertion de type `fact` qui déclare un fichier et dit seulement qu'il *contient* des littéraux cités (entre accents graves ou guillemets), en une phrase courte et sans raisonnement autour. Le moteur lit le fichier ; si l'empreinte est la déclarée et si chaque littéral s'y trouve, il attache sa propre preuve (pertinente sans juge, étendue `fingerprint` : le fichier contient ces littéraux). Elle ne soutient **pas** une interprétation (« donc robuste », une méthode, une décision, une hypothèse) : celles-ci restent `candidate` jusqu'à un jugement. Solo capitalise ainsi des observations factuelles vérifiées sans second agent ni humain ; jamais `validated` par ce chemin. Si le fichier change, l'assertion devient `stale`.

## Limites connues

- **Écriture directe dans le projet.** Travaillez sous Git ; la restauration depuis `backup/` est manuelle.
- **Linux seulement** pour les tests et les abonnements (bubblewrap). Ailleurs : accès `openai` et validation par vous.
- **Tests** : seuls les outils de `/usr` sont visibles (pas un Node installé par nvm ni un environnement conda), sans réseau.
- **Gros projets** : le modèle voit la liste des fichiers (800 au plus) et demande ceux qu'il veut (60 ko par fichier) ; il ne cherche pas dans le code.
- **Client Codex** : seule la version 0.172.0 est acceptée, celle dont le confinement a été vérifié.
- **Arrêt de VS Code** pendant une mission : les appels en cours sont perdus, la mission se reprend avec « Resume ».
- **Plafonds** : un appel parti peut dépasser le budget de tokens.
- **Anciens modes** : leur comportement cognitif et organisationnel est inchangé ; seul leur stockage suit le consentement commun, **sans seconde question**. Leurs tickets, spécifications, état du Hive, leçons, pièces jointes et journaux d'actions (`actions.jsonl`, `usage.jsonl`) sont dans `<mémoire>/scratch/` (dans `.myrmind/` ou à l'extérieur, selon votre choix). Un `.scratch/` existant est copié une fois (vérifié) et jamais supprimé. Les discussions brutes du forum vont dans `<mémoire>/forum/` (privées par défaut, `.forum/` existant copié une fois, jamais supprimé) ; leurs connaissances utiles passent par le wiki. Les agents lisent et écrivent le wiki par les outils `wiki_read` / `wiki_write` de MYRMIND (pas de permission d'écriture hors du projet, pas de secret, taille limitée) ; un client natif en Solo avec mémoire externe n'écrit pas le wiki. Inventaire complet : [inventaire-donnees-internes.md](inventaire-donnees-internes.md).
- **Jamais essayé avec un vrai fournisseur** : les modalités native et hybrid, la reprise de session réelle, les décisions d'organisation par un vrai modèle, le client Claude. Tout est testé avec des modèles de substitution et un faux fournisseur local ; voir le [bilan](bilan-version-experimentale.md).
- **Panneau** : vérifié dans un navigateur avec les données simulées (rendu, onglets, messages envoyés) ; son aspect avec les thèmes de VS Code et son comportement dans l'extension installée restent à constater par vous.
