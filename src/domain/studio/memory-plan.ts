import type { EventCounter } from "./format";
import { matches } from "./protocol";
import type { RequestChoice, Requests } from "./requirements";
import type { Exploration } from "./states";

type Occurrence={at:number; state:number};
type VisitSet={scenario:string; visits:Occurrence[]; fired:RequestChoice[]};
export type MemoryPlan={
  scenario:string; minimum:number; visits:Occurrence[]; proposals:EventCounter[]
};

type Walk={steps:RequestChoice[];groups:Occurrence[][]};

/** For loops at separate sites, one label can miss an entire walk.
 * Greedily cover adjacent pairs of visits. Count a label once for each
 * interval that contains it. Prefix counts avoid materializing the
 * (possibly quadratic) set of edges inside all such intervals. */
function cover(walks:Walk[],external:Set<string>) {
  const tables=walks.filter(w=>w.groups.length).map(({steps,groups})=>{
    const counts=new Map<string,Uint16Array>();
    for(const key of new Set(steps.map(s=>s.event))) {
      const col=new Uint16Array(steps.length+1);
      for(let i=0;i<steps.length;i++) col[i+1]=col[i]+Number(steps[i].event===key);
      counts.set(key,col);
    }
    return {counts,gaps:groups.flatMap(group=>group.slice(1).map((t,i)=>[group[i].at,t.at]))};
  });
  const selected:string[]=[];
  while(tables.some(t=>t.gaps.length)) {
    if(selected.length===8) return;
    const score=new Map<string,number>();
    for(const {counts,gaps} of tables) for(const [key,col] of counts) {
      let n=score.get(key) ?? 0;
      for(const [i,j] of gaps) if(col[j]!==col[i]) n++;
      if(n) score.set(key,n);
    }
    const key=[...score.keys()].sort((x,y)=>score.get(y)!-score.get(x)! ||
      Number(external.has(x))-Number(external.has(y)))[0];
    if(!key) return;
    selected.push(key);
    for(const t of tables) {
      const col=t.counts.get(key);
      if(col) t.gaps=t.gaps.filter(([i,j])=>col[j]===col[i]);
    }
  }
  return selected.sort();
}

/** A repeated state can hide a second loop elsewhere in the walk.
 * Require distinct values for every group across all required walks.
 * At most 128 distinct event labels occur in a scenario. */
function proposalsFor(walks:Walk[],events:string[],minimum:number) {
  const [event,...also]=events;
  const keys=also.length ? {event,also} : {event};
  const labels=new Set(events);
  const valid=new Uint8Array(33).fill(1);
  let stopAt=0;
  for(const {steps,groups} of walks) {
    if(!groups.length) continue;
    const counts=new Uint16Array(steps.length+1);
    for(let i=0;i<steps.length;i++) counts[i+1]=counts[i]+Number(labels.has(steps[i].event));
    for(const rows of groups) {
      // Wrapping cannot separate identical counts. A holding counter
      // must be unsaturated on all but the last visit.
      for(let i=1;i<rows.length;i++) if(counts[rows[i-1].at]===counts[rows[i].at]) return [];
      stopAt=Math.max(stopAt,counts[rows[rows.length-2].at]+1);
      for(let values=minimum;values<=32;values++) if(valid[values]) {
        let seen=0;
        for(const position of rows) {
          const bit=1<<(counts[position.at]%values);
          if(seen&bit) {valid[values]=0;break;}
          seen|=bit;
        }
      }
    }
  }
  const result:EventCounter[]=[];
  const first=valid.indexOf(1,minimum);
  if(first>=0) result.push({...keys,values:first,mode:"wrap"});
  if(stopAt<32) result.push({...keys,values:stopAt+1,mode:"saturate"});
  return result;
}

/** Compare visits to the same original state within a single required
 * walk with no intervening checkpoint. All fired actions on that walk
 * must stay available. Two visits with the same extra memory would give
 * the environment a repeatable loop. The visits therefore need pairwise
 * distinct memory values. Neither failed attempts nor time count as steps.
 * When evaluating a staged counter, forget just that counter and keep
 * the entire service order, including any memory at child instances. */
export function memoryPlan(g:Exploration,rule:string,requests:Requests,forget:number|number[]=[]):MemoryPlan|undefined {
  const target=g.network.rules.find(r=>r.id===rule);
  if(!g.complete || !target || target.kind==="forbid") return;
  let best:VisitSet|undefined;
  let controlled=false;
  const walks:Walk[]=[];
  const added=new Set(Array.isArray(forget) ? forget : [forget]);
  const retain=g.network.regions.map(r=>r.index).filter(i=>!added.has(i));
  for(const scenario of requests.ids) {
    const fired=requests.rows.filter(r=>r.scenario===scenario && (r.decision==="keep" || r.decision==="external"));
    const group=new Map<string,VisitSet>();
    const groups:Occurrence[][]=[];
    walks.push({steps:fired,groups});
    for(let at=0;at<=fired.length;at++) {
      const state=at ? fired[at-1].to : 0;
      const values=g.nodes[state].state;
      if(matches(values,target.when)) {group.clear();continue;}
      const key=added.size ? String.fromCharCode(...retain.map(i=>values[i])) : String(state);
      let set=group.get(key);
      if(!set) {
        set={scenario,fired,visits:[]};
        group.set(key,set);
      }
      set.visits.push({at,state});
      if(set.visits.length<2) continue;
      if(set.visits.length===2) groups.push(set.visits);
      const control=fired[set.visits[0].at]?.decision==="keep";
      if(!best || set.visits.length>best.visits.length ||
        (set.visits.length===best.visits.length && control && !controlled)) {
        best=set;
        controlled=control;
      }
    }
  }
  if(!best) return;
  const {scenario,visits,fired}=best;
  const minimum=visits.length;
  const proposals:EventCounter[]=[];
  if(minimum<=32) {
    const changes=new Set(fired.map(r=>r.event));
    const external=new Set(g.network.actions.filter(a=>a.external).map(a=>a.id));
    for(const event of changes) proposals.push(...proposalsFor(walks,[event],minimum));
    if(!proposals.length) {
      const joint=cover(walks,external);
      if(joint?.length) proposals.push(...proposalsFor(walks,joint,minimum));
    }
    proposals.sort((a,b)=>a.values-b.values || Number(external.has(a.event))-Number(external.has(b.event)));
  }
  // Recommendations distinguish the observed repetitions. Only a complete new
  // exploration, synthesis and replay can say whether a design works.
  return {scenario,minimum,visits,proposals};
}

export function memoryWitness(plan?:MemoryPlan) {
  if(plan) return {scenario:plan.scenario,minimum:plan.minimum,visits:plan.visits};
}
