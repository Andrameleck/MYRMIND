# #61 — Information publique de sécurité : proposition, `SECURITY.md` et options pour la version distribuée

Statut : **proposition documentée ; l'option A (information dans le dépôt) est préparée dans `SECURITY.md` et le README racine (PR en attente de validation), avec la formulation de l'état réel : le signalement privé est vérifié désactivé le 23 décembre 2026, donc non présenté comme disponible**, corrigée après examen. Rien n'est publié. **Quatre états à ne pas confondre** : (1) *préparé dans une PR* (`SECURITY.md` et une ligne du README racine, PR #97) ; (2) *intégré dans `dev`* (après fusion) ; (3) *visible sur la branche publique de référence* (`main`, seulement à la demande explicite du mainteneur) ; (4) *distribué dans le Marketplace* (la page de la galerie reprend le README embarqué : nouvelle publication, décision distincte). Un avertissement intégré dans `dev` n'est donc pas connu des utilisateurs du Marketplace. Aucune action sur le Marketplace. Sources : F0 (`securite-identifiants-61-f0.md`), F1 (`securite-identifiants-61-f1.md`), F1b (`securite-identifiants-61-f1b-resultats.md`), investigations D0 (`investigations-documentaires-d0.md`), `strategie-documentation-versionnee-et-publication.md`.

## 1. Ce qui peut être dit, et avec quelle force

| Rubrique | Énoncé proposé | Niveau |
|---|---|---|
| Périmètre de #61 | Lorsqu'un client d'abonnement (Claude Code, Codex) est autorisé à utiliser ses propres outils (modalités **hybrid** et **native**), les outils lancés par le client peuvent, dans l'architecture actuelle, se trouver dans la même enceinte et sous la même identité que lui. | observé (F0, client de substitution) |
| Sentinelles, client de substitution | 264 cellules mesurées (F0) avec des secrets **sentinelles** : lecture, copie, affichage, liste et **écriture** du fichier de connexion du client, lecture de son environnement et de sa ligne de commande par `/proc` étaient **possibles** pour un outil ; `/proc/<client>/mem` et `ptrace` étaient refusés **sur cet hôte** (cause probable non vérifiée : `ptrace_scope`). | observé, un hôte |
| Clients réels non authentifiés | Sans compte ni réseau, les clients réels tentent des accès réseau et lisent leur fichier de connexion dès les commandes d'état (F1b, versions Codex 0.172.0 et Claude Code 2.1.332). | observé, dans l'enceinte seulement |
| Session réelle | Le comportement **dans une session connectée réelle n'a pas été évalué**. Les expériences n'ont volontairement utilisé **aucun identifiant réel** : l'absence de fuite réelle observée n'est **pas** une preuve d'absence de risque. | non évalué |
| Prototypes de séparation (F1, client de substitution, cet hôte) | **S2a** (enceintes imbriquées) : non réalisable sur l'hôte testé (création d'espace de noms refusée) ; **S2b** (enceinte d'outil distincte sous superviseur) : ferme les voies mesurées *dans le périmètre du prototype*, sans valeur de garantie générale ; **S2c** (Landlock sur l'outil) : ferme les voies de fichier et de réseau évaluées, avec des résultats qui dépendent des restrictions retenues ; **S2d** (confinement natif de Codex) : **laisse des voies résiduelles** (la lecture du fichier d'identifiants reste possible). **Aucun de ces prototypes n'est intégré** à la version distribuée. | observé, non livré |
| Limite de `managed` | `managed` (clients sans outils propres) n'est **pas** une garantie générale de sécurité ; son effet dans un client réel n'a pas été vérifié par F0. L'absence d'accès direct au réseau externe n'exclut pas la transmission par le canal autorisé vers le fournisseur ; la copie privée n'est pas une isolation complète. | conception / non vérifié |
| Précautions raisonnables | Garder le niveau le plus restrictif (défaut) tant que les outils d'un client ne sont pas nécessaires ; ne pas élever le niveau sur un poste ou un compte dont l'exposition serait grave ; préférer un compte et un abonnement dédiés ; ne pas laisser de secrets dans les projets ; renouveler la connexion d'un client en cas de doute. | recommandation |
| Investigations en cours | choix d'une architecture de séparation, évaluation en session avec un fournisseur simulé (étude de faisabilité), séparation par identité système (F2, protocole à valider). | état |

À ne pas écrire : « sécurisé », « corrigé », « aucun risque » ; que `managed` garantit la sécurité ; que d'autres versions que la 0.6.0 sont exposées (ou non) de la même façon (seule la 0.6.0 a été reproduite).

### Noms des niveaux selon la version
- **0.6.0 (distribuée)** : « Project only », « Approve for me », « Full access » ; le texte de « Full access » (« No sandbox, no approval… ») **ne décrit pas** l'architecture actuelle et celui du consentement ne mentionne pas #61.
- **0.6.1 (livraison locale, non publiée)** : « Managed access », « Hybrid access allowed », « Native access allowed » (mêmes identifiants `project`, `auto`, `full`).
L'avertissement public nomme les deux jeux de noms tant que la 0.6.0 reste la version distribuée.

## 2. Avertissement public (texte concis proposé, en anglais)

> **Known limit on credentials (issue #61).** MYRMIND lets you run Claude Code or Codex with their own tools (permission levels *Approve for me* / *Full access* in 0.6.0; *Hybrid access allowed* / *Native access allowed* from 0.6.1). In tests with a stand-in client and synthetic secrets, a tool started by the client could read and modify the client's login file and read its environment. Real, unauthenticated Claude Code and Codex clients were also observed attempting network access. What happens in a real signed-in session has **not** been evaluated, and the tests deliberately used no real credential, so the absence of an observed leak is not evidence that there is no risk. Separation prototypes exist; none is part of MYRMIND. The default level (*Project only* / *Managed access*) gives clients no tools, which is not a general guarantee of safety. Until this is resolved: keep the default level unless you need a client's own tools, do not raise it on a machine or account whose exposure would be serious, keep secrets out of the projects you open, and renew a client's login if in doubt. The sandbox has no direct external network access, but data can still travel through the authorised channel to your provider; the private project copy is not a full isolation.

Emplacements possibles (le README racine et `SECURITY.md` dans la PR #97 ; les autres non modifiés) : README racine, `SECURITY.md`, CHANGELOG ; la page de la galerie reprend le README embarqué : y figurer exigerait une nouvelle publication, décision distincte.

## 3. `SECURITY.md` : signalement privé via GitHub

État vérifié (API, lecture seule) : le signalement privé de vulnérabilités est **désactivé** sur le dépôt. Je ne modifie aucun réglage du dépôt.

**Comment le mainteneur l'active** : sur GitHub, dépôt `Andrameleck/MYRMIND` → *Settings* → section *Security* (selon l'interface : *Code security* ou *Advanced Security*) → *Private vulnerability reporting* → *Enable*. Les signalements arrivent alors dans l'onglet *Security* → *Advisories*, où les échanges restent privés ; le mainteneur peut y préparer un correctif avant divulgation. L'intitulé exact des menus peut varier : à confirmer à l'écran.

**Politique finale** : n'est intégrée **qu'après confirmation de l'activation** ; aucun canal fictif, indisponible ou à compléter ne sera publié. Texte prêt à intégrer (le lien utilise la page standard de GitHub, valable une fois la fonction active) :

```markdown
# Security policy

MYRMIND is an experimental project maintained by one person. Please read the known limit below before raising the permission level.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**. Please do not open a public issue for a vulnerability and do not post credentials or tokens anywhere.

Include: the MYRMIND version, your operating system, the client (Claude Code or Codex) and its version, the permission level, and steps to reproduce. Use synthetic data only.

This is a best-effort project. I will try to acknowledge reports, but I cannot promise response or fix times, and I cannot offer a support commitment.

## Known limit (issue #61)

[the public warning of the section above]

## Supported versions

Only the latest version on the default development line receives fixes, on a best-effort basis. Older versions, including those already published in the VS Code Marketplace, are not maintained. Security-relevant changes are noted in the CHANGELOG.
```

La « politique de versions prises en charge » ci-dessus est volontairement réaliste (un mainteneur, projet expérimental, aucun délai promis) ; à ajuster par le mainteneur.

## 4. Options pour la version actuellement distribuée (0.6.0, galerie publique)

Faits : niveau par défaut `project` (aucun outil de client) ; le consentement de la 0.6.0 n'évoque pas #61 ; la galerie reprend le README embarqué, donc tout avertissement dans la galerie exige une nouvelle publication ; seule la 0.6.0 a été reproduite ; la procédure de publication des 0.5.x–0.6.0 est inconnue ; le nombre d'utilisateurs concernés n'est pas connu (non relevé).

Critères : gravité potentielle (identifiants d'abonnement : élevée si la voie était exploitable en session réelle, ce qui n'est pas établi) ; plausibilité de l'exposition (exige que l'utilisateur élève le niveau, puis qu'un modèle exécute des outils dans une session réelle ; non évaluée) ; incertitude (grande : session réelle non évaluée) ; exposition par défaut (faible : le défaut est `project`) ; possibilités de réduction ; réversibilité ; coût fonctionnel.

| Option | Réduction du risque | Réversibilité | Coût fonctionnel / autre | Remarques |
|---|---|---|---|---|
| **A. Information publique** (SECURITY.md, README du dépôt, CHANGELOG) | informe ceux qui lisent le dépôt ; n'atteint ni la galerie ni le logiciel installé | totale | non nul : attire l'attention sur la limite, peut inquiéter ; engage le projet sur ce qu'il affirme | à faire ; ce n'est pas une action « sans conséquence » |
| **B. Correctif des textes (0.6.1) puis publication ultérieure** | l'avertissement atteint l'utilisateur au moment d'élever le niveau ; ne ferme pas la voie | une publication est difficilement retirable des machines | décision de publication distincte | #87 prépare la version ; la publication n'est pas décidée |
| **C. Restreindre les modalités concernées** (par exemple hybrid/native désactivées par défaut ou confirmées à chaque usage) | réduit l'exposition de ceux qui élèvent le niveau | réversible par une version ultérieure | retire une capacité ; modifie le moteur ; à concevoir et tester | non décidée |
| **D. Retrait temporaire de la galerie** | arrête de nouvelles installations ; n'enlève pas les installations existantes | à vérifier dans la documentation de la plateforme avant décision | rupture de disponibilité et de confiance ; conditions exactes non établies | **n'est pas écarté** ; on ne peut pas le juger disproportionné sur la seule absence de fuite observée : l'absence d'identifiant réel dans les expériences rend cette absence peu informative |

Aucune décision de retrait, de restriction ou de publication n'est prise dans cette phase. La décision se fera sur les critères ci-dessus, avec l'état de l'étude du fournisseur simulé.
