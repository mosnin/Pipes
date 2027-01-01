import { fail } from "../format";
import { availability, matches } from "../protocol";
import type { RequestChoice, Requests } from "../requirements";
import type { Exploration, Step } from "../states";
import type { Study } from "../study";
import type { Order } from "./family";
import type { Mounted } from "./rehearse";
import { orderResults } from "./run";

export type Rehearsal=ReturnType<Mounted["program"]> & {order:Order};

/** The product adds scheduled commands in front of existing ones. Rebuild
 * that exact walk against the unguarded product. Each retained walk must
 * still be possible, even when the same decision serves other schedules.
 * Only a full replay with ordinary guards can validate sensor triggers. */
export function turnRequests(g:Exploration,m:Mounted,data:Study,candidate:number,programs:Rehearsal[]):Requests {
  const {network:n,nodes}=g;
  const target=n.rules.find(t=>t.id===m.checkpoint)??fail("Missing completion rule.");
  if(!g.complete)fail("Complete the product search before protecting its requests.");
  const rows:RequestChoice[]=[],ids:string[]=[];
  const keep=new Set<Step>();
  const actions=new Map(n.actions.map((a,i)=>[a.id,i]));
  // Keep every policy move and all plant moves before admission or after
  // the response. Interlocks can only postpone local plant events during
  // a request. Never reduce the admitted language to obtain a bound.
  for(const node of nodes) {
    const idle=matches(node.state,target.when);
    for(const e of node.out) {
      const a=n.actions[e.action];
      if(!a.external && (idle || a.id.startsWith(m.slot+"."))) keep.add(e);
    }
  }
  const {start,dt}=m.model.book.time;
  for(const {exercise,order,count} of programs) {
    const {row,fine}=orderResults(data,candidate,order.index);
    for(const finer of data.spec.finer?[false,true]:[false]) {
      const t=(finer?fine:row)?.events??fail("Missing command observations.");
      const scenario=exercise.id+(finer?"_fine":"");
      const step=finer?dt/2:dt;
      const tick=(v:number)=>Math.round((v-start)/step);
      const events=t.steps.map(([k,result,time])=>({command:k+count,result,time}));
      for(let command=0;command<count;command++) {
        const c=exercise.commands[command];
        if(!("at" in c))fail("Expected a scheduled turn.");
        events.push({command,result:1,time:c.at});
      }
      events.sort((a,b)=>tick(a.time)-tick(b.time)||a.command-b.command);
      let state=0;
      ids.push(scenario);
      for(const {command,result,time} of events) {
        const {event,expect}=exercise.commands[command]??fail("Missing command.");
        const action=actions.get(event)??fail("The nested event is missing.");
        const a=n.actions[action],node=nodes[state];
        const outcome=availability(node.state,a);
        const e=node.out.find(e=>e.action===action);
        if((outcome==="enabled")!==!!e || (outcome==="enabled"?1:outcome==="blocked"?0:-1)!==result)
          fail(scenario+" · "+event+" diverged before coordination at S"+state+".");
        const decision=e ? a.external?"external":"keep" : outcome==="blocked"?"existing":"unavailable";
        if(e && !a.external)keep.add(e);
        rows.push({scenario,state,time,command,event,expect,decision,to:e?.to??state});
        state=e?.to??state;
      }
      if(!matches(nodes[state].state,target.when)) fail("Incomplete response in "+scenario+".");
    }
  }
  return {ids,rows,terms:{keep,cut:new Set<Step>()}};
}
