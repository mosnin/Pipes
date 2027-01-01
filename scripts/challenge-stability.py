"""Development comparison on seeded generated cases. Requires NumPy, SciPy and SymPy.
For a single exported file use verify-stability.py instead.
"""
import sys,json,scipy.linalg as la,sympy as sp,numpy as np
from fractions import Fraction as F
cases=0;roots=0;decay=axis=growth=0;sweeps=0;checked=0;samples=0;obstructed=0;examples=[]
for line in sys.stdin:
 d=json.loads(line)
 m=np.array(d["a"],dtype=float)
 k=sp.Matrix(d['a'])
 e=la.eigvals(m)
 r=d["verdict"]
 cases+=1
 roots+=len(e)
 q=tuple(map(int,r["polynomial"]))
 assert q==tuple(k.charpoly().all_coeffs()),(d,q)
 if np.any((np.abs(e.real)<1e-4)&(np.abs(e.real)>1e-9)):continue
 g=np.sum(e.real>1e-9)
 a=np.sum(np.abs(e.real)<=1e-9)
 assert g==r["growing"] and a==r["axis"],(e,r)
 growth+=g;axis+=a;decay+=len(e)-a-g;checked+=1
 if 'range' not in d:continue
 sweeps+=1
 b=np.array(d["b"],dtype=float)
 z=d["range"];obstructed+=int(z["obstructed"])
 cuts=z["roots"]
 n=sp.Symbol("u")
 poly=sp.Poly(sum(int(v)*n**i for i,v in enumerate(z['polynomial'])),n)
 if not z['obstructed']:
  assert int(poly.count_roots(0,1))==len(cuts)
  for c in cuts:
   lo=(F(c["lo"])+2)/4;hi=(F(c["hi"])+2)/4
   assert int(poly.count_roots(lo,hi))==1,(c,d)
 for t in np.linspace(-2,2,39):
  if any(float(F(x['lo']))-1e-8<=t<=float(F(x['hi']))+1e-8 for x in cuts):continue
  aa=la.eigvals(m+t*b)
  if (np.abs(aa.real)<1e-6).any():continue
  v=sum(t>float(F(c['hi']))for c in cuts)
  stable=max(aa.real)<0
  predicted=any(x["right"]==v and not x["growing"] for x in z['bands'])
  assert stable==predicted,(d,t,aa)
  samples+=1
 if sum(x['growing']==0 for x in z['bands'])>1:examples.append(d["a"]+[d["b"]])
print({k:int(v)for k,v in zip("matrices modes growing axis decaying comparable ranges samples obstructed".split(),[cases,roots,growth,axis,decay,checked,sweeps,samples,obstructed])})

assert cases == 1800 and sweeps == 420 and len(examples) > 0
print('Families with separated decay intervals',len(examples))
