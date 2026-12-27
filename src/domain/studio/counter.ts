import type { Assembly, Scope } from "./assemble";
import { address, fail, join, type EventCounter } from "./format";
import type { Action, Network, Region } from "./protocol";

export type Counter = EventCounter & { id:string; owner:string; index:number; events:Set<string> };
export function labels(c:Pick<EventCounter,"event"|"also">) {
  return c.also ? [c.event,...c.also] : [c.event];
}
export function observes(c:Counter,action:Action) {
  return c.events.has(action.id) || !!action.members?.some(id=>c.events.has(id));
}
export function addedCounters(source:Assembly,n:Network) {
  const installed=new Set(source.network?.regions.filter(r=>r.counter).map(r=>r.path));
  return n.regions.flatMap(r=>r.counter && !installed.has(r.path) ? [r.counter] : []);
}
export function changesToCounter(source:Assembly,a:Assembly) {
  const added=addedCounters(source,a.network!)[0];
  if(!added) return;
  const d=a.scopes.get(added.owner)!.definition;
  const spec=d.protocol!.counter!;
  const config:EventCounter={event:spec.event,values:spec.values,mode:spec.mode};
  if(spec.also) config.also=spec.also;
  if(added.owner) config.definition=d.id;
  return config;
}

/** The observer starts at zero. Only the named action firing increments
 * it. It never consumes a turn. Rejected commands, passage of time and
 * unrelated events leave the count unchanged. */
export function countAfter(c:EventCounter,old:number) {
  if(old+1<c.values) return old+1;
  return c.mode==="wrap" ? 0 : old;
}

export function registerCounters(scopes:Map<string,Scope>,regions:Region[],owners:Map<string,Region>,
  charge:(n:number)=>void) {
  const counters=new Map<string,Counter>();
  for(const s of scopes.values()) {
    const spec=s.definition.protocol?.counter;
    if(!spec) continue;
    const id=join(s.path,spec.id);
    const event=join(s.path,spec.event);
    const events=new Set(labels(spec).map(e=>join(s.path,e)));
    if(owners.has(id) || scopes.has(id) || s.definition.parts.some(p=>p.id===spec.id) ||
      !address.safeParse(id).success) fail("Choose a unique event counter ID within "+(s.path||"the root")+".");
    if(regions.length>=256) fail("Leave one machine slot for each event counter.");
    const counter:Counter={...spec,id,event,events,owner:s.path,index:regions.length};
    const states=Array.from({length:spec.values},(_,i)=>({id:"count_"+i,
      name:spec.mode==="saturate" && i===spec.values-1 ? "At least "+i : "Count "+i}));
    const region:Region={counter,index:regions.length,path:id,name:"Event counter",initial:0,
      states,byId:new Map(states.map((state,i)=>[state.id,i]))};
    counters.set(s.path,counter);
    owners.set(id,region);
    regions.push(region);
    charge(events.size+states.length);
  }
  return counters;
}
