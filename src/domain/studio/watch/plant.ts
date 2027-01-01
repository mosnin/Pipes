import type { Exploration } from "../states";
import { matches } from "../protocol";
import { fail } from "../format";

/** A completed finite search, separated from the game and its information
 * pattern so tests can also supply plants without a studio document. */
export type Plant = {
  actions:{id:string;external:boolean}[];
  positions:{goal:boolean;unsafe:boolean;terminal:boolean;out:{action:number;to:number}[]}[];
  // One readout per state in a fixed order, including the initial vector.
  fields:string[];
  values:string[][];
};
export type View={fields:string[];events:string[]};
export type Reading={event:string;values:string[]};
export type Instrument = {kind:"field"|"event";id:string};
export const instrumentId=(i:Instrument)=>i.kind+":"+i.id;

export function plant(g:Exploration,id:string):Plant {
  const rule=g.network.rules.find(r=>r.id===id && r.kind!=="forbid")??fail("Choose a checkpoint from a positive rule.");
  if(!g.complete)fail("A complete state and property search is required.");
  const hazards=g.network.rules.filter(r=>r.kind==="forbid");
  const {regions,actions}=g.network;
  return {
    fields:regions.map(r=>r.path),
    values:g.nodes.map(n=>regions.map(r=>r.states[n.state[r.index]].id)),
    actions:actions.map(({id,external})=>({id,external})),
    positions:g.nodes.map(n=>({
      terminal:n.terminal,goal:matches(n.state,rule.when),
      unsafe:hazards.some(r=>matches(n.state,r.when)),
      out:n.out.map(({action,to})=>({action,to})),
    }))
  };
}

export function instruments(p:Plant):Instrument[]{
  return [...p.fields.map(id=>({kind:"field" as const,id})),
    ...p.actions.filter(a=>a.external).map(({id})=>({kind:"event" as const,id}))];
}
export const viewOf=(items:Instrument[]):View=>({
  fields:items.filter(i=>i.kind==="field").map(i=>i.id).sort(),
  events:items.filter(i=>i.kind==="event").map(i=>i.id).sort()
});
export const signalsOf=(view:View):Instrument[]=>[
  ...view.fields.map(id=>({kind:"field" as const,id})),
  ...view.events.map(id=>({kind:"event" as const,id}))
];
export function validateView(p:Plant,view:View) {
  const allowed=new Set(instruments(p).map(instrumentId));
  for(const item of signalsOf(view)){
    if(!allowed.delete(instrumentId(item)))fail("Choose distinct state readings and outside events from this system.");
  }
  return viewOf(signalsOf(view));
}

export const limits={
  states: 16000, choices: 64000, arcs: 180000,
  memberships: 280000, work: 8_000_000,
  solveWork: 18_000_000, verifyWork: 18_000_000
};
export type Bounds=typeof limits;
export class Limit extends Error {}
export class Work {
  units=0;
  constructor(readonly limit:number,readonly label:string) {}
  count(n=1) {
    this.units+=n;
    if(this.units>this.limit)throw new Limit(this.label);
  }
}
