import {z} from "zod";
import {address,identifier,fail} from "../format";
import type {Assembly} from "../assemble";
import {decimal} from "../invariance/fraction";
import {compileResponse,type Model} from "../equivalence/model";
import {enclose,flow,plus,mul,mid,nil,unit,rational,Meter,type Box,type Matrix} from "../switching/interval";
import {bit,optimize,type Pair} from "./choose";

const credit=z.number().int().min(0).max(1_000_000);
const duration=z.number().min(1e-8).max(1e6);
const setting=z.record(address,z.number());
const option=z.strictObject({
  id:identifier, group:identifier.optional(),settings:setting.default({}),
  install:z.record(address,identifier).default({}),
  addresses:z.record(address,address).default({})
});
const test=z.strictObject({
  id:identifier,station:identifier.optional(),cost:credit,
  input:address,pulse:z.number().min(-1e6).max(1e6).refine(n=>Math.abs(n)>=1e-8).default(1),
  reading:address,tolerance:z.number().min(0).max(1e8),
  visits:z.array(z.strictObject({mode:identifier,duration})).min(1).max(12)
});
export const parameters=z.strictObject({
  designs:z.array(option).min(2).max(8),tests:z.array(test).min(1).max(16),
  fees:z.record(identifier,credit).default({}),
  missing:z.number().int().min(0).max(15).default(0),
  faulty:z.number().int().min(0).max(7).default(0),
  budget:z.number().int().min(0).max(32_000_000).default(32_000_000),
  switching:z.boolean().optional()
});
export type Request=z.input<typeof parameters>;
export type Plan=ReturnType<typeof prepare>;
export type Experiment=Plan["tests"][number];
export type Design=Plan["designs"][number];

export function prepare(a:Assembly,raw:unknown){
  const parsed=parameters.safeParse(raw);
  if(!parsed.success)fail("Check the designs and tests. "+parsed.error.issues[0].message);
  const p=parsed.data;
  if(JSON.stringify(p).length>65536)fail("Use a smaller experiment request.");
  const designs=p.designs.map(d=>({...d,group:d.group??d.id}));
  const tests=p.tests.map(t=>({...t,station:t.station??t.id}));
  if(new Set(designs.map(d=>d.id)).size!==designs.length)fail("Give every design a distinct ID.");
  if(new Set(tests.map(t=>t.id)).size!==tests.length)fail("Give every test a distinct ID.");
  if(new Set(designs.map(d=>d.group)).size<2)fail("Choose at least two decision groups.");
  if(Object.keys(p.fees).some(k=>!tests.some(t=>t.station===k)))fail("Set fees only for stations used by a test.");
  const channels=new Set(tests.flatMap(t=>[t.input,t.reading]));
  for(const d of designs)
    if(Object.keys(d.addresses).some(k=>!channels.has(k)))fail("Map only inputs and readings used by a test.");
  return {...p,designs,tests,switching:p.switching??!!a.book.switching};
}

const prediction=(v:Box)=>({lo:String(v.lo),hi:String(v.hi),estimate:mid(v)});
export type Bound=ReturnType<typeof prediction>;

// A lower bound on the distance between two exact values and an upper
// bound on that distance. Equality at 2 * tolerance is ambiguous.
export function distance(left:Bound,right:Bound,tolerance:number){
  const u=BigInt(left.lo)-BigInt(right.hi),v=BigInt(right.lo)-BigInt(left.hi);
  const e=decimal(tolerance);
  const twice=e.n*2n*unit;
  const near=u>v?u:v;
  const far=-u>-v?-u:-v;
  return near*e.d>twice?"separate":far*e.d<=twice?"overlap":"precision";
}
export type Distance=ReturnType<typeof distance>;
const step=(a:Matrix,x:Box[])=>a.map(row=>row.reduce((sum,b,j)=>plus(sum,mul(b,x[j])),nil));

function evaluate(m:Model,p:Plan,source:string[],readings:string[],meter:Meter) {
  const cache=new Map<string,Matrix>();
  return p.tests.map(t=>{
    const i=m.problem.sources[source.indexOf(t.input)].right;
    const j=m.problem.readings[readings.indexOf(t.reading)].right;
    let v=m.right.map((_,k)=>k===i?rational(decimal(t.pulse)):nil);
    let prev:number|undefined;
    for(const visit of t.visits){
      const index=m.modes.findIndex(q=>q.id===visit.mode);
      const mode=m.modes[index];
      if(!mode)fail("Unknown regime in "+t.id+". Use fixed when switching is off.");
      if(prev!==undefined&&!m.modes[prev].next.includes(index))
        fail("Use an allowed handoff in "+t.id+".");
      const hold=decimal(visit.duration);
      if(hold.cmp(mode.minimum)<0)fail("Use the minimum hold or longer in "+t.id+".");
      const key=index+"|"+hold;
      let matrix=cache.get(key);
      if(!matrix){
        matrix=flow(enclose(mode.right),hold,meter);
        cache.set(key,matrix);
      }
      meter.add(v.length**2);
      v=step(matrix,v);
      prev=index;
    }
    return prediction(v[j]);
  });
}

export function analyze(a:Assembly,raw:unknown){
  const plan=prepare(a,raw);
  const {designs,tests}=plan;
  const inputs=[...new Set(tests.map(t=>t.input))];
  const readings=[...new Set(tests.map(t=>t.reading))];
  if(inputs.length>8)fail("Choose up to eight different inputs.");
  const meter=new Meter();
  const units:Record<string,string>={};
  const predictions=designs.map(d=>{
    const pair=(path:string):[string,string]=>[path,d.addresses[path]??path];
    const m=compileResponse(a,{
      sources:inputs.map(pair),readings:readings.map(pair),
      settings:d.settings,install:d.install,switching:plan.switching
    });
    for(const x of m.problem.sources.concat(m.problem.readings))units[m.left[x.left].path]=m.left[x.left].unit!;
    return evaluate(m,plan,inputs,readings,meter);
  });
  const pairs:Pair[]=[];
  for(let i=0;i<designs.length;i++)for(let j=i+1;j<designs.length;j++){
    if(designs[i].group===designs[j].group)continue;
    let separate=0,maybe=0;
    tests.forEach((t,k)=>{
      const result=distance(predictions[i][k],predictions[j][k],t.tolerance);
      if(result==="separate")separate|=bit(k);
      if(result!=="overlap")maybe|=bit(k);
    });
    pairs.push({a:i,b:j,separate,maybe});
  }
  const study=optimize(tests,plan.fees,pairs,1+2*plan.faulty+plan.missing,plan.budget);
  return {plan,predictions,units,study,time:a.book.time.unit,work:meter.work};
}
export type Study=ReturnType<typeof analyze>;
