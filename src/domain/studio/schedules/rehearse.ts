import { assemble, type Assembly } from "../assemble";
import { freeName, nest } from "../composition";
import { BOUNDS, fail, join, protocolSchema, scenarioSchema, type Scenario } from "../format";
import { setScenario } from "../scenario";
import { explore, type Exploration } from "../states";
import { materialize, type Study } from "../study";
import { retained } from "./authority";
import { replayOrder } from "./case";
import { dispatchBook, turnEvent } from "./component";
import type { Dispatch } from "./dispatch";
import type { Order } from "./family";
import { evaluateOrder } from "./run";

/** A dispatcher in a parent must not be assumed to start on its own.
 * The parent may continue before an explicit outside request. The policy
 * has a single activation and cannot return to its waiting state. */
export function mountPolicy(source:Assembly,data:Study,d:Dispatch,study?:string) {
  if(d.ids.length!==1)fail("Choose one design for a nested rehearsal.");
  const book=dispatchBook(d,source.book.time,study);
  const child=book.definitions[0],protocol=child.protocol!;
  const working=protocol.states.filter(t=>!t.terminal);
  child.protocol=protocolSchema.parse({...protocol,initial:"waiting",
    states:[...protocol.states,{id:"waiting",name:"Waiting for a request"}],
    transitions:[...protocol.transitions,{from:"waiting",to:protocol.initial,on:"begin",name:"Accept a request",external:true}],
    rules:[{id:"complete",name:"Every accepted request finishes",kind:"recur",
      when:working.map(s=>({state:s.id,not:true}))}]
  });
  const plant=assemble(materialize(source,data.candidates[d.ids[0]]));
  // The logical observer adds no resources to the simulated plant.
  if(plant.book.pools?.length) {
    book.pools=structuredClone(plant.book.pools);
    child.reservations=book.pools.map(p=>({pool:p.id,own:0,mode:"concurrent"}));
  }
  const slot=freeName("turn_policy",plant.root.definition.parts.map(p=>p.id));
  const model=assemble(nest(plant,"",book,slot).book);
  const t0=d.game.fixed.length+1;
  const couplings=book.scenarios![0].couplings.map(c=>({...c,machine:slot,parameter:join(slot,c.parameter)}));
  function program(order:Order) {
    const suffix=order.lanes.slice(t0-1);
    const at=(i:number)=>source.book.time.start+(t0-1+i)*d.cadence;
    const commands=[{at:at(0),event:join(slot,"begin")},...suffix.map((k,j)=>({at:at(j),event:join(slot,turnEvent(t0+j,k))}))];
    const count=commands.length;
    const id=freeName("dispatch_"+order.index,model.book.scenarios?.map(t=>t.id)??[]);
    const exercise=scenarioSchema.parse({...order.exercise,id,name:"Rehearse order "+order.index,
      note:"The nested turn policy observes this order. Its events do not enforce the inputs to the original design.",
      commands:[...commands,...order.exercise.commands],couplings:[...order.exercise.couplings,...couplings]});
    return {count,exercise};
  }
  return {plant,model,slot,program,checkpoint:join(slot,"complete")};
}
export type Mounted=ReturnType<typeof mountPolicy>;

export function verifyOrder(model:Assembly,prior:ReturnType<typeof evaluateOrder>,fine:boolean,slot:string,
  exercise:Scenario,count:number) {
  const row=evaluateOrder(model,exercise,fine);
  const actual=row.events??fail("Missing event trace.");
  const original=prior.events??fail("Missing original event trace.");
  const steps=actual.attempts.filter(t=>t.command>=count);
  const matched=steps.length===original.attempts.length&&steps.every((s,k)=>{
    const t=original.attempts[k];
    return s.command-count===t.command&&s.event===t.event&&s.result===t.result&&s.time===t.time&&
      s.observation===t.observation&&s.threshold===t.threshold;
  });
  const values=Object.entries(prior.run.series);
  const same=values.every(([key,series])=>series.length===row.run.series[key]?.length &&
    series.every((v,k)=>v===row.run.series[key][k]));
  const done=row.run.series[join(slot,"finished")].at(-1);
  const ok=actual.ok&&row.tested===row.passed&&!row.negatives.length&&
    row.demands.every(t=>t.fits&&t.declared===t.shares.length);
  if(!matched||!same|| (count ? !ok||done!==1 : done!==0||actual.ok!==original.ok))
    fail(exercise.id+" changed a signal, missed a command or did not meet its replay conditions.");
  return {finer:fine,samples:row.run.times.length,signals:values.length,attempts:steps.length,turns:Math.max(0,count-1),ok};
}

export function graphReport(graph:Exploration) {
  const findings=graph.findings.filter(t=>t.verdict!=="pass");
  return {states:graph.nodes.length,complete:graph.complete,
    verified:graph.ok,deadlocks:graph.deadlocks.length,limit:graph.limit,rules:graph.findings.length,
    unresolved:findings.length,issues:findings.slice(0,6).map(t=>({rule:t.rule.id,status:t.verdict,witness:t.witness,reason:t.reason}))};
}

export function rehearsePolicy(source:Assembly,data:Study,d:Dispatch,index:number,study?:string) {
  if(!d.root.kept || !retained(d.root).includes(index))fail("Rehearse a retained order.");
  const {plant,model,slot,program}=mountPolicy(source,data,d,study);
  if((model.book.scenarios?.length??0)>=24)fail("Make room for one rehearsal scenario.");
  if((model.work+plant.work)*(d.paired?3:1)>BOUNDS.studyWork)fail("Shorten the simulation for a nested replay.");
  const witnesses=[];
  const first=replayOrder(source,data,index,d.ids[0]);
  const {count,exercise}=program(first.order);
  const draft=assemble(setScenario(model,exercise));
  for(const fine of d.paired?[false,true]:[false]){
    const prior=fine?replayOrder(source,data,index,d.ids[0],true):first;
    witnesses.push(verifyOrder(draft,prior.result,fine,slot,exercise,count));
  }
  const verdict={order:index,id:exercise.id,path:slot,witnesses,...graphReport(explore(draft))};
  return {book:draft.book,verdict};
}
