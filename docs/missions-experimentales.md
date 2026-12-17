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

## Limites connues

- **Écriture directe dans le projet.** Travaillez sous Git ; la restauration depuis `backup/` est manuelle.
- **Linux seulement** pour les tests et les abonnements (bubblewrap). Ailleurs : accès `openai` et validation par vous.
- **Tests** : seuls les outils de `/usr` sont visibles (pas un Node installé par nvm ni un environnement conda), sans réseau.
- **Gros projets** : le modèle voit la liste des fichiers (800 au plus) et demande ceux qu'il veut (60 ko par fichier) ; il ne cherche pas dans le code.
- **Client Codex** : seule la version 0.172.0 est acceptée, celle dont le confinement a été vérifié.
- **Arrêt de VS Code** pendant une mission : les appels en cours sont perdus, la mission se reprend avec « Resume ».
- **Plafonds** : un appel parti peut dépasser le budget de tokens.
- **Preuves par référence.** Une assertion qui cite un fichier ou une source devient `supported` sans que le moteur vérifie que la référence existe ni qu'elle démontre quoi que ce soit. Correction prévue :
  1. exiger pour un fichier son empreinte et les lignes citées, vérifiées par le moteur (existence, et `stale` au changement) ;
  2. laisser l'assertion `candidate` tant que la pertinence n'a pas été jugée par un autre agent, un test ou vous.
  Les agents réels ne citent aujourd'hui que des rapports, donc leurs leçons restent `candidate`.
- **Jamais essayé avec un vrai fournisseur** : les modalités native et hybrid, la reprise de session réelle, les décisions d'organisation par un vrai modèle, le client Claude. Tout est testé avec des modèles de substitution et un faux fournisseur local ; voir le [bilan](bilan-version-experimentale.md).
- **Panneau** : vérifié dans un navigateur avec les données simulées (rendu, onglets, messages envoyés) ; son aspect avec les thèmes de VS Code et son comportement dans l'extension installée restent à constater par vous.
