import {fail} from "../format";
import type {Q} from "../invariance/fraction";

// Fixed dyadic intervals. >> rounds toward -infinity, including for
// negative operands. Do not use JS number arithmetic for a verdict.
const bits=112n;
export const unit=1n<<bits;
export type Box={lo:bigint;hi:bigint};
export type Matrix=Box[][];
const limit=1n<<490n;
const point=(t:bigint):Box=>({lo:t,hi:t});
export const nil=point(0n);
export const one=point(unit);
const min=(a:bigint,b:bigint)=>a<b?a:b;
const max=(a:bigint,b:bigint)=>a>b?a:b;
function box(lo:bigint,hi:bigint){
  if(lo>hi||lo<=-limit||hi>=limit)fail("Switching enclosure exceeds the working range. Shorten holds or rescale the equations.");
  return {lo,hi};
}
export const plus=(a:Box,b:Box)=>box(a.lo+b.lo,a.hi+b.hi);
export const minus=(a:Box,b:Box)=>box(a.lo-b.hi,a.hi-b.lo);
export const neg=(a:Box)=>box(-a.hi,-a.lo);
export function mul(a:Box,b:Box){
  const r=a.lo*b.lo,s=a.lo*b.hi,t=a.hi*b.lo,u=a.hi*b.hi;
  return box(min(min(r,s),min(t,u))>>bits,-((-max(max(r,s),max(t,u)))>>bits));
}
function floor(n:bigint,d:bigint){return n>=0n?n/d:-((-n+d-1n)/d);}
export const fraction=(n:bigint,d:bigint)=>{
  if(d<=0n)fail("A positive enclosure denominator is required.");
  return box(floor(n*unit,d),-floor(-n*unit,d));
};
export const rational=(q:Q)=>fraction(q.n,q.d);
export const enclose=(a:Q[][])=>a.map(r=>r.map(rational));
export const mid=(a:Box)=>Number(a.lo+a.hi)/(2*Number(unit));
export const center=(a:Matrix)=>a.map(r=>r.map(mid));
export const make=<T>(n:number,f:(i:number,j:number)=>T)=>Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>f(i,j)));
export const eye=(n:number)=>make(n,(i,j)=>i===j?one:nil);
export const transpose=(a:Matrix)=>make(a.length,(i,j)=>a[j][i]);
export const diff=(a:Matrix,b:Matrix)=>make(a.length,(i,j)=>minus(a[i][j],b[i][j]));
export const sum=(a:Matrix,b:Matrix)=>make(a.length,(i,j)=>plus(a[i][j],b[i][j]));
export function product(a:Matrix,b:Matrix){
  return make(a.length,(i,j)=>{
    let v=nil;
    for(let k=0;k<a.length;k++){
      const x=a[i][k],y=b[k][j];
      if((x.hi||x.lo)&&(y.hi||y.lo))v=plus(v,mul(x,y));
    }
    return v;
  });
}
export class Meter{
  work=0;
  add(n:number){
    this.work+=n;
    if(this.work>4_000_000)fail("Switching work limit reached. Choose a smaller boundary or fewer regimes.");
  }
}
// An enclosure of exp(A t). After scaling, ||C||_inf <= 1/2.
// The tail after term 28 is at most 2 / (2^29 29!) < 2^-112.
// Outward rounding encloses the polynomial, then each squaring.
export function flow(a:Matrix,t:Q,meter:Meter){
  const n=a.length;
  if(!t.n)return eye(n);
  if(t.n<0n)fail("Use a nonnegative hold.");
  const dt=rational(t);
  let c=make(n,(i,j)=>mul(a[i][j],dt));
  let s=0;
  while(c.some(row=>row.reduce((z,b)=>z+max(-b.lo,b.hi),0n)>unit/2n)){
    if(++s>16)fail("Shorten the hold or reduce the fastest rate for this boundary.");
    c=c.map(row=>row.map(b=>box(b.lo>>1n,-((-b.hi)>>1n))));
  }
  meter.add((28+s)*n**3);
  const id=eye(n);
  let y=id;
  for(let j=28n;j>0n;j--){
    const m=product(c,y);
    y=make(n,(i,k)=>plus(id[i][k],box(floor(m[i][k].lo,j),-floor(-m[i][k].hi,j))));
  }
  y=y.map(row=>row.map(x=>box(x.lo-1n,x.hi+1n)));
  while(s-->0)y=product(y,y);
  return y;
}
// For a symmetric family of matrices, enclose the pivots of every
// Schur complement. A lower endpoint of zero never passes a strict test.
export function positive(a:Matrix){
  const x=a.map(r=>r.slice()),pivots:Box[]=[];
  for(let k=0;k<x.length;k++){
    const p=x[k][k];
    if(p.lo<=0n)return undefined;
    pivots.push(p);
    const inverse=box(unit*unit/p.hi,(unit*unit+p.lo-1n)/p.lo);
    for(let i=k+1;i<x.length;i++){
      const m=mul(x[i][k],inverse);
      for(let j=k+1;j<=i;j++)x[i][j]=minus(x[i][j],mul(m,x[j][k]));
    }
  }
  return pivots;
}
// Laplace expansion with shared subdeterminants avoids unsafe interval
// division and branching on a numerical pivot, including at singularities.
export function determinant(a:Matrix,meter:Meter){
  const n=a.length;
  meter.add((1<<n)*n);
  const table:Box[]=[one];
  for(let set=1;set<1<<n;set++){
    let rest=set,count=0;
    while(rest){count++;rest&=rest-1;}
    let add=true,v=nil;
    for(let j=0;j<n;j++)if(set&(1<<j)){
      const term=mul(a[n-count][j],table[set^(1<<j)]);
      v=add?plus(v,term):minus(v,term);
      add=!add;
    }
    table.push(v);
  }
  return table[(1<<n)-1];
}
