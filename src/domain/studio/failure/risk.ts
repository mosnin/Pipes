import { z } from "zod";
import type { Assembly } from "../assemble";
import { fail } from "../format";
import { Decisions, MinimalSets } from "./decisions";
import { faultBounds, sliceNetwork, type Source } from "./network";

const keys=z.array(z.string().min(1).max(2200)).max(faultBounds.causes);
export const riskSchema=z.strictObject({
  failed:keys.optional(), working:keys.optional(), mitigated:keys.optional(),
  budget:z.number().int().min(0).max(1_000_000_000).optional(),
  offset:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-64).optional(),
  limit:z.number().int().min(1).max(64).optional()
});
export type RiskOptions=z.infer<typeof riskSchema>;
export type Outcome={id:string; name:string; scope:string; kind:"gate"|"event"; p:number; threshold?:number; inputs?:string[]; key?:string};
export type Portfolio={cost:number; risk:number; keys:string[]};

/** Re-evaluate joint changes on the diagram. Marginal benefits generally
 * cannot be added. A truncated search can suggest a design but cannot
 * establish an optimum, or that no feasible solution exists. */
function optimize(evaluate:ReturnType<Decisions["evaluator"]>,sources:Source[],current:number[],
    fixed:Map<number,boolean>,mitigated:Set<string>,budget:number) {
  const p=[...current];
  const options=sources.flatMap(({key,event},i)=>{
    const m=event.mitigation;
    return !fixed.has(i) && !mitigated.has(key) && m && m.cost<=budget ?
      [{i,key,cost:m.cost,p:m.probability,benefit:p[i]-m.probability}] : [];
  }).sort((a,b)=>a.cost-b.cost || b.benefit-a.benefit || a.i-b.i);
  const byCost=new Map<number,Portfolio>();
  let tested=0,complete=true;
  const max=Math.min(faultBounds.portfolios,Math.floor(faultBounds.portfolioVisits/(1+evaluate.size)));
  const chosen:string[]=[];
  function search(from:number,cost:number) {
    if(tested>=max) {complete=false;return;}
    tested++;
    const next=evaluate.value(p);
    const best=byCost.get(cost);
    if(!best || next<best.risk || next===best.risk && chosen.length<best.keys.length)
      byCost.set(cost,{cost,risk:next,keys:[...chosen]});
    for(let j=from;j<options.length && complete;j++) {
      const option=options[j],amount=cost+option.cost;
      if(amount>budget) break;
      chosen.push(option.key);
      p[option.i]=option.p;
      search(j+1,amount);
      chosen.pop();
      p[option.i]=current[option.i];
    }
  }
  search(0,0);
  const frontier:Portfolio[]=[];
  for(const plan of [...byCost.values()].sort((a,b)=>a.cost-b.cost)) {
    const prev=frontier.at(-1);
    if(!prev || prev.risk>plan.risk) frontier.push(plan);
  }
  return {budget,tested,complete,frontier,best:frontier.at(-1)!};
}

export function analyzeFailure(a:Assembly,path="",inputs:RiskOptions={}) {
  const parsed=riskSchema.safeParse(inputs);
  if(!parsed.success) fail("Check the failure observations, budget and page size.");
  const options=parsed.data;
  const {nodes,sources,included,root,basis,limit,omitted,dormant}=sliceNetwork(a,path);
  const ids=new Map(sources.map((s,i)=>[s.key,i]));
  const diagram=new Decisions(), table=new Map<string,number>();
  const value=(key:string)=>table.get(key)!;
  const get=(key:string)=>ids.get(key) ?? fail("Cause "+key+" is outside this failure boundary.");
  const initial=sources.map(s=>s.event.probability);
  const current=[...initial], fixed=new Map<number,boolean>();
  for(const state of [false,true]) for(const key of (state?options.failed:options.working)??[]) {
    const index=get(key);
    if(fixed.has(index)) fail("Choose only one observed state for "+key+".");
    fixed.set(index,state);
    current[index]=Number(state);
  }
  let spent=0;
  const mitigated=new Set<string>();
  for(const key of options.mitigated??[]) {
    const i=get(key);
    if(fixed.has(i) || mitigated.has(key)) fail("Choose each mitigation once and leave that cause unobserved.");
    const m=sources[i].event.mitigation ?? fail("No mitigation is defined for "+key+".");
    current[i]=m.probability;
    spent+=m.cost;
    mitigated.add(key);
  }
  // Postorder compilation. A gate may have many parents.
  for(const [id,node] of nodes) table.set(id,node.kind==="event" ?
      diagram.event(get(node.key)) : diagram.threshold(node.inputs.map(value),node.threshold));
  const output=value(root), reduced=diagram.restrict(output,fixed);
  const original=diagram.evaluator(output);
  const baseline=original.value(initial);
  const summary=diagram.evaluate(reduced,current),risk=summary.risk[reduced];
  const residual=diagram.evaluator(reduced);
  const family=new MinimalSets(diagram).page(reduced,options.offset,options.limit);
  const facts={
    vertices:original.size, remaining:residual.size, setNodes:family.nodes, included, omitted, dormant
  };
  const causes=sources.map((s,i)=>{
    const sensitivity=summary.sensitivity[i];
    const uses=s.locations.filter(key=>nodes.has(key));
    const action=s.event.mitigation;
    return {key:s.key,name:s.event.name,probability:s.event.probability,current:current[i],shared:s.event.shared,
      uses, locations:s.locations.length, fixed:fixed.get(i), applied:mitigated.has(s.key),action,
      importance:sensitivity, removable:sensitivity*current[i],
      ...(action && !fixed.has(i) ? {benefit:(current[i]-action.probability)*sensitivity} : {})};
  });
  const cuts={...family,rows:family.rows.map(indices=>({
    keys:indices.map(i=>sources[i].key),
    joint:indices.reduce((w,i)=>w*current[i],1)
  }))};
  const tree:Outcome[]=[...nodes].map(([id,n])=>({
    id,name:n.name,scope:n.scope,kind:n.kind,p:summary.risk[value(id)],
    ...(n.kind==="gate" ? {threshold:n.threshold,inputs:n.inputs} : {key:n.key})
  }));
  return {
    path,root,basis,baseline,risk,success:summary.success,limit,spent,
    meets:limit===undefined ? undefined : risk<=limit,
    facts,causes,cuts,tree,
    plan:options.budget===undefined ? undefined : optimize(residual,sources,current,fixed,mitigated,options.budget)
  };
}
export type FailureAnalysis=ReturnType<typeof analyzeFailure>;
