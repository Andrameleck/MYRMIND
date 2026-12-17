# Bilan : version expérimentale de MYRMIND

17 décembre 2026. Rien n'est poussé ni publié ; les commits sont locaux. E0 n'a pas été exécutée.

## Trois niveaux de preuve

- **Implémenté** : le code existe et est couvert par un test.
- **Testé en simulation** : avec des modèles de substitution (réponses scriptées passant par l'adaptateur réel de l'extension) ou un faux fournisseur local ; aucun compte, aucun réseau.
- **Validé avec un fournisseur réel** : **rien**. E0 (Codex, SOLO) n'a pas eu lieu et ne valide de toute façon pas l'adaptateur de l'extension.

## Fonctionnalités

| Domaine | Implémenté | Testé en simulation | Fournisseur réel |
|---|---|---|---|
| Noyau, journal, rejeu, budgets, baux, quarantaine | oui | oui | non |
| Registre, routeur (fixe, premier, multi, adaptatif), politiques | oui | oui | non |
| Modalités managed / native / hybrid, copie privée, périmètre | oui | oui (client factice dans le bac à sable) | non |
| Sessions des clients Codex et Claude | oui | oui (Codex contre faux fournisseur) | non |
| Solo, Délégation, Team, Hive : missions réelles dans un projet | oui | oui, les quatre modes | non |
| TEAM : orchestrateur cognitif (ordres validés) | oui | oui | non |
| HIVE : décisions individuelles, repos, tâches créées | oui | oui | non |
| DELEGATION : estimation, redécoupage, jointure | oui | oui | non |
| Moteur de connaissances : preuve requise pour monter, résultats de test auto-validés | oui | oui, quatre modes | non |
| Panneau : sélection du mode, configuration, agents, communications, wiki, consommation, pause/reprise/arrêt | oui | rendu et messages vérifiés hors VS Code | non |
| Anciens modes | inchangés | tests solo, hive, limites passent | — |

123 tests du nouveau noyau et trois suites des anciens modes passent ; typecheck propre.

## Limitations restantes

1. **Aucun vrai modèle n'a piloté** une organisation : la qualité des ordres de l'orchestrateur et des décisions de ruche est inconnue. Seuils (ambiguïté 0,12 ; incertitude 0,7), poids de l'estimation de délégation, nombre de sollicitations : valeurs initiales, non calibrées.
2. **Native et hybrid** : le confinement est celui de MYRMIND (bubblewrap) ; le client Codex y tourne avec ses protections désactivées par nécessité (pas de bac à sable imbriqué sur cette machine). La copie privée et la comparaison protègent le projet, pas la confidentialité de ce que le client lit dans la copie. Jamais essayé avec un vrai client.
3. **Client Claude** jamais appelé pour de vrai. Reprise de session réelle de Codex non vérifiée au-delà du faux fournisseur.
4. **Preuves par référence** : corrigé : un fichier ou une source ne soutient une assertion qu'une fois jugé pertinent par un autre que son auteur (voir « Mémoire du projet »). Pas de vérification automatique des lignes citées.
5. **Panneau** : l'aspect avec les thèmes de VS Code et le comportement dans l'extension installée ne sont pas constatés. Pause : les appels en cours sont perdus.
6. **Linux seulement** pour les tests et les abonnements (bubblewrap). Écriture directe dans le projet : travailler sous Git.
7. **Hive** : les seuils individuels ne s'adaptent pas ; la population reste réglée par le moteur (le modèle ne peut que s'endormir).
8. **Connexion Codex isolée** : constatée absente (« Not logged in ») ce matin ; à refaire avant E0.

## À faire de votre côté pour l'usage quotidien

1. Recharger la fenêtre VS Code (l'extension est installée en local), activer `curia.experimental.newCore`.
2. Onglet **Configuration** : déclarer vos accès (modèle, effort, modalités autorisées) et vos plafonds.
3. Connexion propre à MYRMIND pour chaque abonnement : `CODEX_HOME=~/.local/share/myrmind-experiments/codex-home codex login --device-auth` (E0) ; pour l'extension `~/.local/share/myrmind/codex-home`.
4. Constater le panneau dans VS Code (onglets, thèmes sombre et clair, pause/reprise).
5. Décider du budget d'un premier essai réel de l'adaptateur de l'extension (hors E0) : aucun appel supplémentaire n'est fait sans votre validation.
6. Travailler sous Git ; commencer en **managed** avec un test, puis essayer native sur un petit projet.
7. Pousser et publier : décision vôtre.

## Vérification à faire avant d'élargir

Un essai réel, court, de l'adaptateur de l'extension en managed (un seul accès, plafond d'appels bas), puis native, puis une organisation (Team ou Hive) : chacun nécessite votre validation du budget.

## Addendum : mémoire du projet

La mémoire est désormais celle du projet (`.myrmind/` avec votre accord, sinon un dossier de votre machine isolé par projet) : consentement par projet, schéma versionné et migré après copie, sauvegarde/restauration, export/import Markdown, politique Git, protection contre les agents. Voir `docs/missions-experimentales.md` (« La mémoire du projet ») et la spécification §25. 143 tests passent.

**À constater de votre côté** : la notification de consentement et la section « Memory of this project » dans VS Code. **Décision laissée ouverte** : les quatre anciens modes écrivent encore `.myrmind/wiki/` et un `.gitignore` sans demander ; je les ai laissés inchangés (vous avez demandé de ne pas les casser). Dites-moi si le consentement doit aussi s'y appliquer.

## Addendum : consentement commun, identité, rattachement, preuves déterministes

Les quatre anciens modes suivent maintenant le même consentement et le même emplacement que le nouveau socle (`vscode/memory.js`, `MYRMIND_STORE`) ; leur comportement cognitif est inchangé. L'identité d'une mémoire est un UUID persistant ; deux clones n'en partagent jamais (le premier commit et le dépôt distant ne servent qu'à proposer un rattachement). `relink` est dans le panneau, avec confirmation et copie préalable. Une observation de fichier faite par le moteur (empreinte déclarée par l'assertion, lue par lui) qualifie la preuve sans juge : Solo capitalise sans second agent, sans jamais valider. **Reste hors consentement** : `.scratch/` (tickets et journaux d'actions du moteur d'origine). **Gel** : plus de nouvelles fonctionnalités ; stabilisation et validation réelle.

## Addendum : inventaire final des données internes

`.scratch/` et `.forum/` sont dans la mémoire autorisée (`scratch/`, `forum/`), privés par défaut, copiés une fois avec vérification et jamais supprimés. Le wiki des anciens modes passe par `wiki_read` / `wiki_write` (opérations de MYRMIND, sans permission hors du projet). Inventaire : [inventaire-donnees-internes.md](inventaire-donnees-internes.md).
