import { assemble, type Assembly } from "../assemble";
import { BOUNDS, fail, type Book, type EventCounter } from "../format";
import { memoryPlan } from "../memory-plan";
import type { Preference } from "../progress";
import { progressBounds } from "../progress-review";
import { setScenario } from "../scenario";
import { assess, trackEvent } from "../service-cycle";
import { explore } from "../states";
import type { Study } from "../study";
import { retained } from "./authority";
import { reproduce } from "./case";
import type { Dispatch } from "./dispatch";
import { generateSchedules } from "./family";
import { graphReport, mountPolicy, verifyOrder, type Mounted } from "./rehearse";
import { evaluateOrder } from "./run";
import { turnRequests, type Rehearsal } from "./turn-requests";

type Report=ReturnType<typeof graphReport>;
export type Coordination={
  order:number; orders:number; design:number; preference:Preference; path:string; id:string;
  status:"hold"|"verified"; reason?:string; before:Report; after?:Report;
  minimum?:number; counter?:EventCounter; protected?:number; proof?:ReturnType<typeof progressBounds>;
  replay?:ReturnType<typeof compare>;
};

function compare(m:Mounted,next:Assembly,programs:Rehearsal[],data:Study,design:number) {
  let runs=0,values=0,attempts=0,turns=0,signals=0;
  const scripts=m.plant.book.scenarios??[];
  const required=new Set(data.spec.schedules?.required);
  const named:{id:string;ok:boolean}[]=[];
  function count(row:ReturnType<typeof verifyOrder>) {
    values+=row.samples*row.signals;
    attempts+=row.attempts;
    turns+=row.turns;
    signals=row.signals;
  }
  for(const {exercise,count:added,order} of programs) {
    for(const finer of data.spec.finer?[false,true]:[false]) {
      const {result}=reproduce(m.plant,data,order,design,finer);
      count(verifyOrder(next,result,finer,m.slot,exercise,added));
      runs++;
    }
  }
  // Some examples deliberately include failing scripts. Require the same
  // original signals and attempts even there, and require success for the
  // declared design set. Check named scenarios with no request at all.
  for(const s of scripts) {
    const row=verifyOrder(next,evaluateOrder(m.plant,s),false,m.slot,s,0);
    if(required.has(s.id)&&!row.ok)fail("Unresolved design requirement · "+s.id+".");
    named.push({id:s.id,ok:row.ok});
    count(row);
  }
  return {runs,values,attempts,turns,signals,named,required:required.size};
}

/** One request per draft. Seek a completion bound on all asynchronous
 * event interleavings, including ones never sampled on the study clock.
 * No timer, fairness assumption, choice of future schedule, or managed
 * outside event may supply the proof. Measurements remain finite tests. */
export function coordinatePolicy(source:Assembly,data:Study,d:Dispatch,index:number,preference:Preference="preserve",
  study?:string):{verdict:Coordination;book?:Book} {
  const paths=retained(d.root).sort((a,b)=>a-b);
  if(!paths.includes(index))fail("Choose an order admitted by this policy.");
  const m=mountPolicy(source,data,d,study);
  const {orders}=generateSchedules(source,data.spec.schedules!);
  const programs=paths.map(i=>({order:orders[i],...m.program(orders[i])}));
  const selected=programs.find(p=>p.order.index===index)!.exercise;
  const design=d.ids[0];
  let model=m.model,g=explore(model);
  const verdict:Coordination={order:index,orders:paths.length,design,preference,path:m.slot,id:selected.id,
    status:"hold",before:graphReport(g)};
  function hold(reason:string) {return {verdict:{...verdict,reason}};}
  try {
    const scripts=m.plant.book.scenarios??[];
    if(scripts.length>=24)return hold("Make room for one rehearsal scenario.");
    const work=(m.plant.work+model.work)*(programs.length*(d.paired?3:1)+scripts.length);
    const {start,stop,dt}=model.book.time;
    const inspection=(s:typeof selected,fine=false)=>(s.commands.length+s.couplings.length+1)*
      (1+Math.round((stop-start)/(s.period??(fine?dt/2:dt))));
    const checks=programs.reduce((n,p)=>n+inspection(p.exercise)+(d.paired?inspection(p.exercise,true):0),0)+
      scripts.reduce((n,s)=>n+inspection(s),0);
    if(work>BOUNDS.studyWork || 2*checks>BOUNDS.studyWork || (d.paired && model.work*2>BOUNDS.samples))
      return hold("Fix more turns or shorten the simulation before replaying every retained order.");
    if(!g.complete)return hold("The nested search stopped at "+g.limit+". Reduce the product.");
    let requests=turnRequests(g,m,data,design,programs);
    const memory=memoryPlan(g,m.checkpoint,requests);
    if(memory) {
      verdict.minimum=memory.minimum;
      // Try a smallest proposed register, preferring a root event on
      // ties. Failure does not exclude other register designs.
      const counter=memory.proposals.sort((x,y)=>x.values-y.values ||
        x.event.split(".").length-y.event.split(".").length)[0];
      if(!counter)return hold("Repeated positions need separate memory. No counter was found for all walks.");
      if(model.root.definition.protocol?.counter)return hold("Additional memory required. The root already has a counter.");
      verdict.counter=counter;
      model=trackEvent(model,counter);
      g=explore(model);
      if(!g.complete)return hold("The counter search stopped at "+g.limit+". Reduce the product.");
      requests=turnRequests(g,m,data,design,programs);
    }
    verdict.protected=requests.terms.keep.size;
    const review=assess(model,g,m.checkpoint,preference,memory?m.model:undefined,requests.terms);
    if("next" in review)verdict.after=graphReport(review.next);
    if(review.status!=="ready" && review.status!=="satisfied")return hold(review.reason??"Unresolved progress check.");
    verdict.proof=progressBounds(review);
    if(!review.next.ok || !review.next.complete || !verdict.proof?.returnWithin)
      return hold("Missing completion bound or incomplete recheck.");
    const approved=review.book?assemble(review.book):model;
    const next=assemble(setScenario(approved,selected));
    verdict.replay=compare(m,next,programs,data,design);
    verdict.status="verified";
    return {verdict,book:next.book};
  } catch(err) {
    return hold(err instanceof Error?err.message:"Could not confirm the nested policy.");
  }
}
