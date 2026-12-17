# Bilan — restauration de l'interface historique (0.3.67)

Principe suivi : l'ancienne interface, le nouveau moteur, aucune régression fonctionnelle, aucune complexité technique inutile pour l'utilisateur.

## 1. Ce qui est restauré, à l'identique

Source : le tag `restore/legacy-architecture-2026-12-17`, fichiers `vscode/media/`.

| Composant | Fichier | Écart avec l'historique |
|---|---|---|
| Feuille de style (identité, couleurs, thèmes clair/sombre par variables VS Code, animations, polices) | `main.css` | **aucun** (octet pour octet) |
| Page (en-tête et marque, barre de conversation, menus des modes et des permissions, sélecteurs modèle/effort, pièces jointes, onglets Stats/Wiki/Actions/Réglages, historique) | `index.html` | 8 lignes ajoutées, 4 modifiées |
| Comportement (rendu des bulles, outils, équipes, ruche, citations, glisser-déposer, collage, historique, quotas, fournisseurs, modèles, compétences) | `main.js` | 59 lignes ajoutées, 51 retirées sur 1 080 |
| Icônes, logo, polices | `agent.svg`, `icon.svg`, `logo.*`, `fonts/` | aucun |

## 2. Adaptations au nouveau moteur

`vscode/panel.js` parle à la page dans le format historique (conversation, requêtes, agents avec consommation, fils de discussion, ruche, historique, configuration, quotas) construit **uniquement** à partir de ce que le moteur sait (missions, tâches, messages, activations, revendications). La page ne connaît pas le moteur.

- Quatre modes : Solo, Délégation, Équipe, Ruche, choisis dans le même menu ; toute exécution passe par `app/cli.mjs`.
- Modèle : option « Automatic (routing) » en tête de liste ; un modèle choisi à la main est une préférence (repli possible sur un autre accès déclaré, sauf politique « fixed »).
- Permissions : les trois niveaux historiques sont ceux que le moteur applique (`project` → géré ; `auto` → géré + hybride ; `full` → + natif). Élargir demande une confirmation modale ; jamais de changement silencieux.
- Réglages : sections historiques conservées ; « Orchestrator policy » devient « Instructions for the agents » ; ajouts discrets : **Execution** (politique de choix du modèle, nature de l'accès) et **Memory of this project** (stockage, consentement, sauvegardes, import/export), dans l'onglet Réglages.
- Wiki : pages du Knowledge Engine exportées en Markdown, export PDF/HTML conservé.
- Fils de discussion : messages entre agents du moteur, au format de lecture historique ; la ruche affiche tâches et traces.
- Journal des actions : tableau par appel (agent, action, jetons, coût) issu du journal du moteur ; copie dans le presse-papiers conservée.
- Compétences, profils, clés (jamais relues), quotas : via les services de `app/`.

## 3. Retraits

- **Champ « Test command (optional) »** : absent de la page, du JavaScript, du réglage `curia.testCommand` (supprimé de `package.json`). Les agents choisissent eux-mêmes leur validation (`check`), exécutée dans le bac à sable, jamais sur les conversations/analyses/textes ; la preuve mesurée est jointe au rapport et à la vérification. Le paramètre programmatique `test` reste pour les tests et benchmarks, hors interface.
- Écran d'installation de l'ancien moteur (dsh, forum, « Install skills and forum ») : remplacé par un simple message si Node.js est introuvable.
- Messages de migration, chemins internes, diagnostics : journal « MYRMIND » (OutputChannel) ; notification native pour l'utile (reprise des réglages, limite atteinte, erreurs) ; aucun message de conversation.

## 4. Données

Rien n'est supprimé ni réinitialisé : historiques (importés en lecture seule), connaissances, profils, compétences, fournisseurs, clés, préférences, autorisations.

## 5. Vérifications

- Typecheck propre ; 155 tests (hors simulation) passent ; simulation 10/10 ; paquet Marketplace construit avec le script officiel et contrôlé décompressé (`test-package.mjs`) — ce contrôle a d'ailleurs révélé un fichier non suivi absent du paquet, corrigé avant livraison ; installation locale 0.3.67.
- Test de vue : la page reçoit l'état au format historique, permissions élargies seulement après confirmation, orchestrateur/exécution/modèles enregistrés, une vraie mission Solo (serveur local factice) produit message utilisateur, réponse et requête avec agents, absence de « Test command » dans la page, aucune trace de migration dans la conversation.

## 6. Limites et écarts restants (honnêtes)

- Je n'ai pas pu **voir** l'interface dans VS Code : thèmes clair/sombre et interactions graphiques sont vérifiés par identité du CSS, du HTML (écarts listés) et par tests de protocole, pas par capture d'écran. À contrôler à l'œil après rechargement de la fenêtre.
- Protocoles `anthropic-messages`, `google-generative-ai`, `openai-responses` : le moteur ne les offre pas ; les préréglages correspondants sont listés mais leurs modèles ne sont pas utilisables via API (clients abonnement Claude/Codex : oui).
- L'ancien flux d'approbation de propositions de l'orchestrateur d'équipe n'est pas repris ; les décisions passent par les messages du moteur.
- L'onglet « Forum » historique n'a plus de source propre : il est dérivé des messages du moteur.
- Les outils d'usage historiques (`actions.jsonl`) sont remplacés par le registre par appel.
