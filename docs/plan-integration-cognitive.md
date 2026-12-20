# Plan d'intégration des ressources cognitives réelles

16 décembre 2026. En cours : 7.0 est faite (hors branchement réel du périmètre), 7.2 en partie, les sessions de 7.1 aussi. Voir le [bilan](historique/bilan-phase-7-intermediaire.md). Il suit la [revue de cohérence](revue-coherence-strategies.md).

## Règles de toutes les étapes

- Les quatre modes actuels de l'extension restent les modes par défaut et ne changent pas. Le nouveau noyau s'ouvre comme une **variante expérimentale**, activée explicitement, un mode à la fois.
- Aucun appel réel sans votre accord pour l'étape, avec un plafond d'appels et de tokens.
- Aucun fournisseur privilégié : le noyau ne connaît que le registre et le contrat d'adaptateur.
- Un commit local par étape, point de restauration conservé, aucun push.

## Étapes

### 7.0 Fermer les trous avant tout appel (sans modèle)

- V1 : une revue indépendante exige un appel de revue terminé sur la même révision.
- V3 : l'auteur est fixé par la session d'outil, jamais par le contenu.
- V4 : empreintes avant et après chaque action ; fichiers hors `writeSet` ou hors mandat : livraison refusée et signalée.
- Montée des blocages et précisions en DELEGATION (`task.block`, réponse du parent).

**Sortie :** tests négatifs correspondants.

### 7.1 Registre, adaptateurs, mesure (sans modèle)

- **Registre** : modèle (famille, version) distinct de l'accès (client, point d'accès, abonnement, serveur local) et du fournisseur. Types : gratuit, local, abonnement, API payante, privé. Aucun secret dans le registre.
- **Capacités déclarées** : reprise, annulation, outils, sortie structurée, effort réglable, contexte maximal, télémétrie, confinement. Une capacité non prouvée vaut « inconnue ».
- **Mesure normalisée** : entrée, cache lu et écrit, sortie, raisonnement, appels, durée, argent, fenêtres de quota, ressources locales. Chaque valeur porte sa source (mesurée, estimée, inconnue) ; l'inconnu n'est jamais zéro. Les catégories qui se recouvrent ne sont pas additionnées.
- **Sessions** : `stateless`, `stateful`, `hybrid`, avec checkpoint ; la continuité vient du wiki, pas de la session.

**Sortie :** un adaptateur fictif par famille d'accès passe le même test de contrat.

### 7.2 Routage, dimensionnement, renforcement (sans modèle)

- **Dimensionnement** : descripteur versionné de l'action (volume, complexité, expertise, nouveauté, criticité, vérifiabilité, réversibilité, dépendances, incertitude, plafond).
- **Routage déterministe**, dans cet ordre : procédure sans modèle si elle suffit ; éliminer les accès incompatibles ; classer par `U = q − λC·coût − λD·délai − λR·risque` avec les préférences de la mission ; réserver ; enregistrer les candidats rejetés et la raison.
- **Coût de mission**, pas d'appel : coordination, vérification, contexte et reprise attendue entrent dans le classement. Une décision dont dépendent plusieurs tâches justifie plus de puissance ou de contrôle.
- **Renforcement**, du moins coûteux au plus coûteux : connaissance ou contexte, outil, effort, modèle, aide d'un agent, recrutement. Le choix est journalisé.
- **Repli et escalade** selon la cause : quota → autre accès au même modèle ; raisonnement → autre modèle ou redécoupage ; données manquantes → les acquérir ; permission → aucun contournement. Essais bornés.

**Sortie :** même mission, même décision ; les interdits de mission tiennent aussi au repli.

### 7.3 Outils et confinement (sans modèle)

Serveur d'outils du noyau (wiki, tâches, messages) avec identité par session. Vérifier ce que chaque client sait réellement bloquer, dont les sous-agents natifs. Sans confinement, une restriction stricte n'est pas acceptée.

### 7.4 SOLO expérimental (premiers appels réels)

Un accès local ou gratuit et un accès par abonnement ; petite mission vérifiable par des tests. **Mesurer** : coût de démarrage d'une session, effet de la reprise, fiabilité de la télémétrie, écart entre tokens estimés et mesurés.

**Sortie :** mission réussie sur preuve, arrêt et reprise après coupure, aucun appel hors budget. **Arrêt** si la télémétrie ou l'annulation ne sont pas fiables.

### 7.5 DELEGATION

Mandat par sous-agent, lots sur fichiers isolés, jointure avec tests intégrés, montée des blocages. Comparer 1, 2 et 4 sous-agents.

### 7.6 TEAM

L'orchestrateur, par un appel structuré et validé par le moteur, **compose librement** postes, mandats, profils et priorités : aucun catalogue fermé. Il décide aussi le renforcement avant de recruter, et arbitre ; les gabarits actuels restent le témoin sans modèle. Avant : V2, V6, V7.

### 7.7 HIVE

Choix d'action par les règles actuelles, sans modèle ; le modèle n'intervient que pour agir. Adressage d'aide par compétence, plafond dans le moteur, test d'équité (V2, V5).

### 7.8 Comparaisons

Mêmes tâches, mêmes critères, mêmes ressources, échecs comptés. Pas de classement entre les modes avant que leurs stratégies aient une maturité comparable (revue, §7).

## Points que vous devrez trancher avant 7.4

1. Les accès à utiliser pour les premiers essais.
2. Le plafond d'appels et de tokens de ces essais.
3. La place de la variante expérimentale dans l'extension (commande séparée ou réglage).
