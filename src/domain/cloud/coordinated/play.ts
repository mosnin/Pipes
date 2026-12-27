import {RunError} from "@/domain/runs/engine";
import {options,type Complete,type Edge,type Node} from "./game";

const fail=(text:string):never=>{throw new RunError("bad_request",text);};
type State={node:Node;local:number[]};
export const begin=(g:Complete):State=>({node:g.root,local:g.tracks.map(()=>0)});

export function advance(g:Complete,state:State,edge:Edge):State {
  if(!state.node.kept||!edge.next?.kept)return fail("This decision cannot cover every outside request.");
  const local=state.local.slice();
  local[g.moves[state.node.k].cell]=edge.token;
  return {local,node:edge.next};
}

/** Apply only earlier confirmed turns. A late input cannot inform a
 * prior decision, even when replaying a fully completed project. */
export function atMove(g:Complete,id:string,read:(key:string)=>number|undefined){
  let here=begin(g);
  for(const m of g.moves) {
    if(id===m.id)return {here,m,edges:options(g,here.node,here.local)};
    const lane=read(m.id);
    if(lane===undefined)return;
    const edge=options(g,here.node,here.local).find(e=>e.lane===lane);
    if(!edge)return fail("A report conflicts with this joint history.");
    here=advance(g,here,edge);
  }
  return fail("This decision does not belong to the group.");
}

/** Project a representative path. Show why an action closes off every
 * viable continuation even where its immediate amount would fit. */
export function trace(g:Complete,path:number[]){
  if(path.length>g.moves.length)return fail("Too many reported turns.");
  let here=begin(g);
  const rows=g.moves.map((m,k)=>{
    const c=g.tracks[m.cell],{node,local}=here;
    const edges=options(g,node,local);
    const choices=edges.map(e=>({lane:e.lane,amount:c.amounts[e.lane],total:e.load,
      kept:String(e.next?.kept??0),screened:String(e.next?.screened??0),
      status:e.next?.kept?"allowed":e.next?"later":"over"}));
    const chosen=path[k]!==undefined?edges.find(e=>e.lane===path[k]):
      edges.reduce((a,b)=>(b.next?.kept??0)>(a.next?.kept??0)?b:a);
    if(!chosen)return fail("This stream is outside the local policy.");
    const row={...m,index:k,prior:String(node.kept),used:node.used,choices,lane:chosen.lane};
    here=advance(g,here,chosen);
    return row;
  });
  return rows;
}

/** Standalone obstruction for a handoff. At a controlled turn every
 * response must fail. At an outside turn one failing response suffices.
 * Refer to nodes by path index, so no claim or evidence is needed. */
export function obstruction(g:Complete,prefix:number[],max=64){
  let s=begin(g);
  for(const lane of prefix){
    if(s.node.k===g.moves.length)return fail("Too many turns.");
    const edge=options(g,s.node,s.local).find(x=>x.lane===lane);
    if(!edge)return fail("This stream is outside the local policy.");
    if(!edge.next)return fail("The selected prefix already exceeds the limit.");
    const local=s.local.slice();
    local[g.moves[s.node.k].cell]=edge.token;
    s={node:edge.next,local};
  }
  if(s.node.kept)return fail("Choose an excluded response or a blocked study.");
  const rows:{index:number;move:number;parent:number;lane:number;load:number;over:number}[]=[];
  let complete=true;
  function visit(node:Node,local:number[],parent:number){
    const m=g.moves[node.k];
    const bad=options(g,node,local).filter(e=>!e.next?.kept);
    for(const e of m.owner==="dispatcher"?bad:bad.slice(0,1)){
      if(rows.length>=max){complete=false;return;}
      const index=rows.length;
      rows.push({index,move:node.k,parent,lane:e.lane,load:e.load,over:Math.max(0,e.load-g.capacity)});
      if(e.next){
        const next=local.slice();
        next[m.cell]=e.token;
        visit(e.next,next,index);
      }
    }
  }
  visit(s.node,s.local,-1);
  return {prefix,complete,rows};
}

export type History=Map<string,number>;
const zero=BigInt(0);
/** Only outside requests within a single input wave can arrive out of
 * order. Filter that wave by the accepted records. Missing choices keep
 * all of their weight. Never grant the controller any new choice. */
export function measure(g:Complete,history:History){
  if(g.status!=="fits")fail("This agreement has no guaranteed continuation.");
  const slots=g.root.peaks.map((reserved,i)=>({slot:i+1,reserved,reported:0,active:0,recorded:0,possible:0}));
  let s=begin(g),last=-1,unresolved=-1,reported=0;
  for(const [k,m] of g.moves.entries()){
    const lane=history.get(m.id),slot=slots[m.slot-1];
    slot.active++;
    if(lane===undefined) {
      if(unresolved===-1)unresolved=m.wave;
      continue;
    }
    if(unresolved!==-1&&m.wave!==unresolved)return fail("A later wave was reported before an earlier one.");
    const amount=g.tracks[m.cell].amounts[lane];
    if(!Number.isSafeInteger(amount))return fail("Invalid stream for this turn.");
    reported++;last=k;slot.recorded+=amount;slot.reported++;
    if(unresolved===-1){
      const edge=options(g,s.node,s.local).find(e=>e.lane===lane);
      if(!edge)return fail("Unexpected stream at this turn.");
      s=advance(g,s,edge);
    }
  }
  if(reported!==history.size)return fail("Unexpected report in this group.");
  const max=(peaks:number[])=>{for(let i=0;i<peaks.length;i++)slots[i].possible=Math.max(slots[i].possible,peaks[i]);};
  const seen=new Map<Node,bigint>();
  function match(node:Node):bigint {
    if(!node.kept)return zero;
    if(node.k>last) {
      max(node.peaks);
      return node.kept;
    }
    // Each remaining member occurs once in this wave. No earlier
    // unobserved member can change the next member's local token.
    const known=seen.get(node);
    if(known!==undefined)return known;
    const m=g.moves[node.k],lane=history.get(m.id);
    let count=zero;
    for(const edge of options(g,node,s.local))if(edge.next?.kept&&(lane===undefined||lane===edge.lane)){
      const n=match(edge.next);
      if(n)slots[m.slot-1].possible=Math.max(slots[m.slot-1].possible,edge.load);
      count+=n;
    }
    seen.set(node,count);
    return count;
  }
  const count=match(s.node);
  if(!count)return fail("No order matches the reports.");
  for(const slot of slots){
    slot.possible=Math.max(slot.recorded,slot.possible);
    if(slot.possible>slot.reserved)return fail("An observed amount exceeds the joint limit.");
  }
  return {remaining:String(count),turns:g.moves.length,reported,slots};
}
