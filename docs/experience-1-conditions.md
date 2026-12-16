# Première expérience réelle : conditions avant exécution

16 décembre 2026. **Aucun appel à un modèle n'a encore eu lieu.** Code dans `experiments/codex-solo/`, hors de l'extension ; les quatre modes sont inchangés.

## Ce qui sera exécuté

Solo, un dépôt Git temporaire, une fonction R de bilan hydrique avec une erreur volontaire, et ses tests. Configuration fixe `gpt-6.1-sol`, effort `low`, par l'abonnement Codex, choisie par le registre et le routeur communs.

Le modèle n'a **aucun outil** : il reçoit le contexte de MYRMIND et les fichiers, et rend le contenu des fichiers corrigés. MYRMIND écrit (dans `R/water_balance.R` seulement), lance les tests, valide et capitalise.

```
node experiments/codex-solo/run.mjs real --confirm
```

## Confinement

| Restriction | Comment | Vérifiée par |
|---|---|---|
| Aucun fichier personnel, projet ou dépôt de développement visible | bubblewrap ; seuls les répertoires système, en lecture | `test.mjs` |
| Espace de travail en lecture seule pour le client | montage en lecture seule | `test.mjs` |
| Réseau : `chatgpt.com` et `auth.openai.com` seulement | aucun réseau dans le bac à sable, un proxy filtrant par un socket | `test.mjs` |
| API payante inaccessible | `api.openai.com` refusé, environnement vidé, pas de clé | `test.mjs`, `check` |
| Tests exécutés sans réseau, sans secret, sans écriture | second bac à sable | `test.mjs` |
| Aucun outil d'action offert au modèle | fiche du modèle restreinte | `test.mjs`, avec un faux fournisseur |

## Plafonds : ce qui est garanti et ce qui ne l'est pas

| Plafond | Niveau |
|---|---|
| 3 appels au modèle pour toute l'expérience | **garanti** : compteur persistant et plafond du noyau |
| 1 appel à la fois | **garanti** |
| 10 minutes par exécution | **garanti** : processus tués avec leurs enfants |
| Aucun coût supplémentaire | **garanti tant que le compte n'a aucun crédit** (0 ce jour) et que l'API est bloquée |
| Aucun repli vers un autre fournisseur, aucun push | **garanti** |
| 60 000 tokens | **non garanti** : le client ne permet pas de borner la réponse. Le noyau refuse de lancer un appel au-delà du budget, mais un appel parti peut le dépasser |

## Limites à accepter avant l'exécution

1. **Secret d'authentification.** L'expérience utilise une connexion à part (`~/.local/share/myrmind-experiments/codex-home`), dont le `auth.json` est le seul monté dans le bac à sable ; votre connexion habituelle n'y entre pas. Le modèle ne peut pas le lire, faute d'outil. Le programme client le lit et peut le réécrire. Tout autre processus de votre compte utilisateur peut aussi le lire : l'en empêcher demanderait un utilisateur système séparé.
2. **Appels internes du client.** MYRMIND compte ses activations. Les requêtes faites par le client sont relevées dans son journal de session (une par activation avec le faux fournisseur), sans moyen de les limiter ni de voir d'éventuelles relances réseau à l'intérieur du chiffrement.
3. **Contexte imposé par le fournisseur.** Environ 22 000 caractères d'instructions. Ses tokens ne sont pas isolés par le fournisseur : la mesure restera inconnue.
4. **Ce que l'expérience ne teste pas.** L'agent Codex avec ses outils, l'exploration du dépôt, l'exécution de commandes par le modèle. Son bac à sable propre ne fonctionne pas à l'intérieur du nôtre.
5. **Validation.** Le code du modèle s'exécute dans le même processus R que les tests. Une falsification délibérée de la ligne finale reste possible ; le diff est à relire.
6. **Dépendance à la version.** Vérifié avec `codex-cli 0.172.0` ; `run.mjs` refuse une autre version.
7. **Connexion.** `run.mjs` refuse de partir si le jeton a 7 jours ou plus (6,2 ce jour), pour éviter un renouvellement dans le bac à sable : un usage ordinaire de Codex le renouvelle.

## Manques du noyau relevés en préparant l'expérience

Corrigés avant E0 (spécification §23) : un test réussi inscrit de lui-même un résultat `validated` ; la leçon rapportée par le modèle reste `candidate` et n'est pas promue. La mémoire de chaque exécution est son propre journal, isolé de tout projet réel.
