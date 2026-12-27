# Étude : poids `cost` de TEAM (#100) et estimateurs de compétence (#93)

Lecture des documents fondateurs, du code, des tests et de l'historique Git, le 27 décembre 2026. **Aucun formalisme ni aucune ligne du moteur n'est modifié.** Les décisions proposées en fin de chaque partie attendent une validation.

## 1. Le poids `cost` du score TEAM (#100)

### Constats
- **Origine établie.** Le document fondateur TEAM (v0.1 du 16.12.2026, p. 12, « Affectation selon les compétences ») définit `F(i,t) = a·M + b·E − c·L − d·C − e·R`, où `C` est le **coût prévu** et `R` le risque estimé. Son exemple emploie `a=0,6 ; b=0,2 ; c=0,15 ; d=0,2 ; e=0,3` : exactement les cinq valeurs de `WEIGHTS` dans `core/competency.mjs`. `cost: 0.2` est donc le coefficient `d`.
- **Le terme n'a jamais été calculé.** Dès le premier commit de la stratégie TEAM (`1a41eb4`), `score` utilise `fit`, `experience`, `load` et `risk`, sans terme de coût. Aucune recherche (`git log -S'WEIGHTS.cost'`) ne montre qu'il ait été lu un jour. Pourquoi il a été omis n'est consigné nulle part.
- **Aucun usage indirect, aucun réglage.** `WEIGHTS` n'est pas configurable pour TEAM ; aucun test ne porte sur `cost`.
- **Le coût est pris en compte ailleurs, mais pas au même endroit** : le routage choisit la *ressource* avec un poids de coût (`core/routing.mjs`), et HIVE a un terme `−α·cost` dans son utilité. TEAM choisit un *membre* sans regarder ce que coûterait son intervention.

### Conséquences
- Deux membres qui ne diffèrent que par leur modèle, donc par leur coût, reçoivent le même score ; l'égalité est départagée par l'identifiant du membre.
- Dans l'exemple du document, retirer `d·C` donne 0,56 / 0,535 / 0,33 au lieu de 0,50 / 0,46 / 0,29 : le classement ne change pas. Cela ne dit rien du cas général.
- Le risque `R` du code est dérivé de l'adéquation (`(1 − fit)`, doublé si la tâche est critique) : le score ne contient en pratique que deux informations indépendantes de la charge, l'adéquation et l'expérience.

### Décision à prendre
| Option | Effet | Coût |
|---|---|---|
| **A. Documenter comme réservé (recommandé)** | Aucun changement de comportement ; `d` est annoncé comme terme du modèle fondateur, non implémenté | documentation seule |
| B. Implémenter `C` | Changement de formalisme : il faut d'abord définir `C(i,t)` (prix du modèle du membre, jetons observés, abonnement sans prix…), sa normalisation et le cas « coût inconnu », puis mesurer | issue d'implémentation, expérience |
| C. Retirer le paramètre | Supprime la trace du modèle fondateur sans rien changer au comportement | faible, mais perd de l'information |

A est recommandée : définir `C` n'est pas évident avec des abonnements sans prix unitaire, et aucune mesure ne montre que son absence nuit.

## 2. Les trois estimateurs (#93)

### Ce que chacun estime
| Estimateur | Clé des observations | A priori (poids 4) | Utilisé pour | Grandeur visée |
|---|---|---|---|---|
| `level` (`core/competency.mjs`) | agent × domaine, tous modèles | niveau **déclaré** par le poste, `0` si absent | TEAM : éligibilité, score, choix de l'aide et du relecteur | la capacité d'un **poste occupé** |
| `competence` (`core/agents.mjs`) | agent × modèle × domaine | 0,5 | HIVE : terme `fit` de l'utilité | la capacité d'un **couple agent–modèle** |
| `quality` (`core/routing.mjs`) | ressource × domaine, tous agents | qualité déclarée de la ressource, sinon 0,5 | routage `adaptive` seulement | la qualité d'une **ressource** |

Les trois ne lisent que les observations admissibles (`counted = 1`, règle versionnée de `core/observations.mjs`). La colonne `model` des observations contient l'identifiant de la ressource (`core/runtime.mjs`), ce qui rend `competence` et `quality` comparables sur ce point.

**Conclusion : ce ne sont pas trois mesures de la même grandeur**, puisqu'elles ne conditionnent pas sur les mêmes variables. Leurs différences ne constituent pas en elles-mêmes une incohérence.

### Rapport aux documents fondateurs
- TEAM p. 12 : `q(i,k) = (a0 + s)/(a0 + b0 + s + f)`, avec **`a0, b0 > 0`**, et une compétence qui est celle d'un couple **agent–modèle–outils** (« n'est pas indépendante du LLM utilisé »), sur un a priori de benchmark, **stratifiée par difficulté et contexte**.
- Le code de TEAM s'en écarte sur trois points : (i) `level` ne sépare pas les modèles : un membre dont le modèle change garde ses anciens résultats ; (ii) `a0 = 4·q₀` vaut 0 quand le domaine n'est pas déclaré, contrairement à `a0 > 0` ; (iii) aucune stratification par difficulté, alors que la difficulté est enregistrée avec chaque observation.
- La formule de `competence` avec `a0 = b0 = 2` est exactement l'exemple du document.

### Cas limites (calculés d'après les formules)
- **Domaine non déclaré** : `level = s/(4 + n)`, donc 0 sans observation. Il reste calculable, mais ce n'est pas une loi bêta propre. Pour atteindre le niveau requis par défaut (0,6), il faut au moins 6 succès sans échec ; le membre n'est donc pas choisi par la voie normale, seulement par le repli ou après recrutement d'un poste qui déclare le domaine.
- **Niveau déclaré égal à l'exigence** : avec `q₀ = 0,6`, un seul échec donne `2,4/5 = 0,48 < 0,6` : le membre ne « satisfait » plus l'exigence. Pour une exigence **stricte**, il devient inéligible, et ne peut plus produire les observations qui le réhabiliteraient.
- **Résultats binaires non échangeables** : les tâches diffèrent en difficulté et les résultats d'un même agent sont corrélés ; la lecture bêta-binomiale est un lissage commode, pas une probabilité calibrée (voir [parametres-et-formalismes.md](parametres-et-formalismes.md) §2.6).
- Aucun oubli ni pondération par l'ancienneté.

### Tests existants
`test-core.mjs` et `test-observations.mjs` vérifient les valeurs des trois formules et le filtre `counted`. Aucun ne porte sur les cas limites ci-dessus.

### Décisions à prendre
1. **Garder trois estimateurs et documenter leurs grandeurs (recommandé, immédiat).**
2. Le « disqualifié après un échec » avec exigence stricte : comportement voulu (prudence) ou à traiter ? Un correctif (marge, exploration, borne prudente) serait un changement de formalisme.
3. `level` doit-il suivre le document (couple agent–modèle) ? Changement de formalisme, à mesurer avant.
4. `q₀ = 0` : écrire dans la documentation que c'est « aucune compétence déclarée », non un a priori bêta.

Les points 2 à 4 ne sont pas tranchés ici.
