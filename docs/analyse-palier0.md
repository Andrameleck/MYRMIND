# Analyse de la cause racine — palier 0 de MYRMIND-BENCH

Date : 18 décembre 2026. Moteur 0.3.68 (commit 7d2d073) → corrections en 0.3.69.

## Ce qui a été observé (journaux des quatre runs réels)
SOLO a produit et vérifié son travail. DÉLÉGATION, ÉQUIPE et RUCHE ont fait **un seul** appel (« organize »), reçu une tâche `csv-cli` portant `requirements.capabilities: ["tools"]`, puis n'ont lancé aucun autre appel et ont fermé la mission `FAILED`. DÉLÉGATION a journalisé huit fois « le parent le fait lui-même ». Aucun journal ne disait pourquoi rien ne s'exécutait.

## Chemin d'exécution, pas à pas
1. **Décomposition.** L'appel d'organisation reçoit `ASK.plan` (`adapters/agent.mjs`) qui demande, pour chaque tâche, « whether it needs tools to look around or run commands (tools) ». Dans le même prompt, la modalité gérée dit « You have no tool and can not run anything. To see files, put their paths in "read" ». Les deux consignes se contredisent : le modèle, qui sait qu'il doit « lancer npm test », répond `tools: true` — réponse raisonnable à la question posée.
2. **Création des tâches.** `planned` traduit `t.tools` en `requirements: { capabilities: ['tools'] }`.
3. **Déclaration des exigences.** `router.mjs` conserve `capabilities` et rien d'autre : pas de notion d'opération.
4. **Registre.** `core/registry.mjs` n'ajoute la capacité `tools` à une ressource que si la modalité n'est pas `managed`. L'accès déclaré (`modalities: ['managed']`) ne produit donc qu'une ressource `m1.low` de capacités `['code']`.
5. **Routage.** `route()`/`eligibility()` rejettent la ressource : « missing capability: tools ». La politique `fixed` (sans repli, voulue) ne propose rien d'autre. `modelFor()` renvoie `undefined`.
6. **Affectation.** `assign()` : `if (model) activations.push(...)` — l'absence de ressource est **ignorée en silence**. Aucun événement, aucune raison.
7. **Boucle.** La tâche reste `ready`. DÉLÉGATION, voyant une tâche prête et peu de gain à déléguer, rédige à chaque tour la même remarque `plan.note` (huit fois). ÉQUIPE recrute un membre qui n'aura aucune activation ; RUCHE s'évalue sans activation.
8. **Fermeture.** Plus rien en vol : `outcome()` donne `FAILED`, sans cause.

## Pourquoi SOLO y échappe
SOLO ne planifie pas : sa tâche `goal` est créée par le moteur avec des exigences vides ; l'agent unique produit ses fichiers par la réponse, lit ce qu'il demande, propose une commande de vérification que le moteur lance. Il utilise exactement les opérations que le moteur offre en modalité gérée.

## Pourquoi les fournisseurs de substitution ne l'ont pas révélé
`runner/stub-provider.mjs` (et les tests existants) répondent toujours `tools: false` dans leurs plans ; les tests de la modalité gérée n'avaient aucun cas où le plan réclame des outils. Les substituts reproduisaient la forme des réponses, pas leur contenu réel. Les nouveaux tests (`scripts/ci/test-capabilities.mjs`) rejouent la réponse réelle anonymisée (une tâche, ses fichiers, `tools: true`) : sur l'ancien code, DÉLÉGATION, ÉQUIPE et RUCHE échouent ; sur le nouveau, elles produisent.

## Hypothèse du rapport de palier 0 : confirmée, avec une précision
Confirmée : exigence `tools` + ressource gérée sans cette capacité. Précision : le défaut n'est pas seulement l'absence de la capacité, c'est la **confusion de trois choses** (outil natif du client, opération du moteur, besoin du modèle) et le **silence** de la chaîne devant une tâche sans configuration.

## Corrections
- `core/operations.mjs` : la matrice (voir `docs/capacites.md`) ; `registry` donne aux ressources leurs `operations` ; `router` vérifie `requirements.operations` et motive le rejet (« missing operation: … »).
- Planificateur : liste des opérations offertes dans le prompt ; champ `needs` ; l'ancien `tools` lu comme `read`+`check` ; un besoin d'outil natif (`search`, `shell`) reste une capacité `tools`.
- `task.unplace` (engine seul) / événement `task.unplaceable` : une fois, avec toutes les raisons ; la tâche attend ; plus de boucle ; aucun droit élargi ; routage fixe respecté.
- DÉLÉGATION : la même remarque de plan n'est plus répétée.
- Livraison / validation interne / évaluation externe / acceptation : exposées par tâche (`delivery`), et le résultat du contrôle lancé par le moteur est capitalisé en affirmation `result`.

## Ce qui n'est pas corrigé
- Reformulation ou découpe automatique d'une tâche impossible à placer : elle attend une personne ou un nouveau plan.
- SOLO reste `WAITING_USER` quand la tâche n'a que la voie « utilisateur » : c'est maintenant explicite (livré, validé en interne, en attente d'acceptation).
- Les substituts du banc n'émettaient pas `tools: true` : le banc doit désormais en émettre (voir MYRMIND-BENCH).
