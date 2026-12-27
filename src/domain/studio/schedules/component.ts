import { assemble } from "@/domain/studio/assemble";
import { evaluate } from "@/domain/studio/evaluate";
import { book, component, constant, measure, output } from "@/domain/studio/examples/helpers";
import { fail, protocolSchema, scenarioSchema, type Book } from "@/domain/studio/format";
import { explore } from "@/domain/studio/states";
import { retained } from "./authority";
import type { Dispatch } from "./dispatch";
import { walk } from "./strategy";

const symbol=(i:number)=>String.fromCharCode(65+i);
const state=(i:number)=>"q"+i;
export const turnEvent=(turn:number,i:number)=>"turn_"+turn+"_"+symbol(i).toLowerCase();

/** Produce a separate, finite state machine for the remaining choices.
 * It has no connection to a device, live worker or original plant. Pass
 * the active state through the host's scenario bindings to expose counts. */
export function dispatchBook(d:Dispatch,clock:Book["time"],study?:string):Book {
  const m=d.machine??fail("No policy covers these outside choices.");
  const {game:g,control}=d;
  if(g.fixed.length===g.slots)fail("At least one turn must remain.");
  const first=m.states[0],end=m.states.find(s=>s.owner==="done")!;
  const label=d.ids.length===2?"both designs":"design "+d.ids[0];
  const pre=g.fixed.length?" after "+g.fixed.map(symbol).join(""):" from the start";
  const note="Finite schedule policy for "+label+pre+". Controls turns "+(control.join(", ")||"none")+
    ". Holds "+d.root.kept+" of "+g.outcomes.length+" orders. "+
    d.streams.map((s,k)=>symbol(k)+" = "+s).join(". ")+". "+
    (d.paired?"Two simulation steps. ":"One simulation step. ")+(d.verified?"":"Source state checks incomplete or failed. ")+
    (study?"Study "+study+". ":"")+"Standalone draft. Recheck in the receiving system. It sends no commands to the plant.";
  const def=component("dispatch","Turn policy",note,
    [constant("remaining","Viable continuations",first.kept),constant("finished","Sequence complete",0)],
    [],[output("remaining","Viable continuations"),output("finished","Sequence complete")],
    [measure("Remaining choices","remaining"),measure("Sequence complete","finished")]);
  def.protocol=protocolSchema.parse({
    initial:state(0),
    states:m.states.map(s=>({id:state(s.id),terminal:s.owner==="done",
      name:s.owner==="done"?"Done":"Turn "+s.turn+" · "+s.owner+" · Q"+s.id})),
    transitions:m.states.flatMap(s=>s.next.flatMap((k,i)=>k===null?[]:[{
      from:state(s.id),to:state(k),on:turnEvent(s.turn,i),name:"Turn "+s.turn+" · "+symbol(i)+" · "+d.streams[i],
      external:s.owner==="outside"
    }])),
    rules:[{id:"complete",name:"Every response ends",kind:"eventually",when:[{state:state(end.id)}]}]
  });
  const length=g.slots-g.fixed.length;
  const model=book(clock.stop,clock.dt,clock.unit,def);
  model.time={...clock};
  const couplings=[...m.states.map(t=>({machine:"",state:state(t.id),parameter:"remaining",value:t.kept})),
    {machine:"",state:state(end.id),parameter:"finished",value:1}];
  const paths=retained(d.root).sort((a,b)=>a-b);
  const ids=[...new Set([paths[0],paths.at(-1)!])];
  model.scenarios=ids.map(index=>{
    const suffix=Array.from({length},(_,j)=>Math.floor(index/g.width**j)%g.width);
    return scenarioSchema.parse({
      id:"order_"+index,name:"Order "+index+" · "+suffix.map(symbol).join(""),couplings,
      commands:suffix.map((k,j)=>({at:clock.start+(first.turn-1+j)*d.cadence,event:turnEvent(first.turn+j,k)}))
    });
  });

  // Recompile and check the emitted transition system, including external
  // ownership. Follow every tested word even when only two sample scenarios
  // are attached. This tests the component, not the original measurements.
  const a=assemble(model),graph=explore(a);
  if(!graph.ok || !graph.complete || graph.nodes.length!==m.states.length || graph.edges.length!==m.choices)
    fail("The exported policy did not reproduce its state counts.");
  const n=graph.network;
  for(let i=0;i<g.outcomes.length;i++){
    let cursor=0;
    const suffix:number[]=[];
    for(let j=0;j<length;j++) {
      const k=Math.floor(i/g.width**j)%g.width;
      suffix.push(k);
      const step=graph.nodes[cursor].out.find(e=>n.actions[e.action].id===turnEvent(first.turn+j,k));
      const target=walk(m,suffix);
      if(!step) {
        if(target)fail("The exported policy lost a response.");
        break;
      }
      const dest=n.regions[0].states[graph.nodes[step.to].state[0]].id;
      if(!target || dest!==state(target.id) || n.actions[step.action].external===control.includes(first.turn+j))
        fail("The exported policy changed control of a turn.");
      cursor=step.to;
    }
    if(graph.nodes[cursor].terminal!==paths.includes(i))fail("The exported policy changed its admitted schedules.");
  }
  for(const t of model.scenarios) {
    const run=evaluate(a,{},false,false,t.id);
    if(!run.events?.ok || run.readings[1].value!==1)fail("The example did not reach the last turn.");
  }
  return a.book;
}
