import type {Assembly} from "../assemble";
import {decimal} from "../invariance/fraction";
import {fail,type Switching} from "../format";
import {type Cycle,cycles,Flights,growth,transition,type Witness} from "./cycles";
import {type Energy,type Handoff,identity} from "./energy";
import {build,type Model,type Problem} from "./model";
import {Search} from "./project";

const limits=12;
const interrupted=(e:unknown)=>e instanceof Error&&/(working range|fastest rate|work limit|enclosure)/.test(e.message);
function prove(m:Model,flights:Flights,search:Search,plan:Switching){
  const edges:Handoff[]=m.transitions.map(({i,j})=>({i,j,f:flights.at(i,decimal(plan.modes[i].hold))}));
  return search.solve(m,edges,80,760);
}
function strong(m:Model,loop:Cycle,flights:Flights){
  const p=transition(m,loop,flights);
  const bound=growth(p,m.meter);
  if(bound)return {schedule:loop,p,bound};
}
export function withFloor(plan:Switching,floor:number):Switching{
  return {modes:plan.modes.map(r=>({...r,hold:Math.max(floor,r.hold)}))};
}
export type Floor={
  ticks:number;hold:number;plan:Switching;energy:Energy;
  failed?:{ticks:number;hold:number;witness:Witness};tight:boolean;attempts:number;
};
function propose(m:Model,flights:Flights,search:Search,base:number,dt:number,witness?:Witness):Floor|undefined{
  // A stronger floor removes possible paths. A proof at k covers every
  // larger floor. A witnessed failure at k excludes every smaller floor.
  // A solver miss guarantees neither. Only paired certificates imply a
  // minimum on the declared grid.
  let top:Omit<Floor,"failed"|"tight"|"attempts">|undefined;
  let failed:Floor["failed"];
  let attempts=0;
  const tick=decimal(dt);
  function at(ticks:number){
    if(m.meter.work>3_200_000||search.remaining<1)return;
    const exact=tick.times(decimal(ticks));
    const hold=Number(exact.approx().toPrecision(15));
    if(hold>1e6||hold<1e-6||decimal(hold).cmp(exact)!==0)return;
    attempts++;
    const plan=withFloor(m.plan,hold);
    try{
      if(witness){
        const loop=witness.schedule.map(l=>({...l,duration:Math.max(hold,l.duration)}));
        const attack=strong(m,loop,flights);
        if(attack){
          if(!failed||failed.ticks<ticks)failed={ticks,hold,witness:attack};
          return false;
        }
      }
      const energy=prove(m,flights,search,plan);
      if(!energy)return false;
      top={ticks,hold,plan,energy};
      return true;
    }catch(e){
      if(!interrupted(e))throw e;
      return;
    }
  }
  let low=0,high=Math.max(1,Math.ceil(base/dt),Math.ceil(1e-6/dt));
  for(let i=0;i<limits&&Number.isSafeInteger(high)&&!top;i++){
    const result=at(high);
    if(result===undefined)return;
    if(!result){low=high;high*=2;}
  }
  if(!top)return;
  for(let i=0;i<18&&high-low>1;i++){
    const k=Math.floor((low+high)/2);
    const result=at(k);
    if(result===undefined)break;
    if(result)high=k;else low=k;
  }
  if(!low&&witness)failed={ticks:0,hold:0,witness};
  return {...top,failed,tight:!!failed&&failed.ticks+1===top.ticks,attempts};
}
export type Outcome="common"|"dwell"|"cycle"|"fixed"|"unresolved";
export function assess(a:Assembly,input:Problem={}){
  const m=build(a,input);
  const {plan,scope,unit,states,names,commonOrigin,meter}=m;
  const dt=a.book.time.dt;
  const search=new Search(),flights=new Flights(m);
  const chosen=m.modes.findIndex(r=>r.verdict==="growing");
  const fixed=chosen<0?m.modes.findIndex(r=>r.verdict!=="decaying"):chosen;
  const modes=m.modes.map(({id,name,counts,verdict,matrix,offset,fixed})=>({id,name,counts,verdict,matrix,offset,fixed}));
  let energy:Energy|undefined,witness:Witness|undefined,floor:Floor|undefined;
  let checked=0,limited=false;
  let cycle:Cycle|undefined;
  const positive=plan.modes.map(q=>q.hold).filter(h=>h>0);
  const scale=Math.max(...m.modes.flatMap(t=>t.matrix.map(row=>row.reduce((s,x)=>s+Math.abs(x.approx()),0))));
  const base=positive.length?Math.min(...positive):Math.min(1e6,Math.max(1e-6,scale?2/scale:dt));
  if(fixed<0){
    try{
      energy=identity(m)??search.solve(m,undefined,60,240);
      if(!energy)energy=prove(m,flights,search,plan);
    }catch(e){
      if(!interrupted(e))throw e;
      limited=true;
    }
    const result=cycles(m,flights,base,!!energy);
    if(result.witness&&energy)fail("Inconsistent switching certificates. Recheck the equations.");
    checked=result.checked;limited||=result.interrupted;
    witness=result.witness;
    cycle=witness?.schedule??result.first;
    if(!energy)floor=propose(m,flights,search,base,dt,witness);
  }
  const outcome:Outcome=fixed>=0?"fixed":energy?.kind??(witness?"cycle":"unresolved");
  const defaultCycle:Cycle=cycle??[{mode:Math.max(fixed,0),duration:Math.max(plan.modes[Math.max(fixed,0)].hold,base)}];
  return {plan,scope,unit,dt,states,names,commonOrigin,modes,outcome,fixed,energy,witness,floor,checked,
    edges:m.transitions.length,cycle:defaultCycle,limited:limited||search.remaining<=0,
    iterations:search.iterations,scaleBits:112,work:meter.work};
}
export type Report=ReturnType<typeof assess>;
