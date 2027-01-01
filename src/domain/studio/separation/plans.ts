import {z} from "zod";
import {BOUNDS, address, fail} from "../format";
import {endpoints} from "./study";
import type {CauseStudy} from "./causes";
import {maxControls,maxDuties,planProtection,type Control,type Problem} from "./protect";

const tolerance=z.number().int().min(0).max(1000000000);
const id=z.number().int().min(0).max(BOUNDS.links-1);
const control=z.strictObject({
  name:z.string().trim().min(1).max(96).regex(/^[^\p{C}]+$/u),
  cost:z.number().int().min(1).max(1000000),
  state:z.enum(["available","required","excluded"]).default("available"),
  events:z.array(id).max(BOUNDS.links).default([]),wires:z.array(id).max(BOUNDS.links).default([])
});
export const planSettings=z.strictObject({
  tolerance,
  also:z.array(z.strictObject({focus:address,to:address,tolerance})).max(maxDuties-1).default([]),
  controls:z.array(control).max(maxControls).optional(),
  probes:z.number().int().min(2).max(8192).default(8192),
  branches:z.number().int().min(0).max(4096).default(4096)
});
export type PlanInput=z.input<typeof planSettings>;

export function prepareProtection(c:CauseStudy,input:PlanInput){
  const parsed=planSettings.safeParse(input);
  if(!parsed.success)fail("Check the tolerances, change names, whole costs, assignments and search limits.");
  const options=parsed.data;
  const {r,events}=c;
  const pairs=[{focus:r.from.path,to:r.to.path,tolerance:options.tolerance},...options.also];
  if(new Set(pairs.map(p=>p.focus+"→"+p.to)).size!==pairs.length)fail("Give each directed route one tolerance.");
  const duties=pairs.map(p=>{
    const {starts,ends}=endpoints(r.index,r.view.root.path,p.focus,p.to);
    return {starts,ends,tolerance:p.tolerance};
  });
  const controls:Control[]=options.controls??events.flatMap((e,i)=>e.wires.length?[{
    name:e.name.length<=96?e.name:"Event "+i,events:[i],cost:1,state:"available" as const,wires:[]
  }]:[]);
  if(controls.length>maxControls)fail("More than 96 events are active. Supply an explicit list of at most 96 changes.");
  if(new Set(controls.map(x=>x.name)).size!==controls.length)fail("Give each change a distinct name.");
  const problem:Problem={size:r.index.items.length,edges:r.edges,events,duties,controls};
  const plan=planProtection(problem,options);
  const used=controls.map(()=>0);
  plan.obstacles.forEach((o,i)=>{for(const id of o.options)used[id]+=plan.charges[i];});
  const selected=new Set(plan.selected);
  const prevented=new Set(plan.selected.flatMap(id=>controls[id].events));
  const shielded=new Set(plan.selected.flatMap(id=>controls[id].wires));
  const summary={
    mode:c.summary.mode,status:plan.status,proof:plan.proof,lower:plan.lower,upper:plan.upper,
    model:options.controls===undefined?"unit per active event":"custom",tolerance:options.tolerance,
    controls:controls.length,chosen:selected.size,duties:pairs.length,protected:plan.after.filter(a=>a.verdict==="pass").length,
    prevented:prevented.size,shielded:shielded.size,
    required:controls.filter(o=>o.state==="required").length,excluded:controls.filter(o=>o.state==="excluded").length,
    obstacles:plan.obstacles.length,packed:plan.packed,probes:plan.probes,budget:plan.budget,
    branches:plan.branches,surveys:plan.surveys,limit:plan.limit
  };
  return {c,options,pairs,problem,plan,used,selected,prevented,shielded,summary};
}
export type ProtectionStudy=ReturnType<typeof prepareProtection>;
