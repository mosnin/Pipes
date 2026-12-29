import {fail} from "../format";
import {one,Q,zero} from "../invariance/fraction";
import {abs,max,type Matrix} from "../propagation/matrix";

// Dyadic interval arithmetic for finite-time impulse kernels. This code
// never decides a sign or a limit by comparing binary floating-point values.
export const bits=144n,U=1n<<bits;
export const ceiling=(n:bigint,d:bigint)=>(n+d-1n)/d;
export const div=(v:bigint,d:bigint)=>v<0n?-ceiling(-v,d):v/d;
export const round=(v:bigint)=>-((-v)>>bits);
export const hi=(a:bigint,b:bigint)=>a>b?a:b;
export const lo=(a:bigint,b:bigint)=>a<b?a:b;

export type Interval={l:bigint;h:bigint};
export type Box=Interval[][];
export const lowAbs=(x:Interval)=>hi(0n,hi(-x.h,x.l));
export const highAbs=(x:Interval)=>hi(-x.l,x.h);
export const span=(x:Interval):Interval=>({l:lo(0n,x.l),h:hi(0n,x.h)});
export const plus=(x:Interval,y:Interval):Interval=>({l:x.l+y.l,h:x.h+y.h});
export const add=(x:Box,y:Box)=>x.map((r,i)=>r.map((a,j)=>plus(a,y[i][j])));
export function unit(n:number){
  return Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?{l:U,h:U}:{l:0n,h:0n}));
}
export const enclose=(v:Q)=>({l:div(v.n*U,v.d),h:-div(-v.n*U,v.d)});
export const real=(n:bigint)=>new Q(n,U);
export const mag=(x:Box)=>x.map(row=>row.map(highAbs));
const cap=1n<<400n;

// Sum products before rounding. A failed size check abandons this proof.
export function times(x:Box,y:Box,k=1n){
  return x.map(row=>y[0].map((_,j)=>{
    let l=0n,h=0n;
    for(let p=0;p<row.length;p++){
      const a=row[p],b=y[p][j];
      if((!a.l&&!a.h)||(!b.l&&!b.h))continue;
      const w=a.l*b.l,z=a.h*b.h;
      if(a.l>=0n&&b.l>=0n){l+=w;h+=z;}
      else if(a.h<=0n&&b.h<=0n){l+=z;h+=w;}
      else{
        const u=a.l*b.h,v=a.h*b.l;
        l+=lo(lo(w,z),lo(u,v));h+=hi(hi(w,z),hi(u,v));
      }
    }
    if(k===1n){l=l>>bits;h=round(h);}
    else{l=div(l,k*U);h=-div(-h,k*U);}
    if(h<l||h>=cap||l<=-cap)fail("This interval grew too large. Shorten the horizon or rescale the system.");
    return {l,h};
  }));
}
function divide(m:Box,k:bigint){
  return m.map(row=>row.map(({l,h})=>({l:div(l,k),h:-div(-h,k)})));
}
// A zero without a directed path remains exactly zero in every
// power. Widening it would give a disconnected channel a spurious
// disturbance and make a zero-tolerance limit impossible to prove.
function closure(a:Matrix){
  const seen=a.map((row,i)=>row.map((v,j)=>i===j||!!v.n));
  for(let k=0;k<a.length;k++)for(let i=0;i<a.length;i++)if(seen[i][k])
    for(let j=0;j<a.length;j++)seen[i][j]||=seen[k][j];
  return seen;
}
function widen(m:Box,eps:bigint,seen:boolean[][]){
  return m.map((row,i)=>row.map(({l,h},j)=>{
    if(seen[i][j])return {l:l-eps,h:h+eps};
    if(l||h)fail("The impulse reached a disconnected state.");
    return {l,h};
  }));
}
export const order=28;
export function intervalKernel(a:Matrix,refine:number){
  const norm=a.map(r=>r.map(abs).reduce((x,y)=>x.plus(y),zero)).reduce(max);
  if(!norm.n)fail("Choose at least one dynamic equation.");
  const limit=one.over(norm).over(new Q(8n));
  let step=one;
  while(step.cmp(limit)>0){
    if(step.d>=1n<<96n)fail("Rescale the model clock.");
    step=step.over(new Q(2n));
  }
  while(step.times(new Q(2n)).cmp(limit)<=0){
    if(step.n>=1n<<96n)fail("Rescale the model clock.");
    step=step.times(new Q(2n));
  }
  step=step.over(new Q(1n<<BigInt(refine)));
  const factor=step.times(norm);
  const b=a.map(r=>r.map(x=>enclose(x.times(step))));
  let term=unit(a.length),end=term,tube=term,mean=term,den=1n;
  for(let k=1;k<=order;k++){
    term=times(term,b,BigInt(k));
    end=add(end,term);
    tube=add(tube,term.map(r=>r.map(span)));
    mean=add(mean,divide(term,BigInt(k+1)));
    den*=8n*BigInt(k);
  }
  // For B = h A, ||B||∞ ≤ 1/8. Uniformly on [0,1] the omitted
  // series has norm at most 2 / (8^(N+1) (N+1)!).
  const eps=ceiling(2n*U,den*8n*BigInt(order+1));
  const seen=closure(a);
  return {step,factor,eps:real(eps),end:widen(end,eps,seen),tube:widen(tube,eps,seen),mean:widen(mean,eps,seen)};
}
