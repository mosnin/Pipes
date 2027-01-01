import {Q,zero} from "../invariance/fraction";
import {fail} from "../format";
import {compare,max,min,type Matrix,type Response} from "./matrix";
import type {Envelopes} from "./limits";

// Uniformize a positive comparison system. At rate d = max(-M_ii),
// P = I + M/d is nonnegative. If r = (-M)^-1 b then P r + b/d = r.
// Starting at 0, every discrete step is in [0,r] and increasing. Use
// dimensionless coordinates and round outward at each operation.
const bits=120n,S=1n<<bits;
const ticks=1n<<28n,last=128n*ticks;
const count=288;
const up=(n:bigint,d:bigint)=>(n+d-1n)/d;
function interval(n:bigint,d:bigint){
  if(n<0n||n>d||d<=0n)fail("Invalid comparison weight.");
  return {lo:S*n/d,hi:up(S*n,d)};
}
type Pair=ReturnType<typeof interval>;

function prepare(matrix:Matrix,r:Q[],rates:Q[],d:Q,active:number[]){
  const c=compare(matrix);
  const index=r.flatMap((x,i)=>x.n?[i]:[]);
  const rows=index.map(i=>{
    const base=interval(rates[i].n*r[i].d*d.d,rates[i].d*r[i].n*d.n);
    const terms=index.flatMap((j,k)=>{
      const a=i===j?c[i][i].plus(d):c[i][j];
      if(!a.n)return [];
      const pair=interval(a.n*r[j].n*r[i].d*d.d,a.d*r[j].d*r[i].n*d.n);
      return [{...pair,k}];
    });
    return {base,terms};
  });
  let prev=rows.map(()=>({lo:0n,hi:0n}));
  const chosen=active.map(i=>index.indexOf(i));
  const out:Pair[][]=[chosen.map(k=>prev[k])];
  for(let step=1;step<=count;step++){
    prev=rows.map(({base,terms})=>{
      let l=base.lo*S,h=base.hi*S;
      for(const {lo,hi,k} of terms){
        l+=lo*prev[k].lo;h+=hi*prev[k].hi;
      }
      return {lo:l>>bits,hi:h>S*S?S:up(h,S)};
    });
    out.push(chosen.map(k=>prev[k]));
  }
  return out;
}

/** The Poisson normalization exp(-s) cancels in the quotient. Bound
 * every omitted term by the geometric tail starting with s/(N+1).
 * All quantities are integers. A positive lower endpoint is never
 * produced by an underflowed upper estimate. */
function mixture(seq:Pair[][],s:bigint){
  if(s<0n||s>last)fail("Outside the transient comparison window.");
  const n=seq[0].length;
  const lo=Array<bigint>(n).fill(0n),hi=lo.slice();
  let l=S,h=S,low=S,high=S,tail=0n;
  for(let k=1;k<=count;k++){
    const den=BigInt(k)*ticks;
    l=l*s/den;h=up(h*s,den);
    low+=l;high+=h;
    for(let i=0;i<n;i++){
      lo[i]+=l*seq[k][i].lo;
      hi[i]+=h*seq[k][i].hi;
    }
    if(s<den+ticks){
      tail=up(h*s,den+ticks-s);
      if(tail*S<=low)break;
    }
  }
  return lo.map((n,i)=>{
    const lower=n/(high+tail),upper=up(hi[i]+tail*S,low);
    if(lower>upper||lower>S)fail("Transient interval crossed.");
    return {lo:lower,hi:upper>S?S:upper};
  });
}

function test(value:bigint,peak:Q,limit:Q){
  return value*peak.n*limit.d>S*peak.d*limit.n;
}
/** A sign change of coordinates makes the bound attainable at all times
 * if the signed network is balanced. Otherwise show the comparison only.
 * Until the lower time every admissible disturbance is inside every limit.
 * The upper time needs a separate witness. */
export function transient(matrix:Matrix,r:Response,env:Envelopes,duration:Q){
  const {states,bound}=env;
  const d=states.map(x=>x.drain).reduce(max);
  const active=states.flatMap(v=>v.limit&&v.high.n?[v.index]:[]);
  if(!active.length)return;
  const seq=prepare(matrix,bound,states.map(x=>x.rate),d,active);
  const time=(k:bigint)=>new Q(k,ticks).over(d);
  const check=(s:bigint)=>{
    const values=mixture(seq,s);
    let maybe=false;
    for(let j=0;j<values.length;j++){
      const {limit,high,index}=states[active[j]];
      if(test(values[j].lo,high,limit!))return {kind:"above" as const,index};
      maybe||=test(values[j].hi,high,limit!);
    }
    return maybe?{kind:"unknown" as const}:{kind:"below" as const};
  };
  const allTime=env.status==="within";
  let left=0n,right=last;
  let earliest:number|undefined;
  if(!allTime){
    const end=check(right);
    if(end.kind==="above")earliest=end.index;
    if(end.kind==="below")left=last;
    while(right-left>1n){
      const m=(right+left)>>1n;
      const x=check(m);
      if(x.kind==="above"){right=m;earliest=x.index;}
      else if(x.kind==="below")left=m;
      else break;
    }
  }
  const fallback=states.filter(x=>x.crosses).sort((a,b)=>a.crosses!.at.cmp(b.crosses!.at))[0];
  const hit=earliest!==undefined&&r.signs?{by:time(right),index:earliest,method:"step" as const}:
    fallback?{by:fallback.crosses!.at,index:fallback.index,method:"steady" as const}:undefined;
  if(hit&&hit.by.cmp(time(left))<=0)fail("Contradictory time bounds.");
  // Use a common time grid for every displayed state. Retain the exact
  // intervals, even if the width is invisible at the chart scale.
  const stop=min(time(last),max(duration,hit?hit.by.times(new Q(5n,4n)):zero));
  const size=stop.times(d);
  const end=up(size.n*ticks,size.d);
  const samples=Array.from({length:33},(_,i)=>{
    const s=end*BigInt(i)/32n;
    return {at:time(s),values:mixture(seq,s).map(({lo,hi})=>[new Q(lo,S),new Q(hi,S)] as const)};
  });
  return {allTime,active,attainable:!!r.signs,safeUntil:allTime?undefined:time(left),hit,
    comparisonBy:earliest===undefined?undefined:time(right),
    horizon:time(last),rate:d,samples};
}
