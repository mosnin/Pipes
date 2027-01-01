import {z} from "zod";
import {compile} from "@/domain/dynamics/compile";
import {control,type Assembly} from "../assemble";
import {unitOf} from "../evaluate";
import {address,fail,identifier,intervalSchema} from "../format";
import {decimal,one,zero,type Q} from "../invariance/fraction";
import {constant,expression,sum,variable,Work,type Poly} from "../invariance/polynomial";
import {band} from "./algebra";

export const budget=14_000_000;
export const target=z.strictObject({path:address,lo:z.number().optional(),hi:z.number().optional()})
  .refine(x=>x.lo===undefined?x.hi!==undefined:x.hi===undefined||x.lo<x.hi,"Supply at least one bound and order both bounds.");
export const specification=z.strictObject({
  duration:z.number().positive().max(1e6),
  intervals:z.number().int().min(4).max(4096).refine(n=>(n&(n-1))===0,"Use a power of two.").default(256),
  settings:z.record(address,z.number()).default({}),
  inputs:z.array(intervalSchema).max(16).default([]),
  starts:z.array(intervalSchema).max(16).default([]),
  rates:z.array(z.strictObject({state:address,rate:z.number().refine(v=>v!==0,"Use a nonzero rate."),channel:identifier.optional()})).max(32).default([]),
  targets:z.array(target).min(1).max(8)
});
export type Request=z.input<typeof specification>;
export type Plan=z.output<typeof specification>;
export type Target=z.infer<typeof target>;
export type Model=ReturnType<typeof project>;

function unique(seen:Set<string>,key:string){
  if(seen.has(key))fail("Duplicate choice at "+key+".");
  seen.add(key);
}

export function read(input:unknown){
  const result=specification.safeParse(input);
  if(!result.success)return fail("Check the reachability plan. "+result.error.issues.slice(0,3).map(e=>e.path.join(".")+" "+e.message).join(" / "));
  return result.data;
}

export function complexity(states:number,targets:number,generators:number,channels:number,intervals:number){
  const n=states;
  // Reserve for two exponentials, the powers, the direct propagation of
  // each direction and each uncertainty projection. Never trim a range.
  const matrix=88*n*n*n;
  const sweep=targets*intervals*(7*n*n+n*(2*generators+5*channels+14));
  const cost=targets*intervals*(n*n+n*(generators+2*channels+2));
  const depth=Math.max(0,Math.min(6,Math.floor((budget-sweep-matrix)/cost)));
  return {matrix,sweep,depth,total:matrix+sweep+depth*cost,budget};
}

function checkAffine(p:Poly,where:string){
  for(const term of p.keys())if(term.includes("*"))
    fail("A varying coefficient or nonlinear interaction remains at "+where+" ("+term+"). Fix it or use a scenario study.");
}

export function project(a:Assembly,input:unknown){
  const plan=read(input);
  control(a,plan.settings);
  if(Object.keys(plan.settings).length>128)fail("Use at most 128 fixed overrides.");
  const {compiled:c,problems,blackBoxes}=compile(a.root.graph);
  if(!c)fail(problems.find(p=>p.severity==="error")?.message??"Resolve the system equations.");
  if(blackBoxes.length||c.delays.length||c.tables.size)
    fail("Expose each time lag as explicit stocks and use continuous equations without tables or hidden components.");
  const states=c.stocks.slice(),n=states.length;
  if(n<1||n>40)fail("Select an installation with 1–40 explicit stocks.");
  const fixed=new Set(Object.keys(plan.settings));
  const variables=new Set<string>();
  for(const {path} of plan.inputs){
    if(!a.controls.has(path)||!c.constants.has(path)||fixed.has(path))
      fail("Choose an independent constant without a fixed override at "+path+".");
    unique(variables,path);
  }
  const offsets=new Set<string>();
  for(const {path} of plan.starts){
    if(!states.includes(path))fail("Choose a stock for the initial error at "+path+".");
    unique(offsets,path);
  }
  const rates=new Map<string,Map<string,Q>>();
  for(const {state,rate,channel} of plan.rates){
    if(!states.includes(state))fail("Apply a rate disturbance directly to a stock at "+state+".");
    const key=channel??"/"+state;
    const row=rates.get(key)??new Map<string,Q>();
    if(row.has(state))fail("Combine repeated rates in the same disturbance channel.");
    row.set(state,decimal(rate));rates.set(key,row);
  }
  if(rates.size>16)fail("Use up to 16 independent rate channels.");
  const channelIds=[...rates.keys()];
  const columns=[...plan.inputs.map(x=>({...x,kind:"constant" as const})),
    ...plan.starts.map(x=>({...x,kind:"initial" as const}))];
  const work=complexity(n,plan.targets.length,columns.length,channelIds.length,plan.intervals);
  if(work.total>budget)fail("This study needs "+work.total+" work units. Reduce intervals or targets to fit "+budget+".");
  const w=new Work(),env=new Map<string,Poly>();
  for(const [key,v] of c.constants)
    env.set(key,variables.has(key)?variable(key):constant(decimal(plan.settings[key]??v)));
  const initial=new Map(env);
  for(const path of c.initialOrder)
    initial.set(path,expression(c.initials.get(path)!,initial,w,path+" initial value"));
  for(const path of states)env.set(path,variable(path));
  for(const path of c.order){
    let p=expression(c.equations.get(path)!,env,w,path);
    if(c.uniflows.has(path)){
      if([...p.keys()].some(Boolean))fail("The flow clamp at "+path+" may change branch. Use a signed affine rate.");
      if((p.get("")??zero).n<0n)p=constant(zero);
    }
    env.set(path,p);
  }
  const derivatives=states.map(path=>{
    let p=constant(zero);
    for(const {flow} of c.inflows.get(path)??[])p=sum(p,env.get(flow)!,w);
    for(const flow of c.outflows.get(path)??[])p=sum(p,env.get(flow)!,w,true);
    checkAffine(p,path+" rate");
    return p;
  });
  const targets=new Set<string>();
  const directions=plan.targets.map(t=>{
    const p=env.get(t.path);
    if(!p) return fail("Choose a resolved output at "+t.path+".");
    unique(targets,t.path);
    checkAffine(p,t.path);
    const coefficients=states.map(path=>p.get(path)??zero);
    return {target:t,p,unit:unitOf(a,t.path),row:coefficients.map(band),coefficients};
  });
  const two=decimal(2);
  const center=columns.map(x=>decimal(x.lo).plus(decimal(x.hi)).over(two));
  const radius=columns.map(x=>decimal(x.hi).minus(decimal(x.lo)).over(two));
  // Columns include one center followed by generators in [-1,1]. One
  // installed constant drives the same symbol at every dependent port.
  // Stock offsets are additive errors after evaluating ALL initial values.
  function weights(p:Poly,path?:string):Q[]{
    const coeff=columns.map(x=>x.kind==="constant"?(p.get(x.path)??zero):path===x.path?one:zero);
    const base=coeff.reduce((s,q,i)=>s.plus(q.times(center[i])),p.get("")??zero);
    return [base,...coeff.map((q,i)=>q.times(radius[i]))];
  }
  const rawStarts=states.map(path=>{
    const p=initial.get(path)!;
    checkAffine(p,path+" initial value");
    return weights(p,path);
  });
  const raw={starts:rawStarts,held:derivatives.map(p=>weights(p)),
    a:derivatives.map(p=>states.map(s=>p.get(s)??zero)),
    disturbance:channelIds.map(key=>states.map(path=>rates.get(key)!.get(path)??zero))};
  const probes=directions.map(({p,...info})=>{
    const intercept=weights(p);
    return {...info,local:intercept.map(band),intercept};
  });
  const wrap=(matrix:Q[][])=>matrix.map(row=>row.map(band));
  return {plan,work,states,probes,columns,channelIds,raw,starts:wrap(raw.starts),held:wrap(raw.held),
    a:wrap(raw.a),disturbance:wrap(raw.disturbance),
    clock:a.book.time.unit,dt:decimal(plan.duration).over(decimal(plan.intervals))};
}
