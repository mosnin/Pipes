import type {Assembly} from "../assemble";
import {fail} from "../format";
import {decimal} from "../invariance/fraction";
import {add,apply,band,dot,ladder,neg,one,plus,transpose,zero,type Band,type Vec} from "./algebra";
import {project,type Model} from "./model";
import {conflicts,display,exact,finite,limits} from "./output";
import type {Check,Review} from "./solver";
import {z} from "zod";

export const actions=["first","peak","trough","threshold"] as const;
export const selection=z.strictObject({
  target:z.number().int().min(0).max(7).default(0),
  driver:z.enum(actions).default("first"),
  scale:z.number().nonnegative().max(1e9).default(1),
  detail:z.boolean().default(false)
});
export type Choice=z.input<typeof selection>;
export type Driver=Check["peak"]|NonNullable<NonNullable<Check["reserve"]>["driver"]>;
export function select(c:Check,driver:z.output<typeof selection>["driver"]):Driver {
  if(driver==="first")return c.firstViolation??fail("No crossing input was found. Choose the peak or trough.");
  if(driver==="threshold")return c.reserve?.driver??fail("There is no finite disturbance threshold witness.");
  return c[driver];
}

function controls(m:Model,d:Driver){
  const x=m.columns.map(({path,kind,lo,hi},i)=>{
    const item=d.set[i];
    if(item.path!==path||item.kind!==kind)fail("Driver installation changed.");
    if(item.value===String(lo))return neg(one);
    if(item.value===String(hi))return one;
    if(item.value===finite(decimal(lo).plus(decimal(hi)).over(decimal(2))))return zero;
    return fail("Expected an installed endpoint or midpoint.");
  });
  return [one,...x];
}

// Propagate in *time order* as a check on the backward support sweep.
// Cache the additive effect of each complete dyadic block. Each output
// depends on at most log2(count) interval products, including a rotation.
function forward(m:Model,d:Driver,scale:number){
  const peak=d.i;
  const x=controls(m,d);
  const start=apply(m.starts,x),fixed=apply(m.held,x);
  if(!peak)return {trace:[start],x};
  const powers=ladder(m.a,band(m.dt),m.plan.intervals).map(t=>({e:transpose(t.e),f:transpose(t.f)}));
  const pulses:Vec[]=[];
  const intervals=m.channelIds.length?d.schedule:[{from:0,until:peak,levels:[]}];
  for(const {from,until,levels} of intervals){
    if(from!==pulses.length||until>peak||until<=from||levels.length!==m.channelIds.length)
      fail("The input schedule does not cover its declared window.");
    const load=levels.map(v=>band(decimal(v).times(decimal(scale))));
    const flow=load.length?add(fixed,apply(transpose(m.disturbance),load)):fixed;
    const force=apply(powers[0].f,flow);
    for(let i=from;i<until;i++)pulses.push(force);
  }
  if(pulses.length!==peak)fail("The input schedule ends early.");
  const effects=[pulses];
  for(let i=0;effects[i].length>=2;i++){
    const prev=effects[i],next:Vec[]=[];
    for(let j=0;j+1<prev.length;j+=2)
      next.push(add(apply(powers[i].e,prev[j]),prev[j+1]));
    effects.push(next);
  }
  const trace=[start];
  for(let to=1;to<=peak;to++){
    // The lowest set bit is the largest aligned block ending at 'to'.
    const block=to & -to,index=Math.log2(block);
    trace.push(add(apply(powers[index].e,trace[to-block]),effects[index][to/block-1]));
  }
  return {trace,x};
}

export function play(a:Assembly,r:Review,input:Choice){
  const opt=selection.safeParse(input);
  if(!opt.success)fail("Choose a recorded input and a rate multiplier from 0 to one billion.");
  const choice=opt.data,c=r.checks[choice.target];
  if(!c)fail("Select a target within the current review.");
  const plan=project(a,r.plan),driver=select(c,choice.driver);
  // A short input can span just one coarse cell. Reintegrate with a
  // finer clock for display, preserving the exact physical turn times.
  let factor=1;
  if(choice.detail&&driver.i>0){
    while(driver.i*factor<64&&2*factor*plan.plan.intervals<=4096&&
      band(plan.dt.over(decimal(2*factor)))[0]>0n)factor*=2;
  }
  const count=driver.i*factor,step=plan.dt.over(decimal(factor));
  const samples={...plan,plan:{...plan.plan,intervals:factor*plan.plan.intervals},dt:step};
  const pulse={...driver,i:count,schedule:driver.schedule.map(s=>({...s,from:s.from*factor,until:s.until*factor}))};
  const {trace,x}=forward(samples,pulse,choice.scale);
  // Project every observation on the *same* trajectory. Distinct peaks
  // in the envelope need not be jointly attainable.
  const readings=plan.probes.map(({target,row,local,unit})=>{
    const bounds=limits(target),held=dot(local,x);
    const sample=(z:Vec):Band=>plus(held,dot(row,z));
    const series=trace.map((z,i)=>{
      const range=sample(z);
      return {i,...display(range),outside:conflicts(bounds,range[1],range[0])};
    });
    const end=sample(trace[trace.length-1]);
    return {path:target.path,unit,low:exact(end[0]),high:exact(end[1]),series,
      first:series.find(s=>s.outside.length)?.i??null};
  });
  return {choice,side:driver.side,i:count,gridIndex:driver.i,step:finite(step),time:driver.time,readings,
    states:trace[trace.length-1].map(([lo,hi],j)=>({path:plan.states[j],low:exact(lo),high:exact(hi)}))};
}
export type Playback=ReturnType<typeof play>;
