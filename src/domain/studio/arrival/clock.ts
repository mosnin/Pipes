import { z } from "zod";
import type { Assembly } from "../assemble";
import type { Arrival } from "../arrivals";
import { BOUNDS, address, fail } from "../format";
import { scenario } from "../scenario";
import type { Result } from "../transitions/run";
import { digits, maximum, size, type Shape } from "./game";

const tick=z.number().int().min(0).max(1_500_000);
const endpoint=z.strictObject({
  target:address,min:z.number().finite().optional(),max:z.number().finite().optional()
}).refine(v=>(v.min!==undefined||v.max!==undefined)&&(v.min??-Infinity)<=(v.max??Infinity));
const range=z.tuple([tick,tick]).refine(([a,b])=>a<=b);
export const clock=z.strictObject({
  dispatch:z.array(range).min(1).max(64),
  duration:z.record(address,range).default({}),
  review:tick.default(0),deadline:tick.min(1),handoff:endpoint.optional()
});
export type Input=z.input<typeof clock>;
export type Clock=z.output<typeof clock>;
export type Span=Clock["dispatch"][number];
export type Study=ReturnType<typeof prepareClock>;

export function ticks(a:Assembly){
  const {start,stop,dt}=a.book.time;
  return Math.round((stop-start)/dt);
}

export function quick(a:Assembly,r:Result):Clock{
  const last=ticks(a);
  return {dispatch:r.schedule.steps.map((_,i)=>[Math.min(i,last-1),Math.min(i,last-1)]),
    duration:{},review:0,deadline:last};
}
const width=([a,b]:Span)=>b-a+1;
export function prepareClock(a:Assembly,r:Result,value:unknown){
  const {quote,schedule:{steps}}=r;
  if(!steps.length)fail("First choose rounds that pass the configuration checks.");
  const parsed=clock.safeParse(value);
  if(!parsed.success)fail("Use whole tick ranges in increasing order, a positive deadline and finite handoff limits.");
  const c=parsed.data;
  const {dispatch,duration,deadline,handoff}=c;
  const n=ticks(a);
  if(dispatch.length!==steps.length)fail("Set one dispatch window per planned round.");
  if(dispatch.some(([,b])=>b>=n)||deadline>n||c.review>n)fail("Keep dispatch inside the clock and the deadline no later than the last tick.");
  const {changes,spec}=quote;
  const paths=new Set(changes.map(t=>t.path));
  if(Object.keys(duration).some(p=>!paths.has(p)))fail("Use only changed paths as duration keys.");
  if(Object.values(duration).some(([a,b])=>!a||b>n))fail("Set positive durations no longer than the clock.");
  if(handoff){
    const variable=a.variables.get(handoff.target);
    if(!variable||variable.part.kind==="cloud")fail("Choose an installed measurement for the final handoff.");
  }
  const sc=spec.exercise?scenario(a,spec.exercise):undefined;
  if(sc?.couplings.some(t=>paths.has(t.parameter)))fail("Do not schedule a parameter that also belongs to a scenario controller.");
  const spans:Span[]=changes.map(x=>duration[x.path]??[1,1]);
  const dimensions=steps.map(s=>s.jobs.map(i=>width(spans[i])));
  const shape:Shape={starts:dispatch.map(width),times:dimensions.map(size)};
  const plans=size(shape.starts),worlds=size(shape.times),cells=plans*worlds;
  if(!Number.isSafeInteger(cells)||cells>maximum)
    fail("Narrow the windows to at most "+maximum.toLocaleString("en-US")+" calendar and duration combinations.");
  // Bound a full cross product even if many calendars turn out too early.
  // Charge the snapshot prerequisite and both clock resolutions.
  const perRun=Math.max(256,a.work+(n+1)*(changes.length+(sc?.commands.length??0)+1)+
    a.controls.size+(a.book.pools?.length??0)*a.scopes.size*changes.length);
  const work=quote.work+3*cells*perRun;
  const budget={plans,worlds,cells,work,limit:BOUNDS.studyWork,calls:2*cells,setup:quote.calls,
    runnable:work<=BOUNDS.studyWork&&a.work*2<=BOUNDS.samples};
  return {clock:c,lastTick:n,shape,budget,spans,dimensions,steps,changes,spec,rule:r.rule,unit:r.unit};
}

export function calendar(study:Study,id:number){
  return digits(id,study.shape.starts).map((t,k)=>t+study.clock.dispatch[k][0]);
}
export function lengths(study:Study,id:number){
  const times=digits(id,study.shape.times),delays=Array<number>(study.changes.length);
  study.steps.forEach((step,k)=>{
    const axis=digits(times[k],study.dimensions[k]);
    step.jobs.forEach((j,i)=>{delays[j]=study.spans[j][0]+axis[i];});
  });
  return delays;
}

export function history(study:Study,plan:number,world:number){
  const start=calendar(study,plan),delay=lengths(study,world),arrive=Array<number>(delay.length);
  const ends=study.steps.map((step,r)=>{
    for(const j of step.jobs)arrive[j]=start[r]+delay[j];
    return Math.max(...step.jobs.map(j=>arrive[j]));
  });
  const premature=start.findIndex((x,i)=>i>0&&x<ends[i-1]+study.clock.review);
  const finish=Math.max(...ends);
  return {plan,world,start,delay,arrive,ends,finish,...(premature>=0?{premature:premature+1}:{})};
}

export type Timeline=ReturnType<typeof history>;
export function program(study:Study,t:Timeline):Arrival[]{
  if(t.premature||t.finish>study.clock.deadline)fail("This calendar misses the handoff or an earlier review.");
  const batches=new Map<number,Arrival>();
  for(const [j,tick] of t.arrive.entries()){
    const v=study.changes[j],entry:Arrival=batches.get(tick)??{tick,values:{}};
    entry.values[v.path]=v.to;
    batches.set(tick,entry);
  }
  return [...batches.values()].sort((a,b)=>a.tick-b.tick);
}
