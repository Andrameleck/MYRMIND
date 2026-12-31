# Étude : le terme de redondance de l'utilité HIVE (#92)

31 décembre 2026, `dev` en 0.6.13. Étude par lecture du document, du code et de l'historique Git ; aucune exécution, aucune mesure. **Le moteur n'est pas modifié.**

## 1. L'écart
Le document fondateur HIVE (p.10) donne l'utilité d'une action éligible :

`U(i,a) = Σ w·P + β·fit − α·cost − μ·risk − ν·redundancy + ξ·novelty`

Le code (`strategies/hive/agent.mjs`, `utility`) a tous ces termes sauf `−ν·redundancy`.

**Rôle prévu.** Abaisser l'utilité d'une action qui répéterait un travail. Le document ne donne ni définition calculable de `redundancy(a)` ni valeur de `ν`, et son exemple chiffré (« autres termes nuls ») ne l'exerce pas. La « redondance » définie dans sa partie expérimentale (actions répétées sans gain / actions totales) est une **mesure d'évaluation**, pas le terme de la formule.

## 2. Ce que le code fait contre le travail répété
Ces mécanismes **ne sont pas le terme de redondance** : la plupart retirent une action de la liste des candidates au lieu de la pondérer.

| Mécanisme | Nature | Ce qu'il empêche |
|---|---|---|
| Candidates limitées aux tâches `ready` ou `review`, sans activation en cours (`index.mjs`) | filtre | prendre une tâche déjà prise ou terminée |
| Ensemble `taken` pendant un tour | filtre | deux agents sur la même tâche au même tour |
| Recouvrement des fichiers à écrire (`overlap`), au tour et à la réservation (`core/tasks.mjs`) | filtre et refus du moteur | deux écritures concurrentes sur les mêmes fichiers |
| Bail exclusif avec jeton | refus du moteur | double réservation d'une tâche |
| Une demande d'aide par révision, une décision par créneau, une validation finale | unicité | répéter ces actions |
| Assertion déjà connue refusée (`core/knowledge.mjs`, « already known as ») | refus du moteur | enregistrer deux fois la même assertion |
| Population bornée par le travail indépendant (`homeostasis.mjs`) | régulation | plus d'agents que de travaux parallèles |
| Signaux `validation` (poids −0,5) et `failure` (−0,3) | pondération | revenir sur un résultat accepté ; répéter aussitôt un échec |
| `novelty` (+0,1) | pondération | favorise un domaine que l'agent n'a pas encore traité (ce n'est pas une mesure de répétition) |

**Le signal `activity` (poids −0,9) n'agit pas sur les candidates.** Aucun événement n'en dépose (`signals.mjs`, `deposit`) et son plancher vaut 1 seulement pour une tâche sous bail ; or une tâche `ready` ou `review` n'a pas de bail (`core/state.mjs` le retire à la livraison et à la libération), et les candidates `reply` et `wiki` le fixent à 0. Il vaut donc toujours 0 au moment du choix. C'était déjà le cas dans la première version (`5fb5511`). Établi par lecture du code, non par exécution.

## 3. Origine de l'écart
- **Ce que l'historique établit.** La première version du code (`5fb5511`, 16 décembre 2026) n'a pas le terme. Le bilan livré par le même commit le sait : « Le terme de redondance n'est porté que par le canal d'activité. » L'absence n'est donc pas passée inaperçue.
- **Cette justification ne tient pas** : le canal d'activité est sans effet sur les candidates (§2).
- **Pourquoi le terme n'a pas été implémenté : inconnu.** Ni commit, ni issue, ni document ne le dit.

**Classement : mécanisme non implémenté** (N), origine de la décision inconnue (H). Rien n'établit que ce soit un défaut observable.

## 4. Double comptabilisation
Un `ν·redundancy` qui pénaliserait « déjà pris » ou « mêmes fichiers » doublerait des filtres qui suffisent. Un terme qui pénaliserait « déjà validé » ou « déjà échoué » s'ajouterait à `validation` et `failure`. Ce que rien ne traite aujourd'hui est la **répétition de contenu** : deux tâches de noms différents et de même objet (seul le nom est comparé à la proposition), la même lecture refaite par plusieurs agents, des assertions reformulées.

## 5. Hypothèses testables, non testées
1. Dans des missions à plusieurs agents, des tâches de même objet et de noms différents apparaissent avec une fréquence non négligeable.
2. Une pénalité fondée sur la similarité de contenu réduit la part d'actions répétées sans gain, sans baisser le taux de succès.
3. Le canal d'activité, s'il recevait des dépôts, changerait des choix (il faudrait d'abord qu'il porte sur des tâches candidates, par exemple par proximité de fichiers).

**Coût probable** d'un tel terme : définir la similarité (lexicale : faible coût, peu fiable ; par modèle : un coût par décision, contraire au choix déterministe par défaut) et calibrer `ν`, comme les autres coefficients qui ne le sont pas. La mesure préalable (hypothèse 1) est possible sur des journaux sans modifier le moteur.

## 6. Décision
Aucune implémentation engagée. Le document fondateur reste inchangé ; l'écart est consigné ici, dans l'[inventaire](parametres-et-formalismes.md#2-bis-écarts-entre-la-conception-et-limplémentation) et dans [hive.md](hive.md). Le bilan historique de la phase 5 est laissé tel quel.
