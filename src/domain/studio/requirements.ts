import { z } from "zod";
import type { Assembly } from "./assemble";
import { BOUNDS, fail, identifier, ModelError } from "./format";
import type { Obligations } from "./progress";
import { requestedTrace, scenario, type Attempt } from "./scenario";
import type { Exploration, Step } from "./states";

export const requiredScenarios=z.array(identifier).min(1).max(8)
  .refine(xs=>new Set(xs).size===xs.length,"Choose distinct scenarios.");
export type RequestSite={ scenario:string; command:number; event:string; state:number; time:number };
export type RequestChoice=RequestSite & {
  decision:"keep"|"cut"|"external"|"existing"|"unavailable";
  expect:"fire"|"block"|"observe";
  to:number;
};
export type Requests={
  ids:string[]; terms:Obligations; rows:RequestChoice[];
};
const origin=(r:RequestSite)=>r.scenario+" #"+(r.command+1);

export class ScheduleConflict extends ModelError {
  constructor(reason:string,readonly current:RequestSite,readonly prior?:RequestChoice) {
    super(origin(current)+" · "+current.event+" at S"+current.state+". "+reason);
  }
}

/** Read the intended walk on the *original* explicit graph (including a
 * proposed service register, if present). A command requires the same
 * decision whenever its exact state recurs. Timing and sensor readings
 * determine attempts in the walk, never extra information for the guard.
 * A missing edge cannot be added by a supervisor. Preserve observed fires
 * too, since later commands can depend on them. */
export function collectRequests(a:Assembly,g:Exploration,input:string[]):Requests {
  if(a.network!==g.network || !g.complete) fail("Complete the state search before requiring scenarios.");
  const ids=requiredScenarios.parse(input);
  // Account for requested walk, actual candidate and comparison replay.
  if(ids.length*a.work*3>BOUNDS.studyWork) fail("Choose fewer required scenarios or shorten the simulation.");
  const keep=new Set<Step>(), cut=new Set<Step>();
  const rows:RequestChoice[]=[];
  const first=new Map<Step,RequestChoice>();
  const outgoing=new Map<number,Map<string,Step>>();
  function find(index:number,event:string) {
    let row=outgoing.get(index);
    if(!row) {
      row=new Map(g.nodes[index].out.map(e=>[g.network.actions[e.action].id,e]));
      outgoing.set(index,row);
    }
    return row.get(event);
  }
  for(const id of ids) {
    const spec=scenario(a,id);
    const trace=requestedTrace(a,spec);
    if(!trace.attempts.length && !trace.active) fail(id+" has no event attempts. Choose a scenario with commands.");
    let state=0;
    function requireAttempt({event,time,command,result}:Attempt) {
      const {expect}=spec.commands[command];
      const site={scenario:id,event,time,command,state};
      if((expect==="fire" && result!=="fired") || (expect==="block" && result!=="blocked"))
        throw new ScheduleConflict(result==="unavailable"
          ? "The event is unavailable here. Check the source state and event conditions."
          : "The source already blocks the requested action. Additional controls cannot enable it.",site);
      const e=find(state,event);
      if(result==="fired" && !e) fail("Event missing from the state graph.");
      const external=e && g.network.actions[e.action].external;
      const decision=!e ? result==="unavailable" ? "unavailable" : "existing"
        : external ? "external" : result==="fired" ? "keep" : "cut";
      const row:RequestChoice={...site,expect,decision,to:result==="fired" ? e!.to : state};
      if(e && !external) {
        const earlier=first.get(e);
        if(earlier && earlier.decision!==decision) {
          const action=decision==="keep" ? "allow" : "block";
          throw new ScheduleConflict("Cannot "+action+" this event. "+origin(earlier)+
            " requires the opposite decision in exactly the same state.",site,earlier);
        }
        if(!earlier) first.set(e,row);
        (decision==="keep" ? keep : cut).add(e);
      }
      rows.push(row);
      state=row.to;
    }
    trace.attempts.forEach(requireAttempt);
    if(trace.missed.length) {
      const k=trace.missed[0];
      fail(id+" #"+(k+1)+" · "+spec.commands[k].event+" never triggered on the requested path.");
    }
  }
  return {ids,terms:{keep,cut},rows};
}
