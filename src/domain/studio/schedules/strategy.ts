import type { Owner, Position } from "./authority";

export type DecisionState={
  id:number;turn:number;owner:Owner|"done";next:(number|null)[];
  prefixes:number;kept:number;
};
export type Strategy={states:DecisionState[];choices:number;prefixes:number;cuts:number};

/** Equivalent positions have the same remaining language of valid stream
 * choices. Fold accepting leaves first, then merge equal labeled successors.
 * State zero is always the start, including a fully fixed one-order case. */
export function strategy(root:Position):Strategy {
  if(!root.kept) throw new Error("This assignment of turns has no verified response.");
  const table=new Map<string,DecisionState>();
  const bottom:DecisionState[]=[];
  let prefixes=0,cuts=0;
  function fold(p:Position):number {
    prefixes++;
    if(p.owner==="dispatcher" && p.children.some(c=>!c.kept)) cuts++;
    const next=p.children.map(c=>c.kept?fold(c):null);
    const key=JSON.stringify([p.turn,p.owner,next]);
    let state=table.get(key);
    if(!state) {
      state={id:bottom.length,turn:p.turn,owner:p.owner??"done",next,prefixes:0,kept:p.kept};
      bottom.push(state);
      table.set(key,state);
    }
    state.prefixes++;
    return state.id;
  }
  fold(root);
  const order=[...bottom].sort((a,b)=>a.turn-b.turn || a.id-b.id);
  const id=bottom.map(n=>order.indexOf(n));
  const states=order.map((s,i)=>({...s,id:i,next:s.next.map(k=>k===null?null:id[k])}));
  return {states,prefixes,cuts,choices:states.reduce((n,s)=>n+s.next.filter(k=>k!==null).length,0)};
}

/** Returns the current state, including the accepting state after the
 * final input. Undefined means the sequence left the dispatch language. */
export function walk(machine:Strategy,suffix:number[]) {
  let state=machine.states[0];
  for(const k of suffix) {
    if(!Number.isInteger(k))return;
    const id=state.next[k];
    if(id===null||id===undefined)return;
    state=machine.states[id];
  }
  return state;
}
