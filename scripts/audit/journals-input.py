# Audit du contexte (phase 2) : volumes déclarés par action, par organisation, écart déclaré/estimé, lecture seule des journaux du banc.
# Usage : python3 scripts/audit/journals-input.py [dossier-results-du-banc]
import json,glob,collections,re,os
import sys
root=sys.argv[1] if len(sys.argv)>1 else '/mnt/DATAPOCALYPSE/git/MYRMIND-BENCH/results'
rows=[]
for f in sorted(glob.glob(root+'/*/runs/*/events-*.jsonl')+glob.glob(root+'/*/*/events-*.jsonl')):
    ev=[json.loads(l) for l in open(f)]
    if not any(e['type']=='activation.finished' for e in ev): continue
    name=f.split('/results/')[1].rsplit('/',1)[0]
    mode=next((e.get('mode') for e in ev if e.get('mode')),'?')
    st={e['payload']['activation']:e['payload'] for e in ev if e['type']=='activation.started'}
    ctx={e['payload']['activation']:e['payload'] for e in ev if e['type']=='context.built'}
    ses={e['payload']['activation']:e['payload'] for e in ev if e['type']=='session.used'}
    acts=[]
    for e in ev:
        if e['type']!='activation.finished': continue
        p=e['payload']; a=st.get(p['activation'],{}); u=p.get('usage') or {}
        acts.append(dict(id=p['activation'],agent=a.get('agent'),action=a.get('action'),task=a.get('task'),rev=a.get('revision'),inp=u.get('input') or 0,cr=u.get('cacheRead') or 0,cw=u.get('cacheWrite') or 0,out=u.get('output') or 0,chars=u.get('promptChars') or 0,ctxtok=ctx.get(p['activation'],{}).get('tokens'),nclaims=len(ctx.get(p['activation'],{}).get('claims',[])),nmsg=len(ctx.get(p['activation'],{}).get('messages',[])),policy=ses.get(p['activation'],{}).get('policy'),resume=ses.get(p['activation'],{}).get('resume')))
    rows.append((name,mode,acts,ev))
print("RUN | mode | calls | input | cacheRead | output | promptChars | est(chars/4) | out/in | ctx.built tokens | resumed")
tot=collections.Counter()
for name,mode,acts,ev in rows:
    I=sum(a['inp'] for a in acts);C=sum(a['cr'] for a in acts);O=sum(a['out'] for a in acts);P=sum(a['chars'] for a in acts)
    ct=sum(a['ctxtok'] or 0 for a in acts); rs=sum(1 for a in acts if a['resume'])
    print(f"{name.split('/')[-1][:48]:48} {mode:9} {len(acts):3} {I:8} {C:7} {O:7} {P:8} {P//4:7} {O/max(I,1):.2f} {ct:6} {rs}")
    for a in acts:
        k=(mode,a['action']); tot[k+('n',)]+=1; tot[k+('in',)]+=a['inp']; tot[k+('out',)]+=a['out']; tot[k+('chars',)]+=a['chars']
print()
print("BY MODE/ACTION: n, input, output, avg promptChars")
for (m,ac) in sorted({(k[0],k[1]) for k in tot}, key=lambda x:(str(x[0]),str(x[1]))):
    n=tot[(m,ac,'n')]
    print(f"{m:9} {str(ac):10} n={n:3} in={tot[(m,ac,'in')]:8} out={tot[(m,ac,'out')]:7} avgchars={tot[(m,ac,'chars')]//max(n,1)}")
# retransmission: same task, several activations
print()
print("PER TASK activations (palier1 / palier0bis):")
for name,mode,acts,ev in rows:
    if 'palier1' not in name and 'palier0bis' not in name: continue
    per=collections.defaultdict(list)
    for a in acts: per[a['task']].append((a['action'],a['rev'],a['inp'],a['out']))
    print(name.split('/')[-1][:50], {str(k):v for k,v in per.items()})
# messages & claims redundancy
print()
for name,mode,acts,ev in rows:
    msgs=[e['payload']['content'] for e in ev if e['type']=='message.sent']
    cl=[e['payload']['text'] for e in ev if e['type']=='claim.asserted']
    if msgs or cl:
        print(name.split('/')[-1][:45], 'messages',len(msgs),'distinct',len(set(msgs)),'chars',sum(map(len,msgs)),'| claims',len(cl),'distinct',len(set(cl)),'chars',sum(map(len,cl)))

print()
print("PALIER1+0BIS: per action: n, declared input, est(chars/4), gap, cacheRead, output")
agg=collections.defaultdict(lambda:[0,0,0,0,0])
for name,mode,acts,ev in rows:
    if 'palier1' not in name and 'palier0bis' not in name: continue
    for a in acts:
        g=agg[a['action']]; g[0]+=1; g[1]+=a['inp']; g[2]+=a['chars']/4; g[3]+=a['cr']; g[4]+=a['out']
T=sum(g[1] for g in agg.values())
for k,g in sorted(agg.items(), key=lambda kv:-kv[1][1]):
    print(f"{str(k):9} n={g[0]:3} declared={g[1]:8} ({100*g[1]/T:.0f}%) est={g[2]:8.0f} gap={g[1]-g[2]:8.0f} ({100*(g[1]-g[2])/g[1]:.0f}% of declared) cacheRead={g[3]:7} out={g[4]}")
print("total declared",T, "est", sum(g[2] for g in agg.values()), "cacheRead", sum(g[3] for g in agg.values()))
# repeated static head: by mode, share of 'organize' (once) vs others
print()
for name,mode,acts,ev in rows:
    if 'palier1' not in name: continue
    print(name.split('-')[-2], [(a['action'][:3],a['chars']//1000,a['inp']//1000,a['cr']//1000) for a in acts])

print()
gaps=[]
for name,mode,acts,ev in rows:
    for a in acts:
        if a['inp'] and a['chars']: gaps.append((a['inp']-a['chars']/4, a['inp'], a['action'], name.split('-')[-2]))
gs=sorted(g[0] for g in gaps); n=len(gs)
print("calls with declared input and prompt:",n,"gap min/p10/median/p90/max:",[round(gs[int(q*(n-1))]) for q in (0,.1,.5,.9,1)])
print("calls with gap<9000:", sum(1 for g in gs if g<9000))
print("PER MODE (palier1): declared input by action share")
for name,mode,acts,ev in rows:
    if 'palier1' not in name: continue
    t=sum(a['inp'] for a in acts); by=collections.Counter()
    for a in acts: by[a['action']]+=a['inp']
    print(name.split('-')[-2], t, {k:f"{100*v/t:.0f}%" for k,v in by.most_common()}, 'cacheRead%%: %.0f'%(100*sum(a['cr'] for a in acts)/(t+sum(a['cr'] for a in acts))), 'out*5/weighted: %.0f%%'%(100*5*sum(a['out'] for a in acts)/(t+5*sum(a['out'] for a in acts)+0.1*sum(a['cr'] for a in acts))))
# verify/repair/reply at revision >=2
c=collections.Counter(); inp=collections.Counter()
for name,mode,acts,ev in rows:
    if 'palier1' not in name: continue
    for a in acts:
        if a['action'] in('verify','repair','reply'):
            k='rev>=2' if (a['rev'] or 1)>=2 else 'rev1'; c[k]+=1; inp[k]+=a['inp']
print("verify/repair/reply palier1:",dict(c),dict(inp))
