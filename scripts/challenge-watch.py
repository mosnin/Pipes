"""Independent set equations for a clocked one-sided-observation game.

Compare against TypeScript policy synthesis and its separate concrete replay.
This reference code uses no game library or certificates from Fabric1.
"""
from sys import stdin
from collections import defaultdict,Counter

def bits(mask):
    while mask:
        x=mask&-mask
        yield x.bit_length()-1
        mask^=x

def wins(n,raw,owned,goal,hazard,stop,mode):
    m=len(raw)//n
    seen=owned&-owned if mode==1 else 0
    initial=(1, 1&~goal)
    graph={}
    todo={initial}
    while todo:
        s=todo.pop()
        b,owed=s
        graph[s]=[]
        if b&hazard or b&stop&~goal:
            continue
        for a in [-1,*bits(((1<<m)-1)^owned)]:
            after=defaultdict(int)
            due=defaultdict(int)
            allowed=True
            for i in bits(b):
                outcomes=[]
                if stop&(1<<i):
                    outcomes=[('done',i)]
                else:
                    row=raw[m*i:m*i+m]
                    if a>=0 and not row[a]:
                        allowed=False
                        break
                    for j,d in enumerate(row):
                        if not d: continue
                        if j==a: outcomes.append(('command',d-1))
                        if owned&(1<<j): outcomes.append(('named' if seen&(1<<j) else 'tick',d-1))
                    if not outcomes:
                        allowed=False
                        break
                for event,k in outcomes:
                    view=(event,k if mode==2 else '')
                    after[view]|=1<<k
                    if (owed or b)&(1<<i):
                        due[view]|=(1<<k)&~goal
            if allowed:
                targets={(states,due[v]) for v,states in after.items()}
                todo.update(x for x in targets if x not in graph)
                graph[s].append(targets)
    # Dual fixed point. Grow a losing attractor by adding the largest
    # uncleared trap. At a clear, every choice needs a reply already lost.
    out=set()
    while True:
        trap=set(graph)
        while True:
            nxt={k for k in trap if all(t & (trap if k[1] else out) for t in graph[k])}
            if nxt==trap: break
            trap=nxt
        if trap==out: return initial not in out
        assert out<=trap
        out=trap

results=Counter()
for count,line in enumerate(stdin,1):
    ns,edges,own,g,h,t,actual=line.split()
    n=int(ns)
    if n==2:
        i=(count-1)//32
        assert edges==''.join(str(i//3**k%3)for k in range(6))
        assert int(own)==(count-1)//4%8 and int(g)==(count-1)%4 and int(h)==int(t)==0
    expected=''.join(str(int(wins(n,list(map(int,edges)),int(own),int(g),int(h),int(t),v)))for v in range(3))
    assert actual==expected,(line,expected)
    results[actual]+=1
assert count==729*32+4096+8192
print(count,'plants',3*count,'views',dict(sorted(results.items())))
