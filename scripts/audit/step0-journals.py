# Étape 0 du protocole #31 : ce que les journaux réels du banc disent déjà, sans aucun appel. Lecture seule.
#  - l'exposition au mécanisme #29 (appels `reply`, et ceux dont le code dépasse le seuil) par organisation ;
#  - le cache lu déclaré, par action et selon que l'appel est le premier d'une tâche ou un suivant (ordre historique : c'est la référence de #28) ;
#  - ce que les journaux ne permettent PAS : estimer la variance entre répétitions identiques (une seule exécution par cellule).
# Usage : python3 scripts/audit/step0-journals.py [dossier-results-du-banc]
import json, glob, collections, sys
root = sys.argv[1] if len(sys.argv) > 1 else '/mnt/DATAPOCALYPSE/git/MYRMIND-BENCH/results'
MIN_CODE_CHARS = 20000
runs = []
for f in sorted(glob.glob(root + '/*/runs/*/events-*.jsonl') + glob.glob(root + '/*/*/events-*.jsonl')):
    ev = [json.loads(l) for l in open(f)]
    if not any(e['type'] == 'activation.finished' for e in ev): continue
    mode = next((e.get('mode') for e in ev if e.get('mode')), None)
    name = f.split('/results/')[1].rsplit('/', 1)[0]
    if mode is None:
        mode = next((m for m in ('agent', 'subagents', 'squad', 'hive') if '-' + m + '-' in name), '?')
    st = {e['payload']['activation']: e['payload'] for e in ev if e['type'] == 'activation.started'}
    calls = []
    for e in ev:
        if e['type'] != 'activation.finished': continue
        p = e['payload']; a = st.get(p['activation'], {}); u = p.get('usage') or {}
        if a.get('kind') != 'cognitive' or not u.get('input'): continue
        calls.append(dict(action=a.get('action'), agent=a.get('agent'), task=a.get('task'), mission=e.get('mission'), inp=u.get('input') or 0, cr=u.get('cacheRead') or 0, chars=u.get('promptChars') or 0))
    runs.append((name, mode, calls))
print(f'{len(runs)} exécutions lues, {sum(len(c) for _, _, c in runs)} appels cognitifs avec une entrée déclarée\n')

print('## Exposition au mécanisme #29 (action `reply`)')
by = collections.defaultdict(lambda: [0, 0, 0])
for name, mode, calls in runs:
    for c in calls:
        by[mode][0] += 1
        if c['action'] == 'reply':
            by[mode][1] += 1
            if c['chars'] >= MIN_CODE_CHARS: by[mode][2] += 1
print('organisation | appels | reply | reply de plus de 20 000 caractères (candidats, avant les autres conditions)')
for m, (n, r, big) in sorted(by.items()): print(f'{m} | {n} | {r} | {big}')
print(f'total | {sum(v[0] for v in by.values())} | {sum(v[1] for v in by.values())} | {sum(v[2] for v in by.values())}\n')

print('## Cache lu déclaré, ordre historique (référence de #28)')
print('convention du moteur pour le client Codex (adapters/backends/codex.mjs) : `input` = entrée FRAÎCHE (input_tokens - cached_input_tokens - cache écrit), `cacheRead` à part ; entrée totale = input + cacheRead + cacheWrite')
print('lecture : part du cache = cacheRead / (input + cacheRead) ; valeurs DÉCLARÉES par le client, un seul fournisseur et un seul modèle (gpt-6.1-sol via le client Codex)')
print('rang : « premier de mission » = premier appel cognitif de la mission ; « premier d\'agent » = premier appel d\'un agent sur une tâche, hors premier de mission ; « suivant » = appel suivant du même agent sur la même tâche')
agg = collections.defaultdict(lambda: [0, 0, 0])   # clé -> appels, entrée fraîche, cache
for name, mode, calls in runs:
    seen, missions = set(), set()
    for c in calls:
        key = (c['agent'], c['task'])
        if c['mission'] not in missions: rank = 'premier de mission'
        elif key in seen and c['task']: rank = 'suivant (même agent, même tâche)'
        else: rank = "premier d'agent (pas de la mission)"
        missions.add(c['mission']); seen.add(key)
        for k in ((rank,), (rank, c['action'])):
            agg[k][0] += 1; agg[k][1] += c['inp']; agg[k][2] += c['cr']
for k, (n, i, cr) in sorted(agg.items(), key=lambda kv: (len(kv[0]), kv[0])):
    print(f"{' / '.join(k)} | {n} appels | entrée fraîche {i} | cache lu {cr} | part {100 * cr / (i + cr):.1f} % | cache moyen par appel {cr // n}")
print()
print('## Variance entre répétitions identiques')
cells = collections.Counter(n.rsplit('-r', 1)[0] for n, _, _ in runs)
rep = [c for c, k in cells.items() if k > 1]
print(f'cellules répétées : {len(rep)} sur {len(cells)} : les journaux ne permettent pas d\'estimer la dispersion entre répétitions identiques (une exécution par cellule) ; elle sera mesurée à l\'étape 1B, et seulement entre répétitions identiques.')
