# Versionnement des événements, `operation.result` et `efficiency.decision` (issue #7)

## Versions

- Le **format d'un événement** est porté par son contenu (`payload.format`). Un événement sans format est de format 1 : c'est le cas de tout journal ancien, qui est lu tel quel, sans réécriture. Un format plus récent n'**ajoute** que des champs facultatifs ; aucun champ n'est retiré ni renommé. `formatOf(événement)` le lit (`core/events.mjs`) ; `EVENT_FORMATS` dit, pour chacun des six événements d'ADAPTIVE, son format courant et ce que chaque format a ajouté.
- La colonne `version` de la table des événements reste ce qu'elle était (la révision de l'objet concerné) ; `schema_version` reste celle du schéma. Aucune migration de schéma.
- **Journal de format 2** (`params.journalFormat: 2`, posé à la création d'une mission) : le moteur journalise aussi `operation.result` et `efficiency.decision`. Une mission créée avant, ou par un appelant qui ne le demande pas (simulateur, références), garde exactement les événements qu'elle avait : le numéro de chaque événement suivant ne bouge pas (une simulation tire dessus), et une mission ancienne reprise reste ce qu'elle était.

| Événement | Format | Ce qui est ajouté |
|---|---|---|
| `routing.decided` | 2 | `organisation`, `policyId`, `unavailable` (la politique de routage n'a pas de version propre : dit, non inventé) |
| `context.built` | 2 | `chars`, `parts` (les blocs du contexte), `unavailable` (cache et coût de construction non mesurés) |
| `competency.observed` | 2 | `evidence` : activation, méthode et révision de la preuve |
| `claim.promoted` | 2 | `reason`, `status` |
| `operation.result` | 1 | nouveau |
| `efficiency.decision` | 1 | nouveau |

## `operation.result`

Une opération déterministe que le moteur a lancée (aujourd'hui : un contrôle exécuté sur une copie du projet), enregistrée par le moteur seul, **une fois** (clé : activation et rang).

- `outcome` concerne l'**opération** : `completed` (elle est allée au bout, quoi qu'elle ait trouvé), `failed` (elle n'a pas pu être menée), `refused` (elle n'a pas été lancée : la commande contient un secret), `unavailable` (elle ne peut pas être lancée ici).
- `result` (`pass`, `code`) n'existe que si l'opération est allée au bout. Un refus ou une opération indisponible n'a **aucun** résultat : ce n'est ni une réussite ni un échec du produit, et aucun résultat n'est fabriqué.
- `cause` n'existe que pour un échec constaté : `origin` (`product`, `environment` ou `unknown`), `certainty` (`established`, `uncertain`, `unknown`) et `established` (vrai seulement si l'origine est connue **et** établie). Une origine que personne ne connaît reste `unknown`.
- `scope` : `standalone` (l'activation déterministe elle-même) ou `embedded` (le contrôle que l'auteur propose, exécuté au sein d'une activation de production).
- `resources` : `durationMs` mesuré par le moteur, ou `null` avec la raison ; `tokens: null` (aucun modèle) ; `accountedIn` : l'activation dont le temps contient déjà celui de l'opération ; `additive: false` : **le temps d'une opération n'est jamais ajouté à celui des appels**.
- La commande n'est pas répétée (elle est dans `check.recorded`, et une commande qui contient un secret n'est jamais conservée) : seulement une courte empreinte, quand elle a tourné. La raison d'un refus ne dit jamais ce que contenait la commande.
- **Refus persistants** (reportés de l'issue #10) : une vérification refusée à cause d'un secret est maintenant dans le journal, qu'elle vienne de l'auteur (embarquée) ou de la personne (déterministe).

## `efficiency.decision`

Les décisions que les mécanismes existants prennent, dans **une forme commune**, journalisées par le moteur à côté de l'événement du mécanisme (même commande, donc même transaction et même idempotence) : routage, boucle de reprise, notes de plan (DELEGATION), décisions d'équipe, évaluation de population et choix d'intention (HIVE). Les mécanismes ne sont pas touchés, aucune règle de décision ne change.

Champs : `decision`, `source` (type et clé d'idempotence de l'événement du mécanisme), `subject`, `chosen`, `basis`, `alternatives`, `cause` (pour une reprise : ce que le diagnostic a établi ou non), `organisation`, `decider`, `estimate` et `unavailable` (ce que le mécanisme ne dit pas : `null` avec raison, jamais inventé).

Pour un journal d'avant, `efficiencyDecisions(événements)` relit les mêmes décisions depuis les événements des mécanismes (`derived: true`) : une source qui a une décision enregistrée n'est jamais comptée deux fois. Sur les 19 journaux du banc : par exemple palier 1, DELEGATION 40 décisions (31 routages, 8 « fait seul », 1 délégation), TEAM 19 (routages), HIVE 32 (10 routages, 19 évaluations de population, 3 intentions), SOLO 1.

## Garanties

- **Rejeu.** Chaque type d'événement a une projection dans `core/state.mjs` (vide pour ces deux-là : aucun état n'en découle). Un test lit le code, relève les types produits et vérifie qu'aucun n'est sans projection. Le rejeu des quatre organisations redonne le même état.
- **Idempotence.** Un contrôle recommencé ou une mission reprise n'ajoute aucun événement ; un contrôle est enregistré une fois.
- **Pas de double compte.** Le rapport ne bouge pas, ni les appels, ni les jetons, ni le coût, ni la composition, quand on retire ces événements du journal ; chaque `check.recorded` a une opération et une seule. `report().operations` et `report().decisions` les relisent à part.
- **Aucun secret.** Les événements passent par la protection de l'issue #10 (masquage du texte, jamais de commande).

## Limites

- Seul le contrôle est une opération déterministe aujourd'hui. Les autres opérations du catalogue (`core/operations.mjs`) n'ont pas encore de résultat journalisé.
- Une vérification exécutée au sein d'une activation de production a maintenant une opération et une durée propres, mais pas de consommation indépendante de l'activation (son temps est dedans, par construction).
- `efficiency.decision` copie les décisions : elle n'estime aucun gain et ne change aucune règle (observation d'abord, issue ultérieure).
- Les anciens événements enrichis n'ont leurs nouveaux champs qu'à partir d'un journal de format 2 ou d'une reprise qui les produit ; un ancien événement reste de format 1.
- Dans un journal de format 2, les décisions de la boucle ne se trouvent que dans les organisations qui s'en servent ; les autres journalisent leurs routages et leurs décisions propres.

Tests : `scripts/ci/test-events.mjs` (quatre organisations, rejeu, reprise, formats, projections, journaux d'avant, causes, refus, secret) ; références expérimentales inchangées.

## Révision de la PR #21 : neutralité, atomicité, sens des opérations

**Séquence logique (`core/sequence.mjs`).** Les événements purement descriptifs (`operation.result`, `efficiency.decision`) allongent le journal mais ne décident rien. Tout ce qui décide ou s'identifie par une position lit la séquence **logique** (la position parmi les événements non descriptifs) : identifiants `message-N`, `claim-N`, `evidence-N`, `thread-N`, `act-N`, tirage du destinataire (`draw(seed, seq, agent)`), fraîcheur d'une revendication (colonne `seq` des revendications, portée par `event.lseq`, recalculé à l'identique au `replay`). Les clés de commande restent sur la séquence physique (unicité seulement). Test : mêmes scénarios, graines et horloge logique en format 1 et 2 dans les quatre organisations → journaux identiques une fois les événements descriptifs retirés (affectations, destinataires, recrutements, révisions, résultats).

**Atomicité.** Les opérations accompagnent `activation.finish` / `activation.lost` dans la même commande, donc la même transaction : fin et opérations sont enregistrées ensemble ou pas du tout (test d'interruption à ce point précis : rien perdu, rien en double, aucun adaptateur ni exécuteur relancé). Une fin refusée ne garde aucune opération.

**Sens des opérations.** `operation` ∈ `check` | `activation`; `outcome` ∈ `completed` | `failed` | `refused` | `unavailable` | `unknown`. Seule une vérification terminée a un `result` (`pass`, `code`, `trivial`, `admissible` = réussie et non triviale). Une activation déterministe en échec n'est pas transformée en vérification : c'est une opération `activation` (`failed`, ou `unknown` si aucune réponse). Un échec technique d'une vérification embarquée est journalisé `failed` sans résultat de test ni cause inventée. Une cause n'est « établie » que si l'origine est connue et la certitude établie.

**Limites.** Une activation de modèle perdue sans sortie n'est pas censée avoir exécuté de vérification; une activation déterministe perdue est relancée comme une nouvelle activation, son premier résultat restant `unknown`.
