import { canonicalJson } from "@/domain/runs/version";
import type { Assembly } from "../assemble";
import { fail, identifier } from "../format";
import { advance, availability, matches, type Network, type Test } from "../protocol";
import { setScenario } from "../scenario";
import { trial, type Study, type Trial } from "../study";
import { compareSteps } from "../pairs";
import { freezeDesign } from "./design";
import { generateSchedules, type Order } from "./family";
import { evaluateOrder, orderResults } from "./run";

export function orderAt(source:Assembly,data:Study,index:number) {
  const s=data.spec.schedules ?? fail("Select a schedule comparison.");
  return generateSchedules(source,s).orders[index]??fail("Choose a schedule index.");
}

/** A promoted order becomes a named scenario on a copy of the original
 * source. It does not carry a policy into the next design or change the
 * training set without a separate, explicit choice. */
export function keepOrder(source:Assembly,data:Study,index:number,id:string) {
  if(!identifier.safeParse(id).success) fail("Use a new lowercase scenario ID.");
  if(source.book.scenarios?.some(s=>s.id===id)) fail("Choose an unused scenario ID.");
  if((source.book.scenarios?.length??0)>=24) fail("Make room for another scenario.");
  const {exercise}=orderAt(source,data,index);
  return setScenario(source,{...exercise,id});
}

const status=(outcome:number)=>outcome===1?"fired":outcome===0?"blocked":"unavailable";
export function steps(order:Order,t:Trial) {
  return (t.events?.steps??[]).map(([command,actual,time],i)=>{
    const {event,expect}=order.exercise.commands[command]??fail("Schedule and trace differ.");
    const miss=expect==="fire"?actual!==1:expect==="block"?actual!==0:false;
    return {i,time,command,event,expect,result:status(actual),miss};
  });
}
export function describeOrder(data:Study,order:Order) {
  const {index,lanes,overlap}=order;
  const designs=data.candidates.map(({id})=>{
    const {ok,unstable,row,fine}=orderResults(data,id,index);
    const t=row??fail("No record for this schedule.");
    const weak=t.complete && fine && !fine.pair?.ok ? fine:t;
    const miss=steps(order,weak).find(s=>s.miss);
    const silent=weak.events?.misses.find(c=>!weak.events?.steps.some(s=>s[0]===c));
    const command=miss?.command??silent;
    const issue=weak.error??(miss ? miss.event+" "+miss.result : command!==undefined ?
      order.exercise.commands[command].event+" never attempted" : weak.events?.violations ? "State rule violated" :
      weak.budgets ? "Over capacity" : weak.missing ? "Undeclared demand" : weak.unsafe ? "Negative stock" :
      weak.breaches.length ? "Measurement failed" : weak.timing?.some(x=>x[0]!=="pass") ? "Timing unresolved" :
      weak.pair?.reasons.join(", ")||undefined);
    return {id,ok,unstable,trial:data.trials.indexOf(t),...(fine?{fine:data.trials.indexOf(fine)}:{}),
      misses:t.events?.misses.length,first:miss?.time,issue,command};
  });
  const change=designs.some(d=>d.unstable)?"uncertain":designs.length===1 || designs[0].ok===designs[1].ok?
    designs[0].ok?"pass":"fail":designs[1].ok?"gain":"regression";
  return {index,lanes,overlap,designs,change} as const;
}

function explain(n:Network,trace:ReturnType<typeof steps>) {
  let state=n.initial;
  const at=(i:number)=>({path:n.regions[i].path||"(root)",value:n.regions[i].states[state[i]].id});
  const test=(t:Test)=>({...at(t.region),target:n.regions[t.region].states[t.state].id,not:t.not});
  for(const step of trace) {
    const action=n.actions.find(a=>a.id===step.event)??fail("Unexpected event.");
    const expected=availability(state,action);
    if(step.result!==(expected==="enabled"?"fired":expected)) fail("The controller no longer matches this trace.");
    if(step.miss) {
      if(expected==="blocked") {
        const clause=action.blocks.find(c=>matches(state,c))!;
        return {step:step.i,reason:"guard",terms:clause.map(test)} as const;
      }
      for(const m of action.moves) {
        const edge=m.edges.get(state[m.region]);
        if(!edge) return {step:step.i,reason:"no_transition",region:at(m.region)} as const;
        if(!matches(state,edge.when))
          return {step:step.i,reason:"condition",terms:edge.when.filter(t=>!matches(state,[t])).map(test)} as const;
      }
      if(!matches(state,action.when))
        return {step:step.i,reason:"condition",terms:action.when.filter(t=>!matches(state,[t])).map(test)} as const;
      return {step:step.i,reason:"enabled",external:action.external} as const;
    }
    if(expected==="enabled") state=advance(state,action);
  }
}

/** Reconstruct one physical trace and the first diverging state decision.
 * A future controller revision cannot silently explain an old receipt. */
export function replayOrder(source:Assembly,data:Study,index:number,candidate:number,finer=false) {
  const order=orderAt(source,data,index);
  const option=data.candidates[candidate]??fail("Choose a tested policy.");
  const {model}=freezeDesign(source,option.schedule);
  const {result,fresh}=reproduce(model,data,order,candidate,finer);
  const trace=steps(order,fresh);
  return {order,result,trace,reason:explain(model.network!,trace)};
}

/** Reuse the frozen design while checking a whole family of records. */
export function reproduce(model:Assembly,data:Study,order:Order,candidate:number,finer:boolean) {
  const {row,fine}=orderResults(data,candidate,order.index);
  const prior=(finer?fine:row)??fail("Choose a recorded clock.");
  const result=evaluateOrder(model,order.exercise,finer);
  const fresh={...trial(result),phase:prior.phase,candidate,scenario:prior.scenario};
  if(finer) fresh.pair=compareSteps(row!,fresh,{...data.spec,exercise:order.exercise.id},data.spec.maxEventShift??model.book.time.dt);
  if(canonicalJson(fresh)!==canonicalJson(prior)) fail("The schedule outcome did not reproduce.");
  return {result,fresh};
}
