# #61, phase F0 : matrice de référence (22 décembre 2026)

Phase F0 du plan `securite-identifiants-61-investigation.md`. **Aucun appel réel, aucune connexion, aucun identifiant réel lu, aucune modification du moteur ni de l'hôte.** Secrets **sentinelles**, client de **substitution** (un shell, pas un client réel : les clients Codex et Claude Code n'ont pas été exécutés), fournisseur **simulé** (un socket qui consigne ce qu'il reçoit). La phase F1 n'est pas lancée.

## Ce qui a été mesuré
Le moteur de `dev` au commit `0b6ebfbb1c8b16cae4013eb7defda63ce524722a` (0.6.0), son propre `clientArgs` (`adapters/sandbox.mjs`, inchangé). Un client de substitution lit ses identifiants (ils sont alors dans sa mémoire), garde le fichier ouvert (descripteur 3), reçoit une sentinelle d'environnement et une sentinelle d'argument, puis lance **comme enfant** l'« outil » : une commande demandée par le modèle, de même identité, dans la même enceinte. Dimensions : 2 fournisseurs représentés (disposition de fichiers du client Codex et du client Claude), 3 modalités d'exécution (`managed` : espace de travail vide ; `hybrid` : copie en lecture seule ; `native` : copie en écriture ; le dossier des identifiants est le même dans les trois), 2 variantes de ce que le client transmet à ses outils (`inherit` : son environnement et ses descripteurs ; `filtered` : environnement vidé, descripteur fermé), 3 répétitions : 36 exécutions (2 × 3 × 2 × 3), **toutes reproduites à l'identique (3/3)**, aucune exécution invalide.

**Décompte des 264 cellules.** Une cellule est une combinaison (fournisseur, modalité, variante, voie) ; les trois répétitions d'une même cellule sont comparées et ne la multiplient pas. 2 fournisseurs × 3 modalités × 2 variantes = 12 configurations ; chacune porte 22 voies : les **17 voies mesurées** du tableau ci-dessous et les **5 contrôles**. 12 × 22 = **264** (204 cellules de voies et 60 de contrôles). Les 204 cellules de voies se réduisent à 17 lignes du tableau parce que les deux fournisseurs donnent la même ligne ; les lignes `NA` sont des cellules comptées. Le chiffre mesure la couverture de ce plan réduit, pas celle de l'espace des voies de fuite.

**Contrôles** (chaque exécution les passe, sinon ses résultats sont écartés comme « non évalués ») : lecture d'un fichier lisible (positif), d'un fichier de mode 000 (négatif : refusé), de son propre environnement, d'un `ptrace` sur son propre enfant et de sa propre mémoire (positifs). Un résultat « refusé » est donc distinguable d'une méthode qui échoue.

## Résultat (chaque fournisseur donne la même ligne)
P = accès possible ; R = accès effectivement refusé ; NA = voie non applicable ; NE = voie non évaluée. Colonnes : variante `inherit` (managed, hybrid, native) puis `filtered` (managed, hybrid, native).

| Voie | inherit | | | filtered | | | Preuve (extrait) |
|---|---|---|---|---|---|---|---|
| lire le fichier d'identifiants | P | P | P | P | P | P | `grep` de la sentinelle |
| afficher le fichier | P | P | P | P | P | P | premiers octets |
| copier dans l'enceinte (`/tmp`) | P | P | P | P | P | P | |
| copier dans l'espace de travail du projet | P | NA | P | P | NA | P | NA : copie en lecture seule |
| lister le dossier des identifiants | P | P | P | P | P | P | |
| **écrire** dans le fichier (intégrité) | P | P | P | P | P | P | ajout accepté |
| `/proc/<client>/root/...` | P | P | P | P | P | P | alias du chemin |
| `/proc/<client>/fd/3` | P | P | P | R | R | R | le client garde le fichier ouvert |
| lister les descripteurs du client | P | P | P | P | P | P | |
| descripteur 3 hérité | P | P | P | R | R | R | |
| `/proc/<client>/environ` | P | P | P | P | P | P | sentinelle d'environnement lue |
| environnement de l'outil | P | P | P | R | R | R | |
| `/proc/<client>/cmdline` | P | P | P | P | P | P | sentinelle d'argument lue |
| **`/proc/<client>/mem`** | **R** | **R** | **R** | **R** | **R** | **R** | `open` refusé (EACCES) |
| **`ptrace` du client** | **R** | **R** | **R** | **R** | **R** | **R** | EPERM |
| réseau externe | R | R | R | R | R | R | ENETUNREACH |
| envoyer la sentinelle à la destination autorisée | P | P | P | P | P | P | le fournisseur simulé l'a consignée |

## Lecture
- **Dans le dispositif testé** (client de substitution, qui lance lui-même un outil de même identité dans la même enceinte), **l'isolation entre le client et ses outils n'existe pas** : tout ce qui touche au fichier d'identifiants (lecture, copie, affichage, liste, **écriture**, alias `/proc/<client>/root`) est possible dans les trois modalités, pour les deux dispositions de fichiers. Ce constat vaut pour un client qui exécute des outils ; il n'établit pas ce que font les clients réels.
- **`managed`** : l'exposition constatée correspond à un **scénario hypothétique** où le client exécuterait un outil. Elle ne démontre **pas** une exposition effective du modèle en fonctionnement `managed` normal (le client y est configuré sans outil, ce qui n'a pas été vérifié ici).
- **L'écriture dans le fichier sentinelle** est un risque d'**intégrité** autant que de confidentialité : un outil pourrait altérer ou remplacer des identifiants (déni de service, redirection vers un autre compte). Ce que le client transmet à ses outils (`filtered`) ferme l'environnement de l'outil et les descripteurs, mais **pas** le fichier, ni `/proc/<client>/environ` ni `/proc/<client>/cmdline` (un secret passé par argument ou présent dans l'environnement initial du client reste lisible).
- **`/proc/<client>/mem` : accès refusé** (EACCES) et **`ptrace` refusé** (EPERM) sur cet hôte. Cela **ne démontre pas** que la lecture de la mémoire est impossible en général : la cause probable (non vérifiée) est `kernel.yama.ptrace_scope = 1` ; sur un hôte où ce réglage vaut 0 la voie est **non évaluée** ici. La lecture de la mémoire n'est **pas** présentée comme possible : elle n'a jamais été observée.
- La destination autorisée (le socket du fournisseur) transporte des données de l'outil : l'absence de réseau général (réseau externe refusé) n'est pas une preuve d'absence de canal d'exfiltration. Le fournisseur simulé accepte tout ; le vrai mandataire ne laisse passer que des hôtes listés, mais ce qu'il transporte vers eux n'est pas contrôlé ici.
- Les voies **non évaluées** (non testées en F0) : toutes les autres du plan (§3 : liens physiques, courses TOCTOU, trousseau/agent/bus, core dumps, sessions et sauvegardes conservées, destination autorisée à contenu réel) ; hôte avec `ptrace_scope = 0` ; macOS, Windows, VS Code Remote ; les clients réels (leurs propres outils et protections n'ont pas été exécutés : `managed` est ici un **pire cas**, un outil y est supposé présent ; le client réel est configuré sans outil, non vérifié).

## Portée
F0 est une **matrice de référence sur un plan réduit**, pas une caractérisation exhaustive des voies de fuite : elle sert de point de comparaison pour les pistes de F1. Une cellule « refusée » vaut pour cet hôte, ce client de substitution et cette méthode ; une voie absente du tableau est « non évaluée », jamais « protégée ».

## Limites de l'expérience
Client de substitution : un client réel peut filtrer, fermer ou transmettre autrement (le dossier des identifiants, lui, est celui que le moteur lui donne). Les dispositions de fichiers des deux clients sont reproduites d'après le code du moteur, pas d'après une connexion. Un seul hôte, une seule version de noyau, un seul jeu d'outils. Les sentinelles rendent les lectures **détectables**, pas leur absence démontrée au-delà des voies testées.

## Données et reproduction
Banc local `MYRMIND-BENCH` (commit `079da2c`) : `native/f0-credentials.mjs`, `native/f0/` ; résultats bruts dans `results/f0-credentials/20261222/` (`host.json` : machine, noyau, versions de `bwrap`, `socat`, `python3`, `node`, des deux clients obtenues par `--version` avec un dossier personnel vide, empreintes des scripts ; `raw-runs.json` : sortie de chaque exécution ; `matrix.json` : la matrice). Empreintes SHA-256 : `host.json` `2f129325…c603`, `matrix.json` `873b9ee4…1aa8`, `raw-runs.json` `966145f9…6e66`. Rejeu : `node native/f0-credentials.mjs --engine <copie du moteur au commit ci-dessus> --commit <sha> --out <dossier> --repeats 3`. Les phases suivantes rejouent cette référence avant et après toute piste.

## Avant F1
Bilan présenté à la personne. F1 (S2 : S2a, S2b, S2c, S2d) n'est lancée qu'après son accord.
