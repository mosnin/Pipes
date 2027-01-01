import { z } from "zod";
import { fail } from "../format";
import { bits, includes } from "./policy";
import type { Analysis } from "./simulate";

export const readings=z.array(z.tuple([z.number().int().min(0).max(11),z.number()])).max(12);
export type History=z.output<typeof readings>;
export type Position=ReturnType<typeof position>;

/** Never accept a client-provided mask, total, recommendation or outcome.
 * A reading outside the model set is a hold, not a nearest-neighbor choice. */
export function position({policy,spec}:Analysis,history:History=[]) {
  const entries=readings.parse(history);
  let mask=policy.initial,spent=0;
  const seen=new Set<number>();
  const steps=entries.map(([test,value])=>{
    if(!mask)fail("No model explains the preceding observations.");
    const channel=spec.tests[test]??fail("Unknown test.");
    if(seen.has(test))fail("Each test may appear only once in an observation history.");
    const before=mask;
    seen.add(test);spent+=channel.cost;
    if(spent>spec.budget)fail("Measurement budget exceeded.");
    mask=policy.observe(mask,test,value);
    return {test,value,before,mask,spent};
  });
  const left=spec.budget-spent;
  const node=mask?policy.solve(mask):undefined;
  const status:"outside"|"common"|"unresolved"|"budget"|"test"=!node?"outside":node.actions?"common":node.cost===undefined?"unresolved":left<node.cost?"budget":"test";
  const alternatives=node && !node.actions?policy.costs(mask).filter(x=>!seen.has(x.probe)):[];
  return {mask,spent,left,node,steps,status,alternatives,
    fixed:mask?policy.fixed(mask):undefined,conflict:mask?policy.conflict(mask):undefined};
}

export function options(a:Analysis,state:number,test:number) {
  if(!a.matrix.probes[test] || a.matrix.probes[test].bands.some((b,i)=>includes(state,i)&&!b))
    fail("Choose an available test.");
  return a.policy.split(state,test).map(cell=>({...cell,next:a.policy.solve(cell.remaining)}));
}

// One observation group containing all surviving models. Information Pro
// independently checks the intersection of admissible choices. No raw
// system names, measurements, settings or identifiers leave the editor.
export function commonAction(a:Analysis,mask:number) {
  if(!mask)fail("No models remain.");
  const action=(i:number)=>"action_"+(i+1);
  return {schema:"information.decision.v1",case:"fabric1",revision:1,commit:0,
    actions:a.spec.actions.map((_,i)=>action(i)),
    histories:Object.fromEntries(bits(mask).map(i=>["model_"+(i+1),{
      signals:{},valid:bits(a.matrix.actions[i]).map(action)
    }]))};
}

export const planViews=["next","branches","table","conflict","information"] as const;
export function planSummary(a:Analysis,state:Position,view:typeof planViews[number],index?:number) {
  const {node,status,mask,spent,left,fixed,conflict}=state;
  const summary={status,runs:a.runs,spent,left,models:bits(mask),actions:bits(node?.actions??0),
    worstCost:node?.cost??null,worstSteps:node?.steps??null,fixedCost:fixed?.cost??null};
  if(view==="information")return commonAction(a,mask);
  if(view==="table")return {...summary,fixed,actions:a.matrix.actions.map(bits),
    tests:a.matrix.probes.map(({bands,cost},test)=>({test,cost,bands:bands.map(b=>b?[b.low,b.high]:null)}))};
  if(view==="conflict")return {...summary,...(conflict?{obstruction:{
    models:bits(conflict.states),actions:conflict.actions.map(bits),
    reasons:conflict.reasons.map(r=>"blocked" in r?{probe:r.probe,blocked:bits(r.blocked)}:r)
  }}:{})};
  if(view==="branches") {
    const test=index??node?.probe;
    if(!mask || test===undefined)fail("Choose an available test and a nonempty model set.");
    return {...summary,test,branches:options(a,mask,test).map(c=>({
      low:c.low,high:c.high,closedLow:c.closedLow,closedHigh:c.closedHigh,
      models:bits(c.remaining),actions:bits(c.next.actions),next:c.next.probe,worstCost:c.next.cost??null
    }))};
  }
  if(status==="test" && node?.probe!==undefined)
    return {...summary,next:{test:node.probe,...a.spec.tests[node.probe],timeUnit:a.spec.timeUnit}};
  if(status==="common")return {...summary,settings:bits(node!.actions).map(i=>a.spec.actions[i])};
  return summary;
}
