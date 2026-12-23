# #61 — Information publique de sécurité : proposition, `SECURITY.md` et options pour la version distribuée

Statut : **proposition pour validation**. Rien n'est publié ; aucun fichier racine (`SECURITY.md`, README) n'est modifié ; **aucune action sur le Marketplace**. Sources : F0 (`securite-identifiants-61-f0.md`), F1 (`securite-identifiants-61-f1.md`), F1b (`securite-identifiants-61-f1b-resultats.md`), investigations D0 (`investigations-documentaires-d0.md`), `strategie-documentation-versionnee-et-publication.md`.

## 1. Ce qui peut être dit, et avec quelle force

| Rubrique | Énoncé proposé | Niveau |
|---|---|---|
| Périmètre de #61 | Lorsqu'un client d'abonnement (Claude Code, Codex) est autorisé à utiliser ses propres outils (modalités **hybrid** et **native**, niveaux `auto` et `full`), les outils lancés par le client peuvent, dans l'architecture actuelle, se trouver dans la même enceinte et sous la même identité que lui. | observé (F0) |
| Observations | Avec un **client de substitution** et des **sentinelles** (aucun identifiant réel), 264 cellules ont été mesurées (F0) : lecture, copie, affichage, liste et **écriture** du fichier de connexion du client, lecture de l'environnement et de la ligne de commande du client par `/proc` étaient **possibles** pour un outil ; `/proc/<client>/mem` et `ptrace` étaient refusés **sur cet hôte** (cause probable non vérifiée : `ptrace_scope`). | observé, un hôte, un client de substitution |
| Absence de fuite réelle | **Aucune fuite d'identifiant réel n'a été observée** : les expériences n'ont utilisé aucun identifiant réel ni compte ; on ne peut donc rien dire d'une fuite chez un utilisateur, ni dans un sens ni dans l'autre. | factuel |
| Clients réels | Les clients réels, sans compte ni réseau, ne sont pas silencieux sur le réseau et lisent leur fichier de connexion dès les commandes d'état (F1b). Le comportement **dans une session connectée réelle n'a pas été évalué**. | observé (F1b) / non évalué |
| Prototypes | Des prototypes de séparation (S2b, S2c, S2d) ferment les voies mesurées sur le client de substitution (F1) ; **ils ne sont pas intégrés** à MYRMIND. | observé, non livré |
| Limite des garanties actuelles | `managed` ne donne **pas** une garantie générale de sécurité : c'est la modalité où les clients n'ont pas d'outils propres (à confirmer dans un client réel, non vérifié par F0). L'absence d'accès direct au réseau externe n'exclut pas la transmission par le canal autorisé vers le fournisseur. La copie privée n'est pas une isolation complète. | conception / non vérifié |
| Précautions raisonnables | Garder le niveau **Managed access** (défaut) tant que vous n'avez pas besoin des outils d'un client ; ne pas élever le niveau sur un poste ou un compte dont l'exposition serait grave ; utiliser un compte et un abonnement dédiés aux essais ; ne pas laisser le projet contenir de secrets ; révoquer/renouveler la connexion d'un client si un doute apparaît ; ne pas y voir un avis de sécurité sur le client lui-même. | recommandation |
| Investigations en cours | Choix d'une architecture de séparation (S2b/S2c/S2d) : non décidé ; évaluation en session réelle : non autorisée à ce jour ; publication de correctifs : non décidée. | état |

À ne pas écrire : « sécurisé », « aucune fuite possible », « corrigé » ; ni que `managed` garantit la sécurité ; ni que les autres versions publiées sont exposées de la même façon (seule la 0.6.0 a été reproduite ; les versions antérieures n'ont pas été testées).

## 2. Proposition de `SECURITY.md` (texte à valider ; en anglais, convention d'un dépôt public)

Le canal de signalement **n'est pas inventé** : l'état actuel du dépôt est « signalement privé de vulnérabilité » **désactivé** (vérifié par l'API GitHub, lecture seule). Le mainteneur doit choisir : (a) activer cette fonction du dépôt (réglage que je ne modifie pas), (b) indiquer une adresse qu'il désigne lui-même, (c) n'indiquer que le suivi public. Le texte ci-dessous laisse l'emplacement vide.

```markdown
# Security policy

MYRMIND is a VS Code extension that runs AI clients and models for you. Please read the known limits below before raising the permission level.

## Reporting a vulnerability

[TO BE DECIDED BY THE MAINTAINER: the private channel to use (for example GitHub's private vulnerability reporting, once enabled, or an address the maintainer designates). Until then, do not publish credentials or exploit details in a public issue.]

Please include: the MYRMIND version, your operating system, the client (Claude Code or Codex) and its version, the permission level, and the steps to reproduce. Use synthetic data; never send real credentials, tokens or private projects.

## Scope and known limit (issue #61)

When a client of your subscription (Claude Code, Codex) is allowed to use its own tools (**Hybrid access allowed** or **Native access allowed**), the tools it starts can, in the current architecture, run in the same sandbox and under the same identity as the client. In tests with a stand-in client and synthetic secrets, such a tool could read, copy and modify the client's login file and read the client's environment. Whether this happens in a real signed-in session has **not** been evaluated. Separation prototypes exist but are **not part of MYRMIND**. **No leak of real credentials has been observed**; no real credential was used in these tests.

**Managed access** (the default) gives clients no tools of their own. It is not a general guarantee of safety.

## What MYRMIND does not promise

- The sandbox has no direct access to the external network, but data can still travel through the authorised channel to your model provider.
- The private copy of a project is not a full isolation.
- MYRMIND's checks on changes are application checks; they do not establish that a change is correct or safe.

## Reasonable precautions

Keep the default level unless you need a client's own tools; do not raise it on a machine or an account whose exposure would be serious; keep secrets out of the projects you open; renew a client's login if you have doubts.

## Supported versions

[TO BE DECIDED BY THE MAINTAINER.]
```

## 3. Options pour la version actuellement distribuée (0.6.0, galerie publique, 19 versions, 0.6.0 du 22 décembre 2026)

Faits : niveau par défaut `project` (managed seul) ; élever le niveau demande un consentement dont le texte de la 0.6.0 **ne mentionne pas** #61 ; la page de la galerie reprend le README embarqué dans le VSIX, donc **un avertissement dans la galerie exige une nouvelle publication** ; seule la 0.6.0 a été reproduite pour F0 ; la procédure de publication des 0.5.x–0.6.0 est inconnue (voir la stratégie de publication).

| Option | Avantages | Risques / limites | Conséquences |
|---|---|---|---|
| **A. Maintenir avec avertissement** (SECURITY.md, README du dépôt, CHANGELOG) | immédiat, réversible, sans action sur la galerie, honnête | l'avertissement n'atteint pas ceux qui n'ouvrent que la galerie ou l'extension ; ne change rien au logiciel installé | à faire quel que soit le reste ; ne suffit pas seul si l'exposition est jugée sérieuse |
| **B. Correction locale puis publication future** (0.6.1 : textes #82 + consentement avec la limite ; éventuellement l'intégration d'une séparation après décision) | l'avertissement atteint l'utilisateur au moment du consentement ; publication seulement sur autorisation | les textes ne corrigent pas la voie ; intégrer une séparation est un chantier fonctionnel (non autorisé, F2–F4 suspendues) ; délai | #82 est déjà préparée (0.6.1) ; la publication reste une décision distincte |
| **C. Restreindre les modalités concernées** (hybrid/native désactivées par défaut même aux niveaux élevés, ou derrière une confirmation par usage) | réduit l'exposition sans attendre une architecture | changement de comportement du moteur (non autorisé aujourd'hui) ; retire une capacité aux utilisateurs ; à concevoir et tester | exige une décision explicite et une version fonctionnelle |
| **D. Retrait temporaire de la galerie** | arrête de nouvelles installations | n'enlève pas les installations existantes ; rupture de confiance et de mises à jour ; les conditions exactes (dépublication, versions masquées) sont **à vérifier dans la documentation de la plateforme avant toute décision** ; disproportionné au regard des observations (sentinelles, client de substitution, aucune fuite réelle) | non recommandé à ce stade ; décision du mainteneur uniquement |

**Évaluation** (sans décision) : A est nécessaire et sans coût ; B est le prolongement naturel de #82 ; C et D ne sont justifiées que si une évaluation en session réelle montrait une exposition effective — ce que rien n'établit aujourd'hui. Aucune de ces actions n'est exécutée par cette proposition, et aucune n'agit sur le Marketplace.

## 4. Prochaines décisions demandées au mainteneur

1. Canal de signalement à indiquer (ou activation du signalement privé du dépôt).
2. Accord sur la formulation de la §1 (en particulier « aucune fuite réelle observée »).
3. Si accord : une PR distincte ajoute `SECURITY.md` et un renvoi dans le README (documentation seule, pas de nouvelle version).
