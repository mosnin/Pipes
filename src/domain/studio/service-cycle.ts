import { assemble, type Assembly } from "./assemble";
import { editDefinition } from "./editing";
import { addedCounters, countAfter, labels, observes } from "./counter";
import { cycleGoals, eventCounter, fail, type EventCounter } from "./format";
import { advance, enabled, matches, type Rule } from "./protocol";
import { progress, retains, type Obligations, type Preference, type Progress, type ProgressPath } from "./progress";
import type { Exploration, Step } from "./states";
import type { Rotation } from "./rotation";

export function tracker(g:Exploration,rule:string) {
  return g.network.regions.find(r=>r.rotation && r.rotation.id===rule)?.rotation;
}

export function eligible(g:Exploration) {
  return g.network.rules.filter(r=>r.kind!=="forbid" && !r.derived);
}

/** Add only the passive register and obligations. Each later guarded
 * proposal is recompiled against this exact product. A new design starts
 * from the original, so a changed order cannot reinterpret old guards. */
export function trackCycle(a:Assembly,order:string[]) {
  const goals=cycleGoals.parse(order);
  const d=a.root.definition;
  if(d.protocol?.rotation) fail("This system already has a service cycle. Compare orders on the source before tracking.");
  if(!a.network || goals.some(key=>!a.network!.rules.some(r=>r.id===key && r.kind!=="forbid" && !r.derived)))
    fail("Choose positive state rules from the source.");
  const used=new Set([...d.parts.map(p=>p.id),...d.protocol?.rules.map(r=>r.id) ?? []]);
  if(d.protocol?.counter) used.add(d.protocol.counter.id);
  let id="service_cycle";
  for(let k=2;used.has(id) || goals.some((_,i)=>used.has(id+"_visit_"+(i+1))); k++) id="service_cycle_"+k;
  const next=assemble(editDefinition(a,"",[{op:"protocol",value:{...d.protocol,rotation:{id,goals}}}]));
  return {a:next,id};
}

export function trackEvent(a:Assembly,input:EventCounter) {
  const {definition,...spec}=eventCounter.parse(input);
  const scope=definition ? [...a.scopes.values()].find(s=>s.definition.id===definition) : a.root;
  if(!scope || (definition && !scope.path)) fail("Choose an installed child definition, or omit definition for the root.");
  const d=scope.definition;
  if(d.protocol?.counter) fail("This system already counts events. Compare alternatives on the original source.");
  if(!a.network || (!scope.path && labels(spec).some(id=>!a.network!.actions.some(e=>e.id===id))))
    fail("Choose an exposed event from this system.");
  const used=new Set([...d.parts.map(p=>p.id),...d.protocol?.rules.map(r=>r.id) ?? []]);
  if(d.protocol?.rotation) used.add(d.protocol.rotation.id);
  let id="event_count";
  for(let k=2;used.has(id);k++) id="event_count_"+k;
  return assemble(editDefinition(a,scope.path,[{op:"protocol",value:{...d.protocol,counter:{id,...spec}}}]));
}

/** A monitor with no additional blocks is still a meaningful revision
 * when requested on a system that already serves every goal. */
export function stagedCycle(a:Assembly,p:Progress):Progress {
  if(p.status!=="satisfied") return p;
  if(a.root.definition.protocol?.rotation?.id!==p.game.rule.id && !a.network?.regions.some(r=>r.counter))
    fail("Unexpected service proposal.");
  return {...p,status:"ready",book:a.book};
}

/** Forget only the new registers. On every reachable product state the
 * source must enable exactly the same events and produce the same
 * successor, including every inner team's local memory. Together with
 * equality at the initial state this checks both directions by induction.
 * Evaluate the original transition function once per product state,
 * bounded by the same transition budget as a completed exploration. */
export function preservesSource(source:Assembly,g:Exploration,rule:string) {
  const n=source.network, added=new Set<number>();
  if(!g.complete || !n || g.network.actions.length!==n.actions.length) return false;
  const before=source.root.definition.protocol;
  const r=!before?.rotation ? tracker(g,rule) : undefined;
  if(r?.owner==="") added.add(r.index);
  const counters=addedCounters(source,g.network);
  for(const c of counters) {
    if(g.nodes[0].state[c.index]!==0 || !n.actions.some(a=>observes(c,a))) return false;
    added.add(c.index);
  }
  if(!added.size || g.network.regions.length!==n.regions.length+added.size) return false;
  const positions=new Map(g.network.regions.map(t=>[t.path,t.index]));
  const indices=n.regions.map(t=>positions.get(t.path) ?? -1);
  if(indices.some((i,k)=>i<0 || added.has(i) || g.network.regions[i].states.length!==n.regions[k].states.length ||
    n.regions[k].states.some((s,j)=>s.id!==g.network.regions[i].states[j].id))) return false;
  if(n.actions.some((a,i)=>a.id!==g.network.actions[i].id || a.external!==g.network.actions[i].external)) return false;
  const same=(v:Uint8Array,next:Uint8Array)=>v.every((value,k)=>next[indices[k]]===value);
  if(!same(n.initial,g.nodes[0].state)) return false;
  const initial=new Uint8Array(indices.length);
  for(const node of g.nodes) {
    for(let k=0;k<indices.length;k++) initial[k]=node.state[indices[k]];
    if(node.terminal!==n.regions.every(t=>!!t.rotation || !!t.counter || !!t.states[initial[t.index]].terminal)) return false;
    let cursor=0;
    for(let k=0;k<n.actions.length;k++) {
      const action=n.actions[k];
      if(!enabled(initial,action)) continue;
      const e=node.out[cursor++];
      if(!e || e.action!==k || !same(advance(initial,action),g.nodes[e.to].state)) return false;
      for(const c of counters) {
        const old=node.state[c.index];
        const count=observes(c,action) ? countAfter(c,old) : old;
        if(g.nodes[e.to].state[c.index]!==count) return false;
      }
    }
    if(cursor!==node.out.length) return false;
  }
  return true;
}

/** Use the same interpretation for Studio, the agent surface and
 * version creation. A pending cycle gets a new read-only monitor.
 * A saved one is an ordinary recurring rule and is never staged twice. */
export function assess(a:Assembly,g:Exploration,rule:string,preference?:Preference,source?:Assembly,obligations?:Obligations) {
  if(source && g.complete && !preservesSource(source,g,rule)) fail("The service monitor changed source behavior.");
  const p=progress(a,g,rule,preference,obligations);
  return source ? stagedCycle(a,p) : p;
}

export function dueAt(r:Rotation,state:Uint8Array) {
  const i=state[r.index];
  return {due:r.goals[i]?.id ?? r.goals[0].id,round:i===r.goals.length};
}

export type Policy=Extract<Progress,{projection:unknown}>;
export type ServiceBound={
  rule:string; visits:number; first?:number; returnWithin?:number; from?:number; complete:boolean
};

/** Independent longest-wait calculation for one recipient in the
 * retained graph. Count ALL successors, including the supervisor's
 * allowed shortcuts. Do not confuse a complete round with this gap. */
function distance(g:Exploration,p:Policy,rule:Rule) {
  const {reachable}=p.projection;
  const count=new Int32Array(g.nodes.length);
  const d=new Int32Array(g.nodes.length).fill(-1);
  const queue:number[]=[];
  for(const i of reachable) {
    if(matches(g.nodes[i].state,rule.when)) {d[i]=0;queue.push(i);}
    else for(const e of g.nodes[i].out) if(retains(p.game,e)) count[i]++;
  }
  const visits=queue.length;
  for(const i of queue) for(const e of g.nodes[i].incoming) {
    if(!reachable.has(e.from) || d[e.from]!==-1 || !retains(p.game,e)) continue;
    if(--count[e.from]===0) {d[e.from]=d[i]+1;queue.push(e.from);}
  }
  const bound:ServiceBound={rule:rule.id,visits,complete:queue.length===reachable.size};
  if(!bound.complete) return {bound,d};
  bound.first=d[0];
  for(let k=0;k<visits;k++) for(const e of g.nodes[queue[k]].out) {
    if(retains(p.game,e) && d[e.to]+1>(bound.returnWithin ?? 0)) {
      bound.returnWithin=d[e.to]+1;
      bound.from=queue[k];
    }
  }
  return {bound,d};
}
export function serviceBounds(g:Exploration,p:Policy,r:Rotation) {
  return r.goals.map(goal=>distance(g,p,goal).bound);
}

export function serviceTrace(g:Exploration,p:Policy,r:Rotation,id:string,start?:number):ProgressPath {
  const goal=r.goals.find(t=>t.id===id) ?? fail("Select a rule within this service cycle.");
  const {bound,d}=distance(g,p,goal);
  if(!bound.complete) fail("This service has no guaranteed return under the proposed policy.");
  const first=start ?? bound.from ?? 0;
  if(!p.projection.reachable.has(first)) fail("Select a state retained by this policy.");
  const moves:Step[]=[];
  let end=first;
  while(!moves.length || d[end]>0) {
    let pick:Step|undefined;
    for(const e of g.nodes[end].out) if(retains(p.game,e) && (!pick || d[e.to]>d[pick.to])) pick=e;
    if(!pick) return {start:first,end,moves,stop:"terminal"};
    if(moves.length>g.nodes.length || d[end]>0 && d[pick.to]>=d[end]) fail("Invalid service bound.");
    moves.push(pick);
    end=pick.to;
  }
  return {start:first,moves,end,stop:"checkpoint"};
}
