"""Independent enumeration of the four local design libraries.
Use python3 -B scripts/verify-sizing.py to reproduce the checked reference.
"""
from collections import Counter
from hashlib import sha256
from itertools import product
import json
from math import ceil, exp
from pathlib import Path

def read(name):
    return Path("docs/product/review",name).read_bytes()

protocol=read("sizing-protocol.json")
assert sha256(protocol).hexdigest()=="a68ccd02685376fd108c0118162e4711f675f54d3e32b0c198d8717846802343"
cfg=json.loads(protocol)
sites=["north","east","south","west"]
power=[1000,1200,1550,2000]
rate=[10,12,14,16]
cost=[0,1,3,6]
cap=50000
def demand(row):
    base=row["load"]
    return (base,base*(1+row["shift"]),base,base*(1-row["shift"]))

# For any spare rate d, q'=-min(d,q), q(0)=12.
# d=5/3 reaches two exactly at t=6 while still on its linear segment.
def queue(d):
    if d<=0:
        return 12-6*d
    linear=min(6,max(0,(12-d)/d))
    return (12-d*linear)*exp(-(6-linear))

assert queue(5/3)==2
limits=[ceil(max(all_loads)+5/3) for all_loads in zip(*(demand(r) for r in cfg["cases"]["design"]))]
assert limits==[r["min"] for r in cfg["policy"]["rules"] if "min" in r]
assert cfg["policy"]["rules"][-1]["max"]==cap

def total(table,letters):
    return sum(table[d] for d in letters)

def rank(letters):
    n=0
    for x in letters:
        n=4*n+x
    return n

def enumerate_local(threshold):
    dist=Counter()
    allocations=[]
    for letters in product(range(4),repeat=8):
        if total(rate,letters)<threshold:
            continue
        w,c=total(power,letters),total(cost,letters)
        dist[w]+=1
        allocations.append((c,8-letters.count(0),letters,w,total(rate,letters)))
    allocations.sort()
    best=allocations[0]
    return dist,best,sum(v[0]==best[0] for v in allocations),allocations

def join(left,right):
    out=Counter()
    for a,na in left.items():
        for b,nb in right.items():
            if a+b<=cap:
                out[a+b]+=na*nb
    return out

data=[enumerate_local(t) for t in limits]
dist=Counter({0:1})
for d,_,_,_ in data:
    dist=join(dist,d)

# This particular library has a single rate, cost and power profile for
# all minimum cost options in each region. First prove the lower bound
# from independent local minima and then exhibit a feasible combination.
for _,best,_,table in data:
    assert {a[3:] for a in table if a[0]==best[0]}=={best[3:]}
optimal=1
for _,_,count,_ in data:
    optimal*=count
best=[group[1] for group in data]
letters=sum((v[2] for v in best),())
assert len(letters)==32 and total(power,letters)==min(dist)<=cap
speeds=[v[4] for v in best]
summary={
    "limits":limits,
    "domain":str(4**32),
    "enumerated":4*4**8,
    "local":[str(sum(d.values())) for d,_,_,_ in data],
    "feasible":str(sum(dist.values())),
    "minimumCostCount":str(optimal),
    "rank":str(rank(letters)),
    "cost":total(cost,letters),
    "power":total(power,letters),
    "rates":speeds,
    "minimumSurplus":min(x-y for x,y in zip(speeds,limits)),
    "powerLevels":len(dist),
    "atTighterLimits":{str(n):str(sum(count for w,count in dist.items() if w<=n)) for n in (41000,41900,43000,45000,49000)}
}

# Rebuild minimum cost as a function of the required worst local margin.
# Check the selected min-cost rows are also the minimum power rows. No
# coupled decision is inferred from local cost when that premise fails.
frontier=[]
for margin in range(0,129-max(limits)):
    possible=[[v for v in rows if v[-1]>=lim+margin] for (_,_,_,rows),lim in zip(data,limits)]
    if not all(possible):
        break
    for group in possible:
        assert group[0][3]==min(v[3] for v in group)
    watts=sum(g[0][3] for g in possible)
    if watts>cap:
        break
    floor_cost=sum(g[0][0] for g in possible)
    rank_text=str(rank(sum((g[0][2] for g in possible),())))
    realized=min(g[0][4]-t for g,t in zip(possible,limits))
    row=dict(reserve=realized,cost=floor_cost,power=watts,rank=rank_text)
    if not frontier or frontier[-1]!=row:
        frontier.append(row)
summary["frontier"]=frontier
summary["queues"]={}
for phase in ("design","validation"):
    out=[]
    for item in cfg["cases"][phase]:
        pair=[[round(queue(k-l),9) for k,l in zip(speed,demand(item))] for speed in ([80]*4,speeds)]
        assert max(pair[1])<=2
        out.append({"case":item,"original":pair[0],"selected":pair[1]})
    summary["queues"][phase]=out
print(json.dumps(summary,indent=2))
