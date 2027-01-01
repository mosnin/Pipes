import { z } from "zod";
import { address, fail } from "../format";
import { specification } from "../continuous/model";

const label=z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/).refine(s=>!Object.hasOwn(Object.prototype,s),"Use a distinct label.");
const value=z.number().int().min(-1e9).max(1e9);
const amount=value.nonnegative();
const levels=z.array(label).min(2).max(8);
const axis=z.strictObject({name:label,levels,observable:z.boolean()});
const base={id:label,unit:label,regret:amount};
const reading=z.strictObject({cost:amount,delay:amount});
const probes=z.record(label,reading);
const sample=z.strictObject({at:z.array(z.number().int().min(0).max(7)).min(1).max(8),
  values:z.record(label,z.array(value.nullable()).min(1).max(13))});
const grid=z.strictObject({...base,axes:z.array(axis).min(1).max(8),alternatives:z.array(label).min(2).max(24),
  limits:z.array(label).max(12),rows:z.array(sample).min(1).max(4096)});
const common={probes,max_wait:amount};
const matrix=z.strictObject({kind:z.literal("grid"),problem:grid,...common});
const model=z.strictObject({kind:z.literal("system"),...base,...common,
  trial:specification,
  horizon:z.enum(["through","forever"]).default("through"),
  axes:z.array(axis.extend({path:address,settings:z.array(z.number()).min(2).max(8)})).min(1).max(6),
  alternatives:z.array(z.strictObject({name:label,cost:value,settings:z.record(address,z.number())})).min(2).max(12)});
export const schema=z.discriminatedUnion("kind",[matrix,model]);
export type Problem=z.infer<typeof grid>;
export type Input=z.input<typeof schema>;
export type Plan=z.output<typeof schema>;
export type Model=z.output<typeof model>;
export type Rule=z.output<typeof reading>;
export type Prices=Pick<Plan,"probes"|"max_wait">;
export type Axis=Problem["axes"][number];
export type Cell=Problem["rows"][number];
export const bytes=1_048_576;
export const limits={worlds:4096,evaluations:128,states:40_000,operations:16_000_000,solve:28_000_000};

export function count(axes:Axis[]){
  return axes.reduce((n,a)=>n*a.levels.length,1);
}
export function coords(axes:Axis[],index:number){
  const at=Array<number>(axes.length);
  for(let i=axes.length-1;i>=0;i--){
    const size=axes[i].levels.length;
    at[i]=index%size;index=Math.floor(index/size);
  }
  return at;
}
function distinct(values:string[],label:string){
  if(new Set(values).size!==values.length)fail("Use distinct "+label+".");
}
function validAxes(axes:Axis[],costs:Prices["probes"]){
  distinct(axes.map(a=>a.name),"condition names");
  if(count(axes)>limits.worlds)fail("Use at most 4,096 conditions in the full grid.");
  for(const a of axes)distinct(a.levels,"levels in "+a.name);
  const allowed=axes.filter(a=>a.observable).map(a=>a.name);
  if(Object.keys(costs).some(k=>!allowed.includes(k)))fail("Only observable conditions may have a reading price.");
}
export function order(p:Problem){
  distinct(p.limits,"limit names");
  distinct(p.alternatives,"option names");
  const rows=new Map<number,Cell>();
  if(count(p.axes)!==p.rows.length)fail("Supply exactly one matched row for each condition.");
  for(const row of p.rows){
    if(row.at.length!==p.axes.length||row.at.some((x,i)=>x>=p.axes[i].levels.length))
      fail("A condition uses an invalid coordinate.");
    const index=row.at.reduce((x,v,i)=>x*p.axes[i].levels.length+v,0);
    if(rows.has(index))fail("Duplicate condition at "+row.at.join(", ")+".");
    if(Object.keys(row.values).length!==p.alternatives.length)fail("Pair all options at each condition.");
    for(const a of p.alternatives){
      const entry=row.values[a];
      if(!entry||entry.length!==p.limits.length+1||entry[0]===null)
        fail("Supply a cost followed by each limit for "+a+".");
    }
    rows.set(index,row);
  }
  return {...p,rows:Array.from({length:rows.size},(_,i)=>rows.get(i)!)};
}
export function read(input:unknown):Plan{
  const json=JSON.stringify(input);
  if(!json||json.length>bytes||new TextEncoder().encode(json).length>bytes)fail("Use a policy up to 1 MiB.");
  const result=schema.safeParse(input);
  if(!result.success)return fail("Check the policy. "+result.error.issues.slice(0,2)
    .map(e=>[e.path.join("."),e.message].join(" ")).join(" / "));
  const plan=result.data;
  if(plan.kind==="grid"){
    validAxes(plan.problem.axes,plan.probes);
    return {...plan,problem:order(plan.problem)};
  }
  validAxes(plan.axes,plan.probes);
  distinct(plan.alternatives.map(a=>a.name),"option names");
  distinct(plan.axes.map(a=>a.path),"setting paths");
  const fixed=new Set([...Object.keys(plan.trial.settings),...plan.trial.inputs.map(x=>x.path)]);
  const mapped=new Set(plan.axes.map(a=>a.path));
  for(const axis of plan.axes){
    if(axis.levels.length!==axis.settings.length)fail("Give a setting for each level of "+axis.name+".");
    if(fixed.has(axis.path))fail("Choose one source for "+axis.path+".");
    distinct(axis.settings.map(String),"settings for "+axis.name);
  }
  for(const a of plan.alternatives)for(const path of Object.keys(a.settings))
    if(mapped.has(path)||fixed.has(path))fail("Choose one source for "+path+".");
  if(count(plan.axes)*plan.alternatives.length>limits.evaluations)
    fail("Use up to "+limits.evaluations+" continuous checks across the choices.");
  return plan;
}

export type Status="clear"|"excluded"|"open";
export function classify(readings:(number|null)[]):Status{
  if(readings.slice(1).some(x=>x!==null&&x>0))return "excluded";
  return readings.includes(null)?"open":"clear";
}
export function signal(p:Problem,world:number,axis:number){
  return p.axes[axis].levels[p.rows[world].at[axis]];
}
