import type { Scope } from "./assemble";
import { address, fail, join, within } from "./format";
import type { Action, Clause, Region, Rule } from "./protocol";

export type Rotation = {
  owner:string;
  id:string;
  index:number;
  goals:Rule[];
  machines:Region[];
  cost:number;
};

/** The tracker never enables an action and occupies no physical resource.
 * Observe a state when it is first entered. Step past one due checkpoint
 * if present, or accept immediately when every condition holds together.
 * At a terminal the obligation is the conjunction, regardless of history.
 * A completed round lasts until the next local event. */
export function observe(rotation:Rotation, prior:number, state:Uint8Array,
  matches:(state:Uint8Array,c:Clause)=>boolean) {
  const {goals,machines}=rotation;
  const due=prior===goals.length ? 0 : prior;
  if(goals.every(r=>matches(state,r.when))) return goals.length;
  if(machines.every(r=>r.states[state[r.index]].terminal)) return 0;
  return matches(state,goals[due].when) ? due+1 : due;
}

export function registerRotations(scopes:Map<string,Scope>,regions:Region[],owners:Map<string,Region>,
  charge:(n:number)=>void) {
  const rotations:Rotation[]=[];
  const physical=[...regions];
  for(const s of scopes.values()) {
    const spec=s.definition.protocol?.rotation;
    if(!spec) continue;
    const id=join(s.path,spec.id);
    if(scopes.has(id) || s.definition.parts.some(p=>p.id===spec.id) || !address.safeParse(id).success)
      fail("Choose a unique rotation ID within "+(s.path||"the root")+".");
    if(regions.length>=256) fail("Leave one machine slot for each rotation.");
    const machines=physical.filter(r=>within(r.path,s.path));
    if(!machines.length) fail("A rotation needs a state machine within its system.");
    const goals=spec.goals;
    if(new Set(goals).size!==goals.length) fail("Use distinct rule IDs in a service cycle.");
    const rotation:Rotation={owner:s.path,id,index:regions.length,machines,goals:[],cost:0};
    // A passive register is neutral in the terminal conjunction. It has
    // no autonomous moves and a guard may refer to its state only in a
    // block on a controlled event.
    const states=goals.map((_,i)=>({id:"wait_"+(i+1),name:"Due "+(i+1)}));
    states.push({id:"complete",name:"Round complete"});
    const region:Region={rotation,index:regions.length,path:id,name:"Service cycle",initial:0,states,
      byId:new Map(states.map((state,i)=>[state.id,i]))};
    regions.push(region);
    owners.set(id,region);
    rotations.push(rotation);
    charge(machines.length+states.length);
  }
  return rotations;
}

/** Resolve references by occurrence, after compiling every original rule.
 * Watching child memory would make the update order observable, so
 * dependencies and goals can use physical predicates only. */
export function bindRotations(rotations:Rotation[],regions:Region[],rules:Rule[],
  scopes:Map<string,Scope>,actions:Action[],initial:Uint8Array,charge:(n:number)=>void,
  matches:(state:Uint8Array,c:Clause)=>boolean) {
  const original=new Map(rules.map(r=>[r.id,r]));
  const reserved=new Set(original.keys());
  const add=(r:Rule)=>{
    if(reserved.has(r.id) || !address.safeParse(r.id).success) fail("Choose another rotation ID. Rule collision at "+r.id+".");
    if(rules.length>=256) fail("Check up to 256 expanded state properties at once.");
    reserved.add(r.id);
    rules.push(r);
  };
  for(const r of rotations) {
    const keys=scopes.get(r.owner)!.definition.protocol!.rotation!.goals;
    const reg=regions[r.index];
    for(const [i,key] of keys.entries()) {
      const goal=original.get(join(r.owner,key));
      if(!goal || goal.kind==="forbid") fail("Unknown or negative service goal "+key+".");
      r.goals.push(goal);
      reg.states[i].name="Due "+(i+1)+" · "+(goal.id.length>100 ? "…"+goal.id.slice(-99) : goal.id);
      if(goal.kind!=="recur") add({derived:true,path:r.owner,id:r.id+"_visit_"+(i+1),name:goal.name,kind:"recur",when:goal.when});
    }
    r.cost=1+r.machines.length+2*r.goals.reduce((n,rule)=>n+rule.when.length+1,0);
    charge(r.cost);
    add({derived:true,path:r.owner,id:r.id,kind:"recur",name:"Full service cycle",when:[{region:r.index,state:r.goals.length,not:false}]});
    initial[r.index]=reg.initial=observe(r,0,initial,matches);
    const local=new Set(r.machines.map(m=>m.index));
    for(const a of actions) {
      if(a.moves.some(m=>local.has(m.region))) {
        (a.rotations??=[]).push(r);
        charge(1);
      }
    }
  }
}
