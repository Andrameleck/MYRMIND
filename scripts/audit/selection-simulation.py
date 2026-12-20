# Simulation (aucun appel) de la politique de sélection du contexte selon l'action (issue #29) sur les journaux du banc, en lecture seule.
# Pour chaque appel `reply` (seule action candidate de la première politique) : le code retiré est estimé à 97 % des caractères du prompt (part mesurée par l'audit,
# docs/audit-contexte-phase-2.md §2.1), converti en jetons à 4 caractères par jeton ; le coût pondéré est entrée + 5 sortie + 0,1 cache lu (poids du moteur).
# Si le modèle ne lit pas : on économise le code. S'il lit : le premier `read` redonne tout le code, donc on paie un appel de plus qui porte le prompt complet.
# Point d'équilibre p* = C / W : la mécanique n'est rentable que si le taux de lecture réel est inférieur à p*.
# Limite : le texte des messages n'est pas dans les journaux, donc les règles de prudence (message qui nomme un fichier, etc.) ne peuvent pas être appliquées ici :
# ce qui suit est donc le plafond du périmètre candidat, pas la part que la politique retirerait.
# Usage : python3 scripts/audit/selection-simulation.py [dossier-results-du-banc]
import json, glob, sys, collections
root = sys.argv[1] if len(sys.argv) > 1 else '/mnt/DATAPOCALYPSE/git/MYRMIND-BENCH/results'
MIN = 20000  # MIN_CODE_CHARS de core/context-selection.mjs
rows = collections.defaultdict(list)
for f in sorted(glob.glob(root + '/*/*/events-*.jsonl') + glob.glob(root + '/*/runs/*/events-*.jsonl')):
    ev = [json.loads(l) for l in open(f)]
    st = {e['payload']['activation']: e['payload'] for e in ev if e['type'] == 'activation.started'}
    mode = next((m for m in ('squad', 'hive', 'subagents', 'solo', 'agent') if m in f), '?')   # l'organisation est dans le nom du dossier du run
    for e in ev:
        if e['type'] != 'activation.finished': continue
        p = e['payload']; a = st.get(p['activation'], {}); u = p.get('usage') or {}
        if a.get('action') != 'reply' or not u.get('input'): continue
        chars = u.get('promptChars') or 0
        w = u['input'] + 5 * (u.get('output') or 0) + 0.1 * (u.get('cacheRead') or 0)
        rows[mode].append((chars, w, u['input']))
print(f"{'organisation':10} {'replies':>7} {'avg prompt chars':>16} {'avg weighted':>12} {'code est (tok)':>14} {'candidates':>10} {'p* break-even':>13}")
tot = [0, 0.0, 0.0]
for mode, items in sorted(rows.items()):
    cand = [(c, w, i) for c, w, i in items if 0.97 * c >= MIN]
    code = sum(0.97 * c / 4 for c, w, i in cand); W = sum(w for c, w, i in cand)
    print(f"{mode:10} {len(items):7} {sum(c for c, w, i in items)//max(len(items),1):16} {sum(w for c, w, i in items)/max(len(items),1):12.0f} {code/max(len(cand),1):14.0f} {len(cand):10} {code/W if W else float('nan'):13.2f}")
    tot[0] += len(cand); tot[1] += code; tot[2] += W
print(f"\ncandidats: {tot[0]} appels; code estimé retirable {tot[1]:.0f} jetons; coût pondéré de ces appels {tot[2]:.0f}")
print(f"point d'équilibre global p* = {tot[1]/tot[2]:.2f} : en dessous de ce taux de lecture, c'est un gain ; au-dessus, une perte (la lecture redonne tout le code et coûte un appel de plus)")
print("Estimation (S), non validée : le taux de lecture réel ne se mesure qu'en `on`, dans la comparaison de l'issue #31.")
