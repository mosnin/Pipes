"""Independent exhaustive reference for small transition requests.

Read the deployed solver's inputs and predictions from stdin. Enumerate all
permutations, cut every one into consecutive rounds, deduplicate schedules
and count the distinct serializations per schedule. A round is legal only
when *every* internal serialization is admitted. The implementation under
test instead builds complete faces of the installed-state graph.
"""
from itertools import permutations
from math import factorial,prod
from collections import Counter
import json
import sys

totals=Counter()


def blocks(names,order):
    pos={}
    for k,i in enumerate(order):
        pieces=names[i].split('.')
        for end in range(1,len(pieces)):
            path=tuple(pieces[:end])
            pos.setdefault(path,[]).append(k)
    return all(loc[-1]-loc[0]+1==len(loc) for loc in pos.values())


def explicit(data):
    names=data['factors']
    n=len(names)
    rules=data['rule']
    weights=[rules['workers'].get(x,1) for x in names]
    counts=Counter()
    for order in permutations(range(n)):
        totals['orders']+=1
        if data['hierarchy']=='nested' and not blocks(names,order):
            continue
        for split in range(1<<(n-1)):
            totals['cuts']+=1
            steps=[[]]
            ix={}
            for k,i in enumerate(order):
                if k and split & (1<<(k-1)):
                    steps.append([])
                steps[-1].append(i)
                ix[names[i]]=len(steps)-1
            if any(ix[i]>=ix[j] for i,j in rules['before']):
                continue
            if any(ix[i]==ix[j] for i,j in rules['apart']):
                continue
            if any(sum(weights[i] for i in row)>rules['agents'] for row in steps):
                continue
            counts[tuple(tuple(sorted(part)) for part in steps)]+=1
    return {steps for steps,count in counts.items() if count==prod(factorial(len(x)) for x in steps)}


def corners(start,row):
    cases={start}
    for i in row:
        cases |= {s+2**i for s in cases}
    return cases


def check(d):
    r=d['rule']
    out=d['expected']
    values=dict(zip(d['masks'],d['facts'],strict=True))
    n=len(d['factors'])
    deadline=r.get('rounds',n)
    items=explicit(d)
    totals['plans']+=len(items)
    multiplier=1 if r['direction']=='minimum' else -1
    limit=multiplier*r['bound']
    def inspect(group):
        raw=[values[x] for x in group]
        totals['case_checks']+=len(raw)
        nums=[multiplier*f[k] for f in raw if f['kind']=='measured' for k in ('value','coarse')]
        rolling=min(nums,default=float('inf'))
        failed=any(f['kind']=='failed' for f in raw)
        unknown=any(f['kind']=='unresolved' for f in raw)
        kind='outside' if failed or rolling<limit else 'unresolved' if unknown else 'meets'
        return kind,None if failed or unknown else rolling
    assessed={}
    stats=[Counter() for _ in range(n+1)]
    for plan in items:
        start=0
        covered={0}
        for row in plan:
            group=corners(start,row)
            covered |= group
            start=max(group)
        kind,worst=inspect(covered)
        assessed[plan]=(kind,worst)
        s=stats[len(plan)]
        s[kind]+=1
        s['all']+=1
        if worst is not None and ('best' not in s or s['best']<worst):
            s['best']=worst
    eligible=[]
    for k,level in enumerate(out['levels'],1):
        s=stats[k]
        for key in ('all','meets','unresolved'):
            assert str(s[key])==level[key],(k,s,level)
        assert level['within']==(k<=deadline)
        assert level.get('best')==(s['best']*multiplier if 'best' in s else None)
        if s['meets']:
            eligible.append(k)
    assert out.get('first')==min(eligible,default=None)
    for field,key in [('total','all'),('meets','meets'),('unresolved','unresolved')]:
        assert out[field]==str(sum(s[key] for s in stats[:deadline+1]))
    options=[k for k in eligible if k<=deadline]
    unknown=int(out['unresolved'])
    status=('feasible' if unknown else 'optimal') if options else ('unknown' if unknown else 'blocked')
    assert out['status']==status
    totals[status]+=1
    if not options:
        assert not out['steps']
    else:
        best=min(options,key=lambda k:(-stats[k]['best'],k) if r['goal']=='reserve' else (k,))
        assert out['best']==best
        selected=tuple(tuple(sorted(w['jobs'])) for w in out['steps'])
        assert len(selected)==best and selected in items
        assert assessed[selected]==('meets',stats[best]['best'])
        assert out['guarantee']==stats[best]['best']*multiplier
    for wave in out['steps']+([out['hazard']] if 'hazard' in out else []):
        before=d['masks'][wave['from']]
        all_cases=corners(before,wave['jobs'])
        assert {d['masks'][ix] for ix in wave['cases']}==all_cases
        assert max(all_cases)==d['masks'][wave['to']]
        assert wave['staff']==sum(r['workers'].get(d['factors'][i],1) for i in wave['jobs'])
        kind,val=inspect(all_cases)
        assert kind==wave['status']
        assert inspect({d['masks'][wave['witness']]})[0]==kind
        if val is not None:
            assert wave['worst']==multiplier*val
            assert inspect({d['masks'][wave['witness']]})[1]==val
        totals['witnesses']+=1
    totals['requests']+=1


for i,line in enumerate(sys.stdin):
    try:
        check(json.loads(line))
    except Exception:
        print('Request',i,file=sys.stderr)
        raise
assert totals['requests']==178
assert all(totals[k] for k in ('optimal','feasible','unknown','blocked'))
print(json.dumps(totals,sort_keys=True))
