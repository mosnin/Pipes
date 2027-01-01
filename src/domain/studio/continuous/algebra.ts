import {fail} from "../format";
import type {Q} from "../invariance/fraction";

// Integer endpoints count units of 2^-128. Multiplication rounds down at
// the low endpoint and up at the high endpoint, including negative values.
export const bits=128n,unit=1n<<bits;
const bound=unit<<250n;
export function guard(x:bigint){
  if(x>bound||x< -bound)fail("The continuous bound grew too large. Shorten the horizon or rescale the equations.");
  return x;
}
export const abs=(x:bigint)=>x<0n?-x:x;
export const min=(x:bigint,y:bigint)=>x<y?x:y;
export const max=(x:bigint,y:bigint)=>x>y?x:y;
export const ceiling=(x:bigint,d:bigint)=>x/d+(x>0n&&x%d!==0n?1n:0n);
export const lowerDiv=(x:bigint,d:bigint)=>-ceiling(-x,d);
export const up=(n:bigint)=>-((-n)>>bits);
export const timesUp=(a:bigint,b:bigint)=>guard(up(a*b));
export type Band=readonly [bigint,bigint];
export type Vec=Band[];
export type Mat=Vec[];
export const zero:Band=[0n,0n],one:Band=[unit,unit];
export const band=(x:Q):Band=>x.n===0n?zero:[guard(lowerDiv(x.n*unit,x.d)),guard(ceiling(x.n*unit,x.d))];
export const neg=([x,y]:Band):Band=>[-y,-x];
export function plus(a:Band,b:Band):Band{return [guard(a[0]+b[0]),guard(a[1]+b[1])];}
export function minus(a:Band,b:Band):Band{return [guard(a[0]-b[1]),guard(a[1]-b[0])];}
export function hi([lo,up]:Band){return max(-lo,up);}
export function lo([l,h]:Band){return max(0n,max(l,-h));}
export function sign([a,b]:Band):-1|0|1{return a>0n?1:b<0n?-1:0;}
export function divide(a:Band,d:bigint):Band{
  if(d<=0n)fail("Use a positive divisor.");
  return [lowerDiv(a[0],d),ceiling(a[1],d)];
}
export function multiply([a,b]:Band,[c,d]:Band):Band{
  if((!a&&!b)||(!c&&!d))return zero;
  const ac=a*c,ad=a*d,bc=b*c,bd=b*d;
  return [guard(min(min(ac,ad),min(bc,bd))>>bits),guard(up(max(max(ac,ad),max(bc,bd))))];
}

// Dot products accumulate at twice the working precision. Only the final
// sum is rounded. Dimensions are fixed when the system is compiled.
export function dot(a:Vec,b:Vec):Band{
  if(a.length!==b.length)fail("Incompatible reachability directions.");
  let l=0n,h=0n;
  for(let i=0;i<a.length;i++){
    const [x,y]=a[i],[z,w]=b[i];
    if((!x&&!y)||(!z&&!w))continue;
    const p=x*z,q=x*w,r=y*z,s=y*w;
    l+=min(min(p,q),min(r,s));h+=max(max(p,q),max(r,s));
  }
  if(!l&&!h)return zero;
  return [guard(l>>bits),guard(up(h))];
}
export function posDot(a:bigint[],b:bigint[]){
  if(a.length!==b.length)fail("Incompatible magnitude bounds.");
  let sum=0n;
  for(let i=0;i<a.length;i++)sum+=a[i]*b[i];
  return guard(up(sum));
}
export const add=(a:Vec,b:Vec)=>a.map((x,i)=>plus(x,b[i]));
export const apply=(m:Mat,a:Vec)=>m.map(row=>dot(row,a));
export const transpose=<T>(m:T[][])=>m[0].map((_,j)=>m.map(row=>row[j]));
export const identity=(n:number):Mat=>Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?one:zero));
const sum=(a:Mat,b:Mat)=>a.map((x,i)=>add(x,b[i]));
function product(a:Mat,b:Mat){
  const rows=transpose(b);
  return a.map(x=>apply(rows,x));
}
export const norm=(m:Mat)=>m.reduce((s,row)=>max(s,row.reduce((t,c)=>t+hi(c),0n)),0n);

export type Step={e:Mat;f:Mat};
// E(t) = exp(t A), F(t) = integral from 0 to t of E(s) ds.
// E(2t) = E(t)^2 and F(2t) = F(t) + E(t) F(t).
export function twice({e,f}:Step):Step{
  return {e:product(e,e),f:sum(f,product(e,f))};
}

const degree=28;
// With ||A h||∞ ≤ 1/4, the tail after degree 28 has norm at most
// 2/(4^29 29!). The same bound applies before multiplying F by h.
const factorial=(n:bigint):bigint=>n?n*factorial(n-1n):1n;
const epsilon=ceiling(2n*unit,4n**29n*factorial(29n));

export function exponential(a:Mat,h:Band):Step{
  if(!a.length||a.some(row=>row.length!==a.length)||h[0]<=0n||h[1]<h[0])
    fail("Use a positive resolvable interval and a square state matrix.");
  let dt=h,scales=0;
  let x=a.map(row=>row.map(t=>multiply(t,dt)));
  while(norm(x)>unit/4n){
    if(++scales>16)fail("This clock is too coarse. Use more intervals or a shorter horizon.");
    dt=divide(dt,2n);
    if(!dt[0])fail("Rescale the time unit.");
    x=a.map(row=>row.map(t=>multiply(t,dt)));
  }
  let term=identity(a.length),e=term,f=term,exact=false;
  for(let k=1;k<=degree;k++){
    term=product(term,x).map(row=>row.map(t=>divide(t,BigInt(k))));
    if(!norm(term)){exact=true;break;}
    e=sum(e,term);
    f=sum(f,term.map(row=>row.map(t=>divide(t,BigInt(k+1)))));
  }
  // An exactly zero power kills all subsequent terms. Otherwise keep
  // the full analytic remainder even if the last term is only one unit.
  // Do not let analytic rounding create artificial paths into an
  // independent instrument or a stock with an exactly constant derivative.
  const paths=x.map(row=>row.map(t=>hi(t)>0n));
  for(let k=0;k<a.length;k++)
    for(let i=0;i<a.length;i++)if(paths[i][k])
      for(let j=0;j<a.length;j++)if(paths[k][j])paths[i][j]=true;
  const widen=(i:number)=>([l,r]:Band,j:number):Band=>exact||!paths[i][j]?[l,r]:[l-epsilon,r+epsilon];
  let out:Step={e:e.map((row,i)=>row.map(widen(i))),f:f.map((row,i)=>row.map(widen(i)).map(t=>multiply(t,dt)))};
  for(let k=0;k<scales;k++)out=twice(out);
  return out;
}

// A nonnegative matrix exponential bounds |exp(sA)| entrywise at every
// intermediate s by the power series and the triangle inequality.
export function inside(a:Mat,h:Band){
  const b=a.map(row=>row.map(x=>[hi(x),hi(x)] as Band));
  return exponential(b,h).e.map(row=>row.map(hi));
}

export function ladder(a:Mat,h:Band,n:number){
  if(!Number.isInteger(n)||n<1||n>4096||(n&(n-1)))fail("Use a power of two for the number of intervals.");
  const powers=[exponential(a,h)];
  for(let i=1;i<n;i*=2)powers.push(twice(powers[powers.length-1]));
  // Applying to rows via dot products only needs the transposes.
  return powers.map(({e,f})=>({e:transpose(e),f:transpose(f)}));
}

export type Direction={value:Vec;integral:Vec};
export function advance(v:Direction,s:Step):Direction{
  return {value:apply(s.e,v.value),integral:add(v.integral,apply(s.f,v.value))};
}
// Use the top power directly for the final endpoint. Repeated one-step
// interval products would magnify rounding errors even for pure rotations.
export function endpoints(row:Vec,steps:Step[]){
  const root={value:row,integral:row.map(()=>zero)},result:Direction[]=[root];
  function half(start:Direction,i:number){
    if(i<=0)return;
    const mid=advance(start,steps[i-1]);
    half(start,i-1);
    result.push(mid);
    half(mid,i-1);
  }
  half(root,steps.length-1);
  result.push(advance(root,steps[steps.length-1]));
  return result;
}
