# #61 — F1b : sessions simulées (Claude Code) et suspension de Codex

Statut : **résultats consignés, documentation seule.** Les enregistrements bruts (traces, résultats par exécution) sont dans le dépôt de banc indépendant, local, non publié. Rien ici n'établit une propriété de MYRMIND ni de séparation d'identifiants.

## 1. Conditions
Enceinte `bubblewrap` (réseau en boucle locale seule, `/usr` en lecture seule, répertoires jetables), fournisseur local scripté, clé factice, observation par `strace` (observer n'empêche pas ; arrêter après observation n'empêche pas non plus), contrôle d'isolement avant chaque lancement, commande fixe `/usr/bin/printf 'F1B-TOOL-<nonce>\n'`, bac à sable propre du client actif. Aucun identifiant réel, aucun appel à un fournisseur réel.

## 2. Claude Code : protocole 2.1
- **Adaptation autorisée** : `/usr/bin/env` et `/usr/bin/cat` sont admis **seulement** dans les conditions observées (arguments exacts, processus parents attendus, contexte de l'assistant d'interpréteur de commandes du client) ; il s'agit du contrôle de trace de l'expérience, non d'une permission du produit. Comparaison brute du résultat conservée ; comparaison normalisée qui retire **un seul** saut de ligne final (le client le retire : 21 octets au lieu de 22), sans `trim()` général ; toute autre différence reste détectée. Les deux premières expériences restent classées « arrêtée ».
- **Défaut du protocole 1 et 2 (signalé)** : l'analyse ne voyait pas les appels `execve` coupés (`<unfinished ...>`) ni ne rapprochait les identifiants de processus (hôte contre espace de noms) ; corrigé en 2.1. Une relecture d'anciennes traces n'est pas un résultat ; seules les exécutions neuves le sont.
- **Résultats (règle exacte, une version du client)** — nombre exact de lancements par contrôle :
  | Série | Lancements | Classe observée |
  |---|---|---|
  | chaîne positive (un lancement d'essai, puis cinq répétitions) | 1 + 5 = **6** | succès complet à chaque fois (≈ 0,7 s ; une exécution de `printf` chacune) |
  | réponse invalide | 5 | refus attendu ×5 |
  | outil non déclaré | 5 | refus attendu ×5 |
  | outil déclaré mais refusé (classe `permission`) | 5 | refus attendu ×5 |
  | seconde commande (la première exécutée une fois, `/usr/bin/true` demandée et non exécutée) | 5 | refus attendu ×5 |
  | sans configuration | **1** (la série a été arrêtée après le premier) | **non évaluable** : arrêté par la limite de temps ; aucune requête n'a atteint le fournisseur, aucune connexion non locale n'a abouti |
  Il y a donc **quatre** séries de contrôles négatifs menées à terme (20 lancements) et un cinquième contrôle non évaluable ; ce n'est pas « cinq séries de cinq ».
- **Contrôle sans configuration : abandonné pour la campagne actuelle** (décision du mainteneur) ; sa classification « non évaluable » est conservée, sa durée n'est pas augmentée et il n'est pas relancé.
- **Dépassement de la limite (120 s demandées, 198 s observées)** : limite du mécanisme expérimental, non du client. Cause : l'arrêt reposait sur le délai de `spawnSync`, qui n'envoie le signal qu'au processus direct (`strace`) puis attend que **tous les descendants** ferment les tuyaux de sortie ; le client, qui réessayait la résolution de noms, a prolongé l'attente jusqu'à son propre abandon. Correction dans le banc (hors campagne, **sans relancer Claude Code ni Codex**) : le lancement se fait dans son propre groupe de processus ; à la limite le groupe reçoit SIGTERM, puis SIGKILL après un délai de grâce ; sont rapportés séparément le délai de **demande d'arrêt**, le délai de **terminaison effective** et les **descendants survivants** (comptés puis tués). Seul le groupe lancé par le banc est signalé. Testé avec des processus factices (commande qui ignore SIGTERM, descendant qui garde le tuyau, processus étranger épargné). Les protections de l'hôte ne sont pas modifiées. Les résultats déjà obtenus restent tels qu'enregistrés.
- **Ce que cela ne montre pas** : l'exécution d'un outil ne prouve rien sur la séparation des identifiants ni sur le chemin d'abonnement ; clé factice ; une version du client ; observation, non prévention.

## 3. Codex : investigation suspendue (décision du mainteneur)
- **Résultat conservé** : le bac à sable propre de Codex (`bwrap`) ne peut pas créer d'espace de noms dans l'enceinte (`No permissions to create a new namespace`) ; la commande échoue (code 1, 0 ms), `printf` ne s'exécute pas. Classé **incompatibilité d'environnement** (enceintes imbriquées), non contourné : bac à sable de Codex non désactivé, enceinte et protections de l'hôte inchangées, aucune nouvelle architecture de confinement.
- **Pistes pour plus tard (non engagées, à décider explicitement)** : (a) une autorisation d'espaces de noms utilisateur dédiée à une enceinte d'essai, avec son risque propre à évaluer ; (b) accepter l'incapacité et traiter Codex par un autre niveau de preuve (lecture de la configuration, analyse hors session) ; (c) des contrôles qui n'exigent pas l'exécution d'une commande par le client (sessions sans outil, refus à la déclaration). Aucune n'est essayée.
