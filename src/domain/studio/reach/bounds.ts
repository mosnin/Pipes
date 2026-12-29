import {fail} from "../format";
import {Q} from "../invariance/fraction";
import {add,bits,ceiling,enclose,hi,highAbs,intervalKernel,lowAbs,mag,real,round,span,times,U,unit,type Box} from "./interval";

export type Kernel=ReturnType<typeof intervalKernel>;
export type Grid={count:number;refine:number};
export const maxWork=1_500_000;
export const counts=[64,128,256,512,1024,2048,4096];
export function budget(n:number,count:number){
  return counts.includes(count)&&n>0&&n<=16&&count*n**3<=maxWork;
}
export function shape(n:number){
  const count=n>14?256:512;
  if(!budget(n,count))fail("The signed load check handles up to 16 affine states.");
  return {count,refine:0};
}
export function powers(k:Kernel,count:number){
  const turns=[k.end];
  for(let n=2;n<=count;n*=2){
    const t=turns.at(-1)!;
    turns.push(times(t,t));
  }
  return turns;
}
/** E(kh) from the binary expansion of k. Avoid wrapping the previous
 * interval in a new multiplication at every single time step. */
function stream(n:number,turns:Box[]){
  const stack:(Box|undefined)[]=[];
  return (i:number)=>{
    if(!i)return unit(n);
    let j=0;
    while(!(i & (1<<j))){stack[j]=undefined;j++;}
    let k=j+1;
    while(k<stack.length&&!stack[k])k++;
    const v=stack[k]?times(stack[k]!,turns[j]):turns[j];
    stack[j]=v;
    return v;
  };
}
export const clock=(k:Kernel,tick:number)=>k.step.times(new Q(BigInt(tick)));
export const distance=(k:Kernel,s:bigint)=>k.step.times(real(s));

// Let H be the full integral of |exp(At)| b and L a bound through T.
// H ≤ L + |exp(AT)| H. If the row norm contracts, start with the
// geometric sum and tighten by positive substitution, rounding up.
export function remainder(end:Box,peak:bigint[]){
  const m=mag(end);
  const q=m.map(r=>r.reduce((s,x)=>s+x,0n)).reduce(hi);
  if(q>=U)return {q};
  // Only components reached by a previous block can contribute
  // to the tail. Close the support before suppressing a zero row.
  const active=peak.map(v=>v>0n);
  for(let j=0;j<m.length;j++)
    m.forEach((row,i)=>{active[i]||=row.some((x,k)=>x>0n&&active[k]);});
  const worst=ceiling(peak.reduce(hi)*U,U-q);
  let bound=active.map(on=>on?worst:0n);
  for(let j=0;j<8;j++)bound=m.map((row,i)=>peak[i]+round(row.reduce((s,x,j)=>s+x*bound[j],0n)));
  return {q,tail:m.map(row=>round(row.reduce((s,x,j)=>s+x*bound[j],0n)))};
}

export function sum(k:Kernel,turns:Box[],count:number,rates:Q[],limits:(Q|undefined)[],target:number){
  const n=rates.length;
  const states=rates.map(()=>({lower:0n,upper:0n,constant:0n,fixed:0n,atEnd:0n,first:0,possible:0}));
  const terms=rates.map(enclose);
  const raw=rates.map(()=>({l:0n,h:0n}));
  const threshold=limits.map(x=>x?.over(k.step));
  const above=(v:bigint,b:Q)=>v*b.d>b.n*U;
  const history:string[]=[];
  const samples:{tick:number;lo:Q;high:Q;steady:Q;ceiling:Q}[]=[];
  const snap=(tick:number)=>{
    const s=states[target];
    samples.push({tick,lo:distance(k,s.lower),high:distance(k,s.upper),
      steady:distance(k,s.fixed),ceiling:distance(k,s.constant)});
  };
  snap(0);
  const next=stream(n,turns);
  let integrated=unit(n).map(row=>row.map(()=>({l:0n,h:0n})));
  const edge=rates.map(()=>({lo:0n,high:0n}));
  for(let tick=1;tick<=count;tick++){
    const start=next(tick-1);
    const mean=times(start,k.mean);
    const tube=times(start,k.tube);
    const total=add(integrated,mean);
    let code="";
    for(let i=0;i<n;i++){
      const state=states[i];
      let fixed=0n,constant=0n,low=0n,high=0n,atEnd=0n;
      for(let j=0;j<n;j++){
        const b=terms[j],v=mean[i][j],w=tube[i][j],z=total[i][j];
        const ramp=span(w);
        const support=lowAbs(v)*b.l;
        // A fixed sign on this entire time cell permits integration
        // before taking magnitudes. Otherwise enclose its maximum.
        const cap=(w.l>=0n||w.h<=0n?highAbs(v):highAbs(w))*b.h;
        if(cap<support)fail("A cell exceeded its enclosure.");
        low+=support;high+=cap;
        if(i===target){
          code+=!b.h?"0":v.l>0n?"+":v.h<0n?"-":"0";
          edge[j].lo+=support;edge[j].high+=cap;
        }
        // For one constant input the integral up to a partial cell is
        // its old value plus an unknown fraction of the signed tube.
        const before=integrated[i][j];
        const box={l:before.l+ramp.l,h:before.h+ramp.h};
        fixed+=lowAbs(z)*b.l;
        constant+=highAbs(box)*b.h;
        atEnd+=highAbs(z)*b.h;
      }
      raw[i].l+=low;raw[i].h+=high;
      state.lower=raw[i].l>>bits;state.upper=round(raw[i].h);
      state.fixed=hi(state.fixed,fixed>>bits);
      state.constant=hi(state.constant,round(constant));
      state.atEnd=round(atEnd);
      if(state.lower>state.upper||state.fixed>state.constant||state.fixed>state.lower)
        fail("A signed history escaped its enclosure.");
      const b=threshold[i];
      if(b&&!state.first&&above(state.lower,b))state.first=tick;
      if(b&&!state.possible&&above(state.upper,b))state.possible=tick;
    }
    if(tick%(count/64)===0)snap(tick);
    integrated=total;
    history.push(code);
  }
  const {q,tail}=remainder(turns.at(-1)!,states.map(s=>s.upper));
  return {states,q,tail,history,samples,edge};
}
