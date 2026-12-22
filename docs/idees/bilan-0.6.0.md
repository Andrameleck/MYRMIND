# Bilan préparatoire du jalon 0.6.0 (23 décembre 2026, actualisé après la fusion de #65)

Document de préparation, **pas une clôture** : le jalon 0.6.0 reste ouvert jusqu'à la validation finale de la personne. Il distingue trois statuts : **résultat expérimental** (mesuré, avec ses conditions), **estimation** (calculée ou déduite, non mesurée directement) et **à vérifier**. Aucun appel réel n'a servi à le rédiger ; tout résultat d'un « modèle de substitution » est une simulation, pas un résultat avec de vrais modèles.

Intitulé du jalon : « Premières optimisations mesurables du contexte transmis aux modèles (phase 2 d'ADAPTIVE) ». Version installée au moment de la rédaction : 0.5.7 (voir §8).

## 1. Critères du jalon, un par un

| Issue | Objet | Implémentation | Critères de l'issue | Économie mesurée |
|---|---|---|---|---|
| #28 | Ordre stable des blocs du contexte (`context`) | livrée, `off` par défaut | satisfaits | **non** : sonde 1A négative (aucun cache attribuable au contenu, aucun effet de l'ordre stable) |
| #29 | Sélection du code selon le besoin de l'action (`selection`) | livrée, `off` par défaut | satisfaits | **non évaluée** : faible exposition (4 appels `reply` sur 81 dans les journaux, tous TEAM) |
| #30 | Transmission différentielle (`differential`) | livrée, `off` par défaut (`repair` seul) | satisfaits | **nulle à ce jour** : aucun fournisseur réel ne déclare la conservation du contexte, donc rien d'applicable |
| #31 | Validation par comparaison `off` / `observe` / `on` | **close** (résultat négatif documenté et validation expérimentale partielle) ; outillage et protocole livrés | satisfaits pour la partie sans appel ; comparaison réelle `off` contre `on` : **résultat négatif** (#28) ou **non évaluée** (#29) ; qualité et dispersion **non évaluées** | aucune économie déclarée (`economy.claimed: false`) |
| #35 | Stabiliser les tests HIVE (dépendance à l'horloge) | livrée | satisfaits | sans objet |
| #56 | Enregistrement de la transmission différentielle | livrée | satisfaits | sans objet |
| #37 | Vivacité de HIVE | caractérisation (#62) et correction de la patience (#65), fusionnées dans `dev` (commit `030f296`) ; validée par la personne **dans son périmètre expérimental** (modèle de substitution) ; issue close | satisfaits dans ce périmètre ; aucune validation avec de vrais modèles | sans objet |

**Lecture honnête du critère « mesurables »** : les optimisations sont **implémentées, instrumentées et désactivées par défaut** ; **aucune économie de jetons n'est démontrée** et **aucune des trois optimisations n'est recommandée en mode `on` par défaut**. #31 est close en résultat négatif documenté et validation expérimentale partielle. Les textes d'hypothèse d'économie de #28 et #29 restent des estimations non confirmées.

## 2. Fonctionnalités effectivement disponibles
- Quatre **organisations** (SOLO, DELEGATION, TEAM, HIVE). Trois **modalités d'exécution** (`native`, `hybrid`, `managed` : ce que le client fait lui-même ou ce que le moteur fait à sa place). Une **politique de session** distincte (réglage `myrmind.sessions`, valeur par défaut `hybrid`, sans rapport avec la modalité du même nom). Ces trois notions ne sont pas interchangeables.
- ADAPTIVE : trois mécanismes implémentés (`context`, `selection`, `differential`), chacun `off` / `observe` / `on`, **tous `off` par défaut** ; trois non implémentés (`routing`, `estimation`, `verification`) et refusés en `on`.
- Préservation des données : détection des fichiers illisibles (mis de côté, jamais écrasés), déplacement des données sans perte, contrôle d'empreinte à chaque livraison (`scripts/deliver.sh`, périmètre au §8).
- HIVE : patience du runtime mesurée en occasions d'agir, suspension reprenable pour inactivité, interruption par pause ou arrêt (PR #65, version 0.5.7).
- Outils de banc hors moteur : rejeu de prompts, caractérisation de la vivacité, sonde du cache fournisseur.

## 3. Résultats expérimentaux, estimations et points non évalués
**Résultats expérimentaux positifs** : `off` et `observe` identiques à l'octet (10 sur 10 rejeux) ; prévision du préfixe exacte (7 sur 7) ; tests de missions HIVE déterministes. **Correction de la patience de HIVE, sur modèle de substitution et temps accéléré (×50, ×20, ×100), sans appel réel** : arrêts prématurés à un agent de 6–19 % à 2–4 % ; de 40–79 % à 2 % en réceptivité très faible ; 60 créneaux consécutifs sur 60 en succès (avant : 30 sur 60) ; appels, agents, époques et temps de mission équivalents au contrefactuel de patience très large. Ces taux ne sont **pas** des taux avec de vrais modèles.

**Résultats expérimentaux négatifs** : sonde 1A (une exécution, 15 appels, 397 423,6 jetons pondérés sur 400 000, un fournisseur, un client, effort bas, ce chemin d'accès) : aucun cache attribuable au contenu, aucun effet de l'ordre stable. **Ce résultat négatif ne se généralise pas** aux sessions persistantes, au client Claude ni aux autres chemins d'accès, qui n'ont pas été testés. Rectification conservée dans l'historique : la caractérisation initiale de #62 (31–63 % d'arrêts prématurés) surestimait à cause d'une grille de départs trop groupés ; le taux est de 6–19 % ; un effet de la durée des appels n'est pas établi (p = 0,11).

**Estimations (non mesurées directement)** : l'entrée estimée par le moteur était inférieure de 18,8 % à l'entrée déclarée ; l'écart d'environ 10 600 jetons par appel attribué au client est un **résidu historique** (entrée déclarée moins contenu estimé), **pas une mesure directe de son surcoût** ; le risque résiduel de 1 % de HIVE est une **probabilité conditionnelle au modèle de tirage**, pas une garantie empirique.

**Non évalués** : qualité (valeur vérifiée) et reprises sous `on` ; dispersion entre répétitions ; #29 en conditions réelles (4 appels `reply` sur 81 observés) ; sessions persistantes, autre fournisseur, client Claude ; coût de l'orchestration contre un client natif (#58 : protocole et deux tâches de calibration figées, aucun essai ; P1a bloquée).

## 4. Implémenté mais non validé avec de vrais modèles
La patience de HIVE (**modèle de substitution seulement**) ; `selection` (#29) et `differential` (#30) ; la reprise d'une mission suspendue avec un vrai client ; la détection de secrets sur de vraies sorties au-delà des tests ; toute la comparaison #58 (protocole et tâches seulement, aucune exécution ; P1a bloquée).

## 5. Limitations par organisation
- **HIVE** : risque résiduel de 1 % par période d'inactivité = **estimation conditionnelle au modèle de tirage**, non une garantie mesurée ; ≈ 2 % de missions suspendues (reprenables) en réceptivité normale sur le banc ; une intention de repos décidée par un modèle est traitée comme un blocage structurel (mission close avec la cause `structural`) ; graine 0 en production ; refus d'appel hors budget : attente historique de 40 tours ; l'interface n'explique pas l'état `SUSPENDED` (non terminée, non en cours, reprenable) : issue de suivi #67 ; le motif de suspension est formulé comme une probabilité conditionnelle d'observer cette succession d'époques sans activation, sous les hypothèses du modèle (corrigé à la finalisation).
- **Repos décidé par un modèle (HIVE)** : traité comme un blocage structurel, **limitation documentée conservée** et non modifiée dans le cadre de #37.
- **TEAM** : seule organisation où des `reply` ont été observés (4) ; aucune mesure de vivacité propre ; attente historique de 40 tours.
- **SOLO** : sert de référence du protocole #58 ; attente historique de 40 tours inchangée ; son coût face aux clients natifs n'est pas mesuré.
- **DELEGATION** : l'orchestrateur répond aux sous-agents bloqués ; rien n'est établi hors tests de décision ; attente historique inchangée.

## 6. État réel d'ADAPTIVE
Phase 1 (instrumentation, mesures, mode d'observation, preuve admissible) close. Phase 2 : trois mécanismes implémentés et éteints par défaut, aucun gain démontré, aucun mécanisme `on` recommandé. Rien n'est activé sans décision.

## 7. Risques ouverts
Les trois risques suivants sont **conservés explicitement**.
- **#16** (bloquant avant tout routage appris) : le taux de réussite brut inclut des observations non admissibles ; le routage appris n'est pas implémenté ; aucun effet tant que `routing` reste non implémenté.
- **#18** (bloquant avant tout partage, export ou synchronisation du dossier de données) : les sauvegardes internes copient tel quel un secret du projet (0600/0700, hors chemins partagés) ; aucune fonction de partage n'est livrée.
- **#61** (sécurité, **à décider avant toute publication publique**) : dans les modalités outillées (modalités d'exécution `native` et `hybrid`), le fichier de connexion du client est lisible par les commandes lancées à la demande du modèle ; la modalité `managed` n'est pas concernée ; note de conception : S2 prioritaire, S1 alternative conditionnée, S3 non exclue, S4 et S6 complémentaires ; aucune modification de sécurité ni connexion réelle autorisées pour l'instant ; P1a bloquée.
- **Portée des résultats d'économie** : un seul fournisseur, un seul client, un seul réglage, une exécution.

## 8. Livraison et préservation des données
Chaque mise à jour fonctionnelle a été livrée par `scripts/deliver.sh` : suite complète, typecheck, VSIX autonome vérifié, empreinte des données utilisateur avant et après, installation, version installée vérifiée. **Périmètre exact du contrôle des données** : 6 fichiers relevés dans `~/.local/share/myrmind`, `~/.config/myrmind`, `~/.config/curia`, `~/.config/agent-harness` et les deux dossiers `globalStorage/andrameleck.curia` de VS Code ; **non couverts** : `codex-home`, `clients` (copies de connexion des clients), les dossiers `engine` du stockage VS Code, et l'état propre à VS Code (workspaceState, globalState, secrets). Aucune donnée du périmètre n'a changé ; aucune migration de schéma depuis 0.5.x. Le motif d'une suspension est écrit par un événement du journal déjà connu des versions antérieures. Les VSIX sont dans `dist/` (jamais supprimés, jamais dans Git). **Non vérifié** : le comportement avec de vrais modèles ; la préservation hors du périmètre ci-dessus.

## 9. Finalisation fonctionnelle et publication publique : deux décisions distinctes
- **Finaliser la 0.6.0 fonctionnellement** : fusion de #65, validation de #37, décision de clôture de #31 (résultat négatif documenté), puis passage de la version à `0.6.0`, tag `v0.6.0` : **seulement sur validation de la personne**. Rien de cela n'est fait.
- **Publier** (Marketplace, release publique) : **autorisation explicite séparée**, par `publish.yml` lancé à la main (`docs/publication.md`) ; décision préalable explicite sur le risque **#61**. Aucune publication, aucun tag, aucune modification de `main` n'a été faite.

## 10. Décisions déjà prises et suite
- #65 fusionnée ; #37 close dans son périmètre expérimental ; seuil de 1 % et borne de 20 minutes conservés ; références expérimentales historiques conservées.
- #28, #29, #30 : mécanismes conservés **désactivés**. #28 : réouverture expérimentale seulement si un autre chemin d'accès présente des conditions de cache pertinentes. #29 : réévaluer quand l'exposition aux actions concernées le justifiera. #30 : réévaluer quand un fournisseur permettra d'établir la continuité effective du contexte. Aucune campagne supplémentaire.
- #58 : tâches #49 et #56 figées (PR #68) comme ensemble de calibration ; P1a bloquée.
- Reste : PR de finalisation de la 0.6.0 (versions, changelog, VSIX, installation locale), à valider avant fusion, clôture du jalon et tag ; plan d'investigation #61 (sans appel réel) ; la publication publique reste bloquée tant que #61 n'a pas de résolution ou de décision de sécurité explicite.
