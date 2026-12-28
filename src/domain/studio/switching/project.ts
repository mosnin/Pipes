import {center,make} from "./interval";
import {proposeEnergy,type Handoff} from "./energy";
import type {Model} from "./model";

// This is a search for witnesses only. Success goes back through the
// dyadic proof checker. Failure has no mathematical interpretation.
type Mat=number[][];
const eye=(n:number):Mat=>make(n,(i,j)=>i===j?1:0);
const apply=(a:Mat,x:number[])=>a.map(r=>r.reduce((v,k,i)=>v+k*x[i],0));
function times(p:Mat,a:Mat,flip=false){
  return make(a.length,(i,j)=>{
    let v=0;
    for(let k=0;k<p.length;k++)v+=(flip?p[k][i]:p[i][k])*a[k][j];
    return v;
  });
}
// A few Jacobi sweeps find a direction along which the requested form is
// too small. Even a poor direction yields a valid separating half-space
// when the evaluated quadratic form falls below the target.
function direction(r:Mat){
  const n=r.length,s=eye(n);
  for(let sweep=0;sweep<5;sweep++){
    let change=false;
    for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
      const b=r[i][j];
      if(Math.abs(b)<=1e-13*(1+Math.abs(r[i][i])+Math.abs(r[j][j])))continue;
      change=true;
      const z=(r[j][j]-r[i][i])/(2*b);
      const t=(z>=0?1:-1)/(Math.abs(z)+Math.sqrt(1+z*z));
      const c=1/Math.sqrt(1+t*t),d=t*c;
      r[i][i]-=t*b;
      r[j][j]+=t*b;
      r[i][j]=r[j][i]=0;
      for(let k=0;k<n;k++){
        if(k!==i&&k!==j){
          const x=r[k][i],y=r[k][j];
          r[k][i]=r[i][k]=x*c-y*d;
          r[k][j]=r[j][k]=x*d+y*c;
        }
        const a=s[k][i],q=s[k][j];
        s[k][i]=a*c-q*d;
        s[k][j]=a*d+q*c;
      }
    }
    if(!change)break;
  }
  let k=0;
  for(let i=1;i<n;i++)if(r[i][i]<r[k][k])k=i;
  return {x:s.map(row=>row[k]),value:r[k][k]};
}
type Constraint={kind:"state";i:number}|{kind:"rate";i:number;a:Mat}|{kind:"switch";i:number;j:number;f:Mat};
function evaluate(ps:Mat[],g:Constraint){
  const i=g.i,p=ps[i],n=p.length;
  const pm=g.kind==="rate"?times(p,g.a):g.kind==="switch"?times(g.f,times(ps[g.j],g.f),true):undefined;
  const r=make(n,(k,l)=>g.kind==="rate"?-pm![k][l]-pm![l][k]:p[k][l]-(pm?.[k][l]??0));
  const {x,value}=direction(r);
  return {x,value};
}
function project(ps:Mat[],g:Constraint){
  const {i}=g,p=ps[i],n=p.length;
  const {x,value}=evaluate(ps,g);
  if(value>=.95)return value;
  // P_i, -(A_i' P_i + P_i A_i), P_i - F_i' P_j F_i respectively.
  const ax=g.kind==="rate"?apply(g.a,x):undefined;
  const fx=g.kind==="switch"?apply(g.f,x):undefined;
  const grad=make(n,(k,l)=>ax?-ax[k]*x[l]-x[k]*ax[l]:x[k]*x[l]);
  let length=0;
  for(let k=0;k<n;k++)for(let l=0;l<n;l++)length+=grad[k][l]**2+(fx?(fx[k]*fx[l])**2:0);
  if(length<1e-30||!Number.isFinite(length))return -Infinity;
  const step=1.5*(1-value)/length;
  for(let k=0;k<n;k++)for(let l=0;l<n;l++){
    p[k][l]+=step*grad[k][l];
    if(g.kind==="switch"&&fx)ps[g.j][k][l]-=step*fx[k]*fx[l];
  }
  return value;
}
// Central cuts in the trace-one affine space. The Frobenius norm of a
// positive trace-one family cannot exceed 1. This second search helps
// near a barely separating boundary where cyclic projections stagnate.
function separate(m:Model,constraints:Constraint[],edges:Handoff[]|undefined,search:Search,cap:number){
  const n=m.states.length,count=edges?m.modes.length:1;
  const d=count*n*(n+1)/2,rank=d-1;
  if(rank<2||d>48)return;
  const entries=Array.from({length:count},(_,i)=>i).flatMap(i=>
    Array.from({length:n},(_,j)=>Array.from({length:j+1},(_,k)=>({i,j,k}))).flat());
  const trace=entries.map(({j,k})=>j===k?1/Math.sqrt(n*count):0);
  const center=trace.map(t=>t/Math.sqrt(n*count));
  const radius=make(d,(j,k)=>(j===k?1:0)-trace[j]*trace[k]);
  const ps=Array.from({length:count},()=>eye(n));
  const charge=constraints.length*n**3+d*d;
  for(let t=0;t<cap&&search.remaining>=charge;t++){
    search.remaining-=charge;
    search.iterations++;
    entries.forEach(({i,j,k},r)=>{ps[i][j][k]=ps[i][k][j]=center[r]/(j===k?1:Math.SQRT2);});
    let worst=Infinity;
    let cut:number[]|undefined;
    for(const g of constraints){
      const {value,x}=evaluate(ps,g);
      if(value>=worst||value>1e-11)continue;
      const ax=g.kind==="rate"?apply(g.a,x):undefined;
      const fx=g.kind==="switch"?apply(g.f,x):undefined;
      const slope=entries.map(({i,j,k})=>{
        const a=i===g.i?ax?-ax[j]*x[k]-x[j]*ax[k]:x[j]*x[k]:
          fx&&g.kind==="switch"&&i===g.j?-fx[j]*fx[k]:0;
        return j===k?a:a*Math.SQRT2;
      });
      worst=value;cut=slope;
    }
    if(!cut)return proposeEnergy(m,ps,edges);
    const v=apply(radius,cut);
    const size=Math.sqrt(v.reduce((s,q,i)=>s+q*cut![i],0));
    if(!(size>1e-20))return;
    for(let i=0;i<d;i++){
      v[i]/=size;
      center[i]+=v[i]/(rank+1);
    }
    for(let i=0;i<d;i++)for(let j=0;j<=i;j++){
      radius[i][j]=radius[j][i]=rank**2/(rank**2-1)*(radius[i][j]-2*v[i]*v[j]/(rank+1));
    }
  }
}
export class Search{
  remaining=28_000_000;
  iterations=0;
  solve(m:Model,edges?:Handoff[],cap=80,cuts=0){
    const n=m.states.length;
    const ps=Array.from({length:edges?m.modes.length:1},()=>eye(n));
    const constraints:Constraint[]=[
      ...ps.map((_,i)=>({kind:"state" as const,i})),
      ...m.modes.map(({a},i)=>({kind:"rate" as const,i:edges?i:0,a:center(a)})),
      ...(edges??[]).map(({i,j,f})=>({kind:"switch" as const,i,j,f:center(f)}))
    ];
    const charge=constraints.length*n**3;
    for(let it=0;it<cap&&this.remaining>=charge;it++){
      this.remaining-=charge;
      this.iterations++;
      let smallest=Infinity;
      for(const g of constraints){
        const v=project(ps,g);
        if(!Number.isFinite(v))return;
        smallest=Math.min(smallest,v);
      }
      if(smallest>0||it+1===cap||[2,6,14,30,62].includes(it)){
        const proof=proposeEnergy(m,ps,edges);
        if(proof)return proof;
      }
    }
    if(cuts)return separate(m,constraints,edges,this,cuts);
  }
}
