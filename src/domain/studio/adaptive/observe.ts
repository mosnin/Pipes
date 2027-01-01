import {z} from "zod";
import {address,fail} from "../format";
import {decimal} from "../invariance/fraction";
import type {Policy} from "./search";

export const readings=z.array(z.strictObject({
  path:address,value:z.number(),age:z.number().nonnegative().default(0)
})).max(8);
export type Observation=z.input<typeof readings>;

export function follow(p:Policy,input:unknown=[],hold=0){
  const result=readings.safeParse(input);
  if(!result.success||!Number.isFinite(hold)||hold<0)fail("Use finite measurements, nonnegative ages and a nonnegative duration.");
  const samples=new Map<string,z.infer<typeof readings>[number]>();
  const visited:string[]=[];
  const stop=(reason:"no-policy"|"out-of-range"|"expired"|"insufficient-time",path?:string)=>
    ({status:"hold" as const,visited,reason,path,external_action_authorized:false as const});
  if(!p.nodes.length)return stop("no-policy");
  for(const sample of result.data){
    if(samples.has(sample.path))fail("Use one cached measurement per sensor.");
    if(!p.sensors.some(s=>s.path===sample.path))fail("Unknown sensor "+sample.path+".");
    samples.set(sample.path,sample);
  }
  if(p.depth&&decimal(hold).cmp(p.horizon)>0)return stop("insufficient-time");
  let id="r";
  let remaining=p.horizon;
  while(visited.length<p.nodes.length){
    const node=p.nodes.find(n=>n.id===id)??fail("Incomplete policy.");
    visited.push(id);
    const {cost,cell,test}=node;
    if(!test){
      if(!cell.possible||!cell.command)fail("This terminal decision is not supported by the model.");
      return {status:"modeled" as const,visited,cost,command:cell.command,
        ...(visited.length>1?{remaining}:{}),min:cell.min,max:cell.max,external_action_authorized:false as const};
    }
    const s=p.sensors[test.i],sample=samples.get(s.path);
    if(!sample)return {status:"read" as const,visited,path:s.path,cost,nextCost:test.cost,
      external_action_authorized:false as const};
    const x=decimal(sample.value),age=decimal(sample.age);
    // Validate the reading at its measurement time. Future drift does not
    // enlarge the admissible set of sensor readings at that instant.
    if(x.cmp(s.lo.minus(s.error))<0||x.cmp(s.hi.plus(s.error))>0)return stop("out-of-range",s.path);
    const left=p.horizon.minus(age);
    if(left.n<0n)return stop("expired",s.path);
    if(left.cmp(decimal(hold))<0)return stop("insufficient-time",s.path);
    if(remaining.cmp(left)>0)remaining=left;
    id+=x.cmp(s.cuts[test.k])<=0?"0":"1";
  }
  return fail("Incomplete policy.");
}
