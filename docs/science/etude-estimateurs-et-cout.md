# Étude : poids `cost` de TEAM (#100) et estimateurs de compétence (#93)

Lecture des documents fondateurs, du code, des tests et de l'historique Git, le 27 décembre 2026. **Aucun formalisme ni aucune ligne du moteur n'est modifié.** Les décisions du mainteneur (27 décembre 2026) sont consignées en fin de chaque partie ; les évolutions qu'elles orientent **ne sont pas implémentées**.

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

### Décision (27 décembre 2026)
`cost` est **conservé comme paramètre réservé**, issu du formalisme fondateur de TEAM. **Ce terme n'est pas calculé actuellement.** Le moteur n'est pas modifié.

Une définition future de `C(i,t)` devra tenir compte des différentes modalités d'accès, des abonnements (sans prix unitaire), des ressources locales et des **coûts inconnus** (inconnu n'est pas gratuit), puis être mesurée avant d'entrer dans le score.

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

### Décisions (27 décembre 2026)
1. **Les trois estimateurs sont conservés**, avec les grandeurs cibles du tableau ci-dessus.
2. **L'exclusion durable après un seul échec n'est pas souhaitable à long terme** : elle peut empêcher d'acquérir les observations qui réhabiliteraient un membre et introduit un biais de sélection. C'est le comportement actuel ; il n'est pas modifié.
3. **Orientation scientifique future** : prendre en compte le modèle et les outils dans l'estimation des compétences de TEAM, comme le document fondateur. Non implémenté.
4. **Niveau déclaré nul** : il signifie « aucune compétence déclarée » ; `level` reste calculable, mais `a0 = 0` n'est pas un a priori bêta propre. La lecture bêta-binomiale reste un lissage heuristique (cas limites ci-dessus).

### Perspectives pour la caractérisation expérimentale
À reprendre lors de cette caractérisation, sans nouvelle issue ouverte aujourd'hui :
- fréquence des exclusions après un échec, et effet d'une marge, d'une exploration ou d'une borne prudente sur la réhabilitation et le biais de sélection ;
- `level` par couple agent–modèle–outils et stratification par difficulté, comparés à l'estimateur actuel sur la prédiction des résultats ;
- définition et normalisation de `C(i,t)`, et effet sur les affectations.
