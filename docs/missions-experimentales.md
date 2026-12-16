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

## Ce qui se passe

- Le modèle n'a aucun outil. Il demande des fichiers, propose leur nouveau contenu ; MYRMIND l'écrit dans le périmètre de la tâche.
- Avec une commande de test, elle s'exécute sur une copie du projet, sans réseau, et fait preuve. Sans elle, vous acceptez ou refusez (Solo), ou un autre agent relit (les autres modes).
- Tout est dans `.myrmind/` du projet : journal, connaissances communes aux missions, textes échangés, et la version remplacée de chaque fichier (`backup/`).
- Les fichiers qui ressemblent à des secrets (`.env`, clés, `auth.json`) ne sont ni montrés ni écrits.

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
- **Pas encore dans le panneau** : reprise de session d'un fournisseur (chaque appel repart du journal et du wiki), choix de politique de routage, parcours du wiki.
