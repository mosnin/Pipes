import {fail} from "../format";
import {decimal,type Q} from "../invariance/fraction";
import type {Model} from "./model";
import {determinant,diff,eye,flow,fraction,make,nil,plus,product,sum,unit,
  type Matrix,type Meter} from "./interval";

export type Leg={mode:number;duration:number};
export type Cycle=Leg[];
export class Flights{
  private cache=new Map<string,Matrix>();
  constructor(private m:Model){}
  at(i:number,t:Q){
    const key=i+"@"+t;
    let r=this.cache.get(key);
    if(!r){
      r=flow(this.m.modes[i].a,t,this.m.meter);
      this.cache.set(key,r);
    }
    return r;
  }
}
const test=(p:Matrix,negative:boolean,k:bigint,meter:Meter)=>{
  const x=fraction(k,1073741824n);
  const t=make(p.length,(i,j)=>i===j?x:nil);
  return determinant(negative?sum(t,p):diff(t,p),meter);
};
// A negative det(rI + M) implies some real eigenvalue below -r,
// since the determinant becomes positive for sufficiently large r.
// The same argument applied to det(rI - M) detects a positive mode.
function bracket(p:Matrix,negative:boolean,meter:Meter){
  const atOne=test(p,negative,1073741824n,meter);
  if(atOne.hi>=0n)return;
  let lo=1073741824n,hi=2n*lo,proof=atOne;
  let other=test(p,negative,hi,meter);
  while(other.hi<0n&&hi<1073741824n*1024n){
    lo=hi;proof=other;hi*=2n;
    other=test(p,negative,hi,meter);
  }
  while(hi-lo>1n&&other.lo>0n){
    const k=(lo+hi)/2n;
    const v=test(p,negative,k,meter);
    if(v.hi<0n){lo=k;proof=v;}
    else if(v.lo>0n){hi=k;other=v;}
    else break;
  }
  return {kind:negative?"negative" as const:"positive" as const,
    lower:Number(lo)/1073741824,atOne,proof,...(other.lo>0n?{upper:Number(hi)/1073741824,other}:{})};
}
// Repeated or complex pairs can hide from the determinant sign test.
// |tr(M^q)| <= n rho(M)^q. Test a dyadic lower bound without logs.
function traceBound(p:Matrix,meter:Meter){
  let a=p;
  for(let q=1n;q<=256n;q*=2n){
    const t=a.reduce((s,r,i)=>plus(s,r[i]),nil);
    const n=BigInt(p.length);
    const v=t.lo>0n?t.lo:-t.hi;
    if(v>n*unit){
      let l=1073741824n,r=2n*l;
      const works=(k:bigint)=>v*1073741824n**q>unit*n*k**q;
      while(works(r)){l=r;r*=2n;}
      while(r-l>1n){
        const k=(l+r)/2n;
        if(works(k))l=k;else r=k;
      }
      return {kind:"trace" as const,power:Number(q),proof:t,lower:Number(l)/1073741824};
    }
    if(q!==256n){
      meter.add(p.length**3);
      a=product(a,a);
    }
  }
}
export function growth(p:Matrix,meter:Meter){
  return bracket(p,true,meter)??bracket(p,false,meter)??traceBound(p,meter);
}
export function checkCycle(m:Model,schedule:Cycle){
  if(!schedule.length||schedule.length>12)fail("Use a cycle of 1 to 12 periods.");
  for(const [k,{mode:i,duration}] of schedule.entries()){
    const item=m.modes[i],j=schedule[(k+1)%schedule.length].mode;
    if(!item||!Number.isInteger(i)||!Number.isFinite(duration)||duration<=0||duration>1e6||
      decimal(duration).cmp(item.hold)<0)fail("Check every regime and its minimum hold.");
    if(schedule.length>1&&!item.next.includes(j))fail("The cycle uses an unavailable handoff.");
  }
}
export function transition(m:Model,schedule:Cycle,flights:Flights){
  checkCycle(m,schedule);
  return schedule.reduce((p,{mode,duration})=>{
    m.meter.add(p.length**3);
    return product(flights.at(mode,decimal(duration)),p);
  },eye(m.states.length));
}
// Breadth first, shortest loops first. Include closed walks with repeated
// interior vertices. Keep one representative of each cyclic rotation.
export function paths(m:Model){
  const queue=m.modes.map((_,i)=>[i]);
  const closed:number[][]=[];
  for(let h=0;h<queue.length&&h<512&&closed.length<48;h++){
    const path=queue[h],i=path.at(-1)!;
    for(const j of m.modes[i].next){
      if(j<path[0])continue;
      if(j===path[0]){
        const word=path.join("");
        if(path.every((_,k)=>!k||word<word.slice(k)+word.slice(0,k)))closed.push(path);
      }
      if(path.length<Math.min(10,m.modes.length*2+2))queue.push([...path,j]);
    }
  }
  return closed;
}
export function cycles(m:Model,flights:Flights,base:number,firstOnly=false):{checked:number;first?:Cycle;witness?:Witness;interrupted:boolean}{
  const loops=paths(m),seen=new Set<string>();
  let first:Cycle|undefined;
  const n=m.states.length;
  const cap=Math.min(72,Math.floor(1_100_000/(n*2**n*2+5*n**3)));
  let interrupted=false;
  for(const scale of [0,1,.5,2,.25,4,.125,8,16,32,64]){
    for(const loop of loops){
      const schedule=loop.map(mode=>({mode,duration:Math.max(
        m.plan.modes[mode].hold,base*scale)}));
      if(schedule.some(t=>!t.duration||t.duration>1e6))continue;
      const key=JSON.stringify(schedule);
      if(seen.has(key))continue;
      if(seen.size>=cap||m.meter.work>2_600_000)return {checked:seen.size,interrupted:true,first};
      seen.add(key);
      first??=schedule;
      if(firstOnly)return {checked:0,first,interrupted};
      try{
        const p=transition(m,schedule,flights);
        const bound=growth(p,m.meter);
        if(bound)return {checked:seen.size,first,witness:{schedule,p,bound},interrupted};
      }catch(err){
        if(!(err instanceof Error)||!/(working range|fastest rate|work limit)/.test(err.message))throw err;
        interrupted=true;
      }
    }
  }
  return {checked:seen.size,first,interrupted};
}
export type Witness={schedule:Cycle;p:Matrix;bound:NonNullable<ReturnType<typeof growth>>};
