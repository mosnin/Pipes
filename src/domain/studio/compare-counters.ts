import type { Assembly } from "./assemble";
import { labels } from "./counter";
import { join, type EventCounter } from "./format";
import type { MemoryPlan } from "./memory-plan";
import type { Preference } from "./progress";
import { progressBounds, progressExercise, proposeProgress } from "./progress-review";
import { serviceBounds, trackCycle, trackEvent, tracker } from "./service-cycle";
import { explore } from "./states";

export type CounterSearch={
  rule:string; cycle?:string[]; preference?:Preference; required:string[]; exercise?:string
};
export type CounterTrial={
  counter:EventCounter; copies:number; status:string; reason?:string; first?:number; returnWithin?:number;
  guards?:number; longestGap?:number; states?:number; met:boolean
};

/** If the proposed labels are the same exported event at all sites
 * using a shared definition, also test one private count per occurrence.
 * The controller can inspect the entire tuple. No hidden communication
 * or conversion into a decentralized policy is assumed. */
function separate(source:Assembly,c:EventCounter) {
  if(!c.also) return;
  const selected=new Set(labels(c));
  const scopes=[...source.scopes.values()];
  for(const first of scopes) {
    if(!first.path || first.definition.protocol?.counter) continue;
    const prefix=first.path+".";
    if(!c.event.startsWith(prefix)) continue;
    const event=c.event.slice(prefix.length);
    const copies=scopes.filter(t=>t.definition.id===first.definition.id);
    if(copies.length===selected.size && copies.every(t=>selected.has(join(t.path,event))))
      return {event,definition:first.definition.id,values:c.values,mode:c.mode};
  }
}

/** Rebuild every proposal from the original. Keep the service order,
 * preference, independent check and selected requirements fixed. Evaluate
 * at most four designs. The prescreen only separates the repeated visits,
 * so the game, projection and physical checks all run again. */
export function* counterTrials(source:Assembly,proposals:EventCounter[],search:CounterSearch):Generator<CounterTrial> {
  if(source.root.definition.protocol?.counter) return;
  const {cycle,rule,required,exercise,preference}=search;
  const ordered=cycle ? trackCycle(source,cycle).a : source;
  function check(counter:EventCounter):CounterTrial {
    const copies=counter.definition ? [...ordered.scopes.values()].filter(s=>s.definition.id===counter.definition).length : 1;
    try {
      const a=trackEvent(ordered,counter);
      const g=explore(a);
      const {review:p,contract}=proposeProgress(a,g,rule,preference,source,required);
      if(!("projection" in p)) return {counter,copies,status:p.status,reason:p.reason,met:false};
      const r=tracker(g,rule);
      const goals=r && serviceBounds(g,p,r);
      const longestGap=goals?.every(b=>b.complete && b.returnWithin!==undefined) ?
        Math.max(...goals.map(b=>b.returnWithin!)) : undefined;
      const {first,returnWithin,guards,reachable}=progressBounds(p)!;
      const extra=exercise && p.book ? progressExercise(p.book,exercise) : undefined;
      const held=extra && !extra.ok;
      return {counter,copies,status:held ? "hold" : p.status,reason:held ? extra.issue ?? exercise+" failed replay." : p.reason,
        met:p.status==="ready" && !!contract?.ok && !held,first,returnWithin,guards,longestGap,states:reachable};
    } catch(e) {
      return {counter,copies,status:"limited",met:false,reason:e instanceof Error ? e.message : "Cannot evaluate this counter."};
    }
  }
  const shared:EventCounter[]=[];
  for(const mode of ["wrap","saturate"] as const) {
    const candidate=proposals.find(c=>c.mode===mode);
    if(candidate) {shared.push(candidate);yield check(candidate);}
  }
  for(const t of shared) {
    const local=separate(source,t);
    if(local) yield check(local);
  }
}

export function compareCounters(source:Assembly,plan:MemoryPlan,search:CounterSearch) {
  return Array.from(counterTrials(source,plan.proposals,search));
}
