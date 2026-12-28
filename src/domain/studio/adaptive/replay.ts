import {z} from "zod";
import {createStepper} from "@/domain/dynamics/simulate";
import type {Assembly} from "../assemble";
import {address,fail} from "../format";
import {decimal,type Q} from "../invariance/fraction";
import type {Study} from "./partition";
import {follow} from "./observe";
import type {Policy} from "./search";

export const replayInput=z.strictObject({
  input:z.enum(["threshold","low","high"]).default("threshold"),
  start:z.enum(["upper","initial","lower"]).default("upper"),
  path:address.optional()
});
export type ReplayInput=z.infer<typeof replayInput>;

// Pick a representable reading that stays inside the given error budget.
// Where a decimal cannot be recovered exactly, fall back to a noiseless
// reading. The trace is a stress test, not a proof of invariance.
function reading(q:Q,x:Q,error:Q){
  for(const v of [q.approx(),Number(q.approx().toPrecision(14)),x.approx()]){
    if(!Number.isFinite(v))continue;
    const d=decimal(v).minus(x);
    if(d.cmp(error.neg())>=0&&d.cmp(error)<=0)return v;
  }
  fail("Rescale this sensor for numerical replay.");
}

export function challenge(a:Assembly,study:Study,p:Policy,opts:ReplayInput){
  if(!p.nodes.length)fail("Find a covering policy before comparing traces.");
  const n=8;
  const {spec,timeUnit,axes}=study.model;
  const knobs=p.setting.path;
  const target=opts.path??spec.stocks[0].path;
  const quantity=spec.stocks.find(s=>s.path===target)??fail("Choose a declared stock for replay.");
  const regular=Math.min(a.book.time.dt*10,(a.book.time.stop-a.book.time.start)/n);
  const period=Math.min(p.depth?p.design.horizon:Infinity,regular);
  const paths=spec.stocks.map(s=>s.path);
  if(!(period>0&&Number.isFinite(period)&&period/16>0))fail("Give the policy a positive refresh interval for numerical replay.");
  const truth=new Map<string,Q>();
  for(const s of p.sensors)truth.set(s.path,opts.input==="threshold"?s.cuts[0]:opts.input==="low"?s.lo:s.hi);
  const base={...spec.settings};
  for(const {path,hi} of spec.inputs)base[path]=truth.get(path)?.approx()??hi;
  const phases=Array.from({length:n},(_,i)=>{
    // Reflect a Gray code so successive observations straddle the cut.
    const code=i^(i>>1);
    const samples=p.sensors.map((s,k)=>{
      const actual=truth.get(s.path)!;
      const noisy=(code>>(k%3))&1?actual.plus(s.error):actual.minus(s.error);
      return {path:s.path,value:reading(noisy,actual,s.error)};
    });
    const d=follow(p,samples,period);
    if(d.status!=="modeled")fail("A generated observation could not be used for this comparison.");
    const offset=i%2?p.tolerance.neg():p.tolerance;
    const applied=d.command.plus(offset);
    return {time:i*period,id:d.visited.at(-1)!,cost:d.cost,command:d.command,applied,samples};
  });
  const limits=[...spec.stocks,...spec.outputs];
  const run=(adapt:boolean,steps:number)=>{
    const dt=period/steps;
    const values:number[]=[];
    let first:{path:string;time:number;value:number}|undefined;
    const command=(i:number)=>adapt?phases[i].applied.approx():p.setting.value!.approx();
    const {stepper:s}=createStepper(a.root.graph,{dt,method:"rk4",overrides:{...base,[knobs]:command(0)}});
    if(!s)fail("Review the numerical settings for this system.");
    let state=s.initial;
    if(opts.start!=="initial"){
      const stocks=s.stocks.map(path=>{
        const axis=axes.get(path)!;
        return (opts.start==="upper"?axis.hi:axis.lo).approx();
      });
      state={...state,stocks};
    }
    for(let i=0;i<n;i++){
      const inputs={values:{[knobs]:command(i)}};
      for(let j=0;j<=steps;j++){
        // Check both sides of every switch, including instantaneous outputs.
        const current=s.observe(state,inputs,dt).values;
        for(const {path,lo,hi} of limits){
          const v=current[path];
          if(!Number.isFinite(v))fail("A replay diverged. Reduce the system step or horizon.");
          const fuzz=1e-9*Math.max(1,Math.abs(lo),Math.abs(hi));
          if(!first&&(v<lo-fuzz||v>hi+fuzz))first={path,time:(i*steps+j)*dt,value:v};
        }
        if(i===0||j>0)values.push(current[target]);
        if(j<steps)state=s.step(state,inputs,dt).next;
      }
    }
    return {values,first};
  };
  const trace=(adapt:boolean)=>{
    const coarse=run(adapt,8),fine=run(adapt,16);
    const drift=Math.max(...coarse.values.map((v,i)=>Math.abs(v-fine.values[2*i])));
    if(!Number.isFinite(drift))fail("The integration error exceeded the numerical range.");
    return {...fine,drift};
  };
  const adaptive=trace(true),original=trace(false);
  return {kind:"rk4" as const,period,quantity,paths,timeUnit,unit:axes.get(target)!.unit,base,phases,original,adaptive,
    times:adaptive.values.map((_,i)=>i*period/16),external_action_authorized:false as const};
}
export type Trace=ReturnType<typeof challenge>;
