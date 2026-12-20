# Transmission différentielle des fichiers (mécanisme `differential`, #30)

## Ce que fait le mécanisme

Lors d'une **réparation** (`repair`), un fichier déjà transmis à l'identique dans la **même conversation** n'est pas répété : l'appel le nomme (`--- chemin` puis une ligne « inchangé depuis la version fournie, sha256 … »). Modes : `off` (défaut, rien ne change), `observe` (texte strictement identique à `off`, la décision que prendrait `on` est journalisée), `on` (limité à `repair` ; ni `verify` ni les autres actions).

## Quatre notions gardées séparées

1. **Transmis** : le contenu a été effectivement envoyé dans un appel dont la réponse est arrivée.
2. **Reprise confirmée** : le client a répondu avec le *handle* demandé. Une *demande* de reprise n'est pas une preuve.
3. **Conservation déclarée** : le backend déclare `continuity: 'conversation'`. Les backends réels (codex, claude) ne le déclarent **pas** : sans appel réel, la conservation n'est pas vérifiée. Seul le backend factice la simule.
4. **Identique / évitable en théorie / applicable / effectivement évité** : octets identiques à une transmission antérieure de la tâche ; évitables si la conversation était gardée (net de la ligne de référence) ; applicables (conversation confirmée) ; évités (mode `on`, nets, zéro si l'appel est repassé en texte complet).

## Registre

Uniquement en mémoire, dans l'adaptateur, par conversation = groupe + modèle + handle du fournisseur (pas par agent) ; jamais partagé entre auteur et vérificateur. Il n'est écrit qu'après une réponse reçue, sous le handle **réellement renvoyé**. Il est supprimé en cas de session perdue, remplacée, d'appel en échec, de changement de session/modèle/backend ; un nouvel adaptateur (reprise après interruption) repart vide. Si une réponse n'est pas confirmée, l'appel est renvoyé en entier dans une nouvelle conversation (coût des deux tours compté).

## Modalités et continuité : deux dimensions distinctes

- **Modalité d'exécution** (managed / native / hybrid) : *qui exécute les outils*.
- **Politique de session** (stateless / stateful / hybrid) : *la continuité conversationnelle*.

Les deux emploient le mot « hybrid » sans rapport. Le mécanisme ne modifie aucune modalité pour devenir applicable : s'il n'y a pas de conversation conservée, il ne s'applique pas et le journalise.

## Mesures

`report().contextDifferential` : octets identiques, évitables en théorie, applicables, effectivement évités ; appels repassés en complet ; lectures de fichiers référencés ; confirmations ; raisons de non-applicabilité ; coût complet des tours (tokens seulement si déclarés). `economy.claimed` reste `false` : aucune réduction théorique n'est présentée comme une économie.

## Pour le banc (#31)

Les 81 appels historiques sont `stateless` : aucune mesure n'existe. Configurations à ajouter (sans toucher aux historiques ni lancer d'expérience ici) : mêmes missions que les configurations de référence avec session persistante (`stateful`/`hybrid`), `differential` ∈ {off, observe, on}, `context` et `selection` inchangés, dans les quatre organisations ; l'économie se lira sur les tokens pondérés off/on, retours en complet inclus.
