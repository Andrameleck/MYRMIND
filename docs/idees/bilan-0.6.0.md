# Bilan préparatoire du jalon 0.6.0 (23 décembre 2026)

Document de préparation, **pas une clôture** : le jalon 0.6.0 et l'issue #37 restent ouverts jusqu'à la validation finale de la personne. Il distingue ce qui est **vérifié** (tests, mesures, journaux) de ce qui **reste à vérifier**. Aucun appel réel n'a servi à le rédiger.

Intitulé du jalon : « Premières optimisations mesurables du contexte transmis aux modèles (phase 2 d'ADAPTIVE) ». Version installée au moment de la rédaction : voir §8.

## 1. Critères du jalon, un par un

| Issue | Objet | Implémentation | Critères de l'issue | Économie mesurée |
|---|---|---|---|---|
| #28 | Ordre stable des blocs du contexte (`context`) | livrée, `off` par défaut | satisfaits | **non** : sonde 1A négative (aucun cache attribuable au contenu, aucun effet de l'ordre stable) |
| #29 | Sélection du code selon le besoin de l'action (`selection`) | livrée, `off` par défaut | satisfaits | **non évaluée** : faible exposition (4 appels `reply` sur 81 dans les journaux, tous TEAM) |
| #30 | Transmission différentielle (`differential`) | livrée, `off` par défaut (`repair` seul) | satisfaits | **nulle à ce jour** : aucun fournisseur réel ne déclare la conservation du contexte, donc rien d'applicable |
| #31 | Validation par comparaison `off` / `observe` / `on` | outillage et protocole livrés | satisfaits pour la partie sans appel ; comparaison réelle `off` contre `on` : **résultat négatif** (#28) ou **non évaluée** (#29) ; qualité et dispersion **non évaluées** | aucune économie déclarée (`economy.claimed: false`) |
| #35 | Stabiliser les tests HIVE (dépendance à l'horloge) | livrée | satisfaits | sans objet |
| #56 | Enregistrement de la transmission différentielle | livrée | satisfaits | sans objet |
| #37 | Vivacité de HIVE | caractérisation (#62, fusionnée) ; correction de la patience (PR #65) | **en cours de validation** | sans objet |

**Lecture honnête du critère « mesurables »** : les optimisations sont **implémentées, instrumentées et désactivées par défaut** ; aucune n'a démontré d'économie. Le résultat de #31 est un **résultat négatif documenté**, pas une validation. Le protocole propose de clore #31 ainsi ; la décision appartient à la personne. Les textes d'hypothèse d'économie de #28 et #29 restent des estimations non confirmées.

## 2. Fonctionnalités effectivement disponibles
- Quatre organisations (SOLO, DELEGATION, TEAM, HIVE) et les modalités d'accès `native`, `hybrid`, `managed`.
- ADAPTIVE : trois mécanismes implémentés (`context`, `selection`, `differential`), chacun `off` / `observe` / `on`, **tous `off` par défaut** ; trois non implémentés (`routing`, `estimation`, `verification`) et refusés en `on`.
- Préservation des données : détection des fichiers illisibles (mis de côté, jamais écrasés), déplacement des données sans perte, contrôle d'empreinte à chaque livraison (`scripts/deliver.sh`).
- HIVE : patience du runtime mesurée en occasions d'agir, suspension reprenable pour inactivité, interruption par pause ou arrêt (PR #65, version 0.5.7).
- Outils de banc hors moteur : rejeu de prompts, caractérisation de la vivacité, sonde du cache fournisseur.

## 3. Résultats expérimentaux
**Positifs (vérifiés)** : `off` et `observe` identiques à l'octet (10 sur 10) ; prévision du préfixe exacte (7 sur 7) ; tests de missions HIVE désormais déterministes ; correction de la patience de HIVE : arrêts prématurés à un agent de 6–19 % à 2–4 %, de 40–79 % à 2 % en réceptivité très faible, 60 créneaux consécutifs sur 60 en succès (avant : 30 sur 60), à appels, agents, époques et temps de mission équivalents au contrefactuel de patience très large — **avec un modèle de substitution, temps accéléré**.

**Négatifs (vérifiés)** : sonde 1A (15 appels, 397 423,6 jetons pondérés sur 400 000, un fournisseur, effort bas) : aucun cache attribuable au contenu, aucun effet de l'ordre stable ; estimation d'entrée sous-évaluée de 18,8 % ; le client ajoute ≈ 10 600 jetons par appel. Rectification : la caractérisation initiale de #62 (31–63 % d'arrêts prématurés) surestimait à cause d'une grille de départs trop groupés ; le taux est de 6–19 %, l'effet de la durée des appels n'est pas établi (p = 0,11). Historique conservé.

**Non évalués** : qualité (valeur vérifiée) et reprises sous `on` ; dispersion entre répétitions ; #29 en conditions réelles ; autre fournisseur, sessions persistantes ; coût de l'orchestration contre un client natif (#58).

## 4. Implémenté mais non validé avec de vrais modèles
La patience de HIVE (substitut seulement) ; `selection` (#29) et `differential` (#30) ; la reprise d'une mission suspendue avec un vrai client ; la détection de secrets sur de vraies sorties au-delà des tests ; toute la comparaison #58 (protocole et tâches seulement, aucune exécution ; P1a bloquée).

## 5. Limitations par organisation
- **HIVE** : risque résiduel de 1 % par période d'inactivité = **estimation conditionnelle au modèle de tirage**, non une garantie mesurée ; ≈ 2 % de missions suspendues (reprenables) en réceptivité normale sur le banc ; une intention de repos décidée par un modèle est traitée comme un blocage structurel (mission close avec la cause `structural`) ; graine 0 en production ; refus d'appel hors budget : attente historique de 40 tours ; l'interface n'affiche pas encore l'état `SUSPENDED`.
- **TEAM** : seule organisation où des `reply` ont été observés (4) ; aucune mesure de vivacité propre ; attente historique de 40 tours.
- **SOLO** : sert de référence du protocole #58 ; attente historique de 40 tours inchangée ; son coût face aux clients natifs n'est pas mesuré.
- **DELEGATION** : l'orchestrateur répond aux sous-agents bloqués ; rien n'est établi hors tests de décision ; attente historique inchangée.

## 6. État réel d'ADAPTIVE
Phase 1 (instrumentation, mesures, mode d'observation, preuve admissible) close. Phase 2 : trois mécanismes implémentés et éteints par défaut, aucun gain démontré, aucun mécanisme `on` recommandé. Rien n'est activé sans décision.

## 7. Risques ouverts
- **#16** (bloquant avant tout routage appris) : le taux de réussite brut inclut des observations non admissibles ; le routage appris n'est pas implémenté ; aucun effet tant que `routing` reste non implémenté.
- **#18** (bloquant avant tout partage, export ou synchronisation du dossier de données) : les sauvegardes internes copient tel quel un secret du projet (0600/0700, hors chemins partagés) ; aucune fonction de partage n'est livrée.
- **#61** (sécurité, **à décider avant toute publication publique**) : dans les modalités outillées (`native`, `hybrid`), le fichier de connexion du client est lisible par les commandes lancées à la demande du modèle ; `managed` n'est pas concerné ; note de conception : S2 prioritaire, S1 alternative conditionnée, S3 non exclue, S4 et S6 complémentaires ; aucune modification de sécurité ni connexion réelle autorisées pour l'instant ; P1a bloquée.
- **Dépendances externes** : tous les résultats d'économie concernent un seul fournisseur et un seul réglage.

## 8. Livraison et préservation des données
Chaque mise à jour fonctionnelle de ce stade a été livrée par `scripts/deliver.sh` (suite complète, typecheck, VSIX autonome vérifié, empreinte des données utilisateur avant et après, installation, version installée vérifiée) : aucune donnée utilisateur modifiée, aucune migration de schéma depuis 0.5.x. Le motif d'une suspension est écrit par un événement du journal déjà connu des versions antérieures. Le VSIX est dans `dist/` (jamais supprimé, jamais dans Git). Version installée : 0.5.7 (PR #65 non encore fusionnée). **Non vérifié** : le comportement avec de vrais modèles ; l'état propre à VS Code (workspaceState, globalState, secrets) est hors du périmètre de contrôle.

## 9. Finalisation fonctionnelle et publication publique : deux décisions distinctes
- **Finaliser la 0.6.0 fonctionnellement** : fusion de #65, validation de #37, décision de clôture de #31 (résultat négatif documenté), puis passage de la version à `0.6.0`, tag `v0.6.0` : **seulement sur validation de la personne**. Rien de cela n'est fait.
- **Publier** (Marketplace, release publique) : **autorisation explicite séparée**, par `publish.yml` lancé à la main (`docs/publication.md`) ; décision préalable explicite sur le risque **#61**. Aucune publication, aucun tag, aucune modification de `main` n'a été faite.

## 10. Décisions attendues
1. Fusionner #65 (commit exact à valider) et valider #37 (ou demander des corrections).
2. Clore #31 en résultat négatif documenté, ou la laisser ouverte.
3. Conditions de réouverture de #28 et #29 ; sort de #30 sans fournisseur déclarant la conservation du contexte.
4. Pour #61 : solution(s) à étudier d'abord (S2, S1, S3), avant toute publication.
5. Figer ou non l'énoncé #49 (concordance vérifiée, voir `taches-58-redaction.md`).
