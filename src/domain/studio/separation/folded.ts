import {fail} from "../format";
import type {Edge,Partition} from "../structure/tree";

export type Hop={from:number;to:number;ranks:number[]};
export type Break={hop:number;cell:number;entries:number[];reachable:number[];needed:number[]};
export type Apparent={hops:Hop[];gap?:Break};

/** The diagram is a quotient. A wire out of one displayed box can belong
 * to a different installation than the incoming wire. Check all choices
 * inside each step of one shortest apparent path before trusting it. */
export function projection(view:Partition,starts:number[],ends:number[],edges:Edge[]):Apparent{
  const adj=new Map<number,Map<number,Hop>>();
  const internal=new Map<number,number[]>();
  const {owner}=view;
  for(const e of edges){
    const from=owner[e.from],to=owner[e.to];
    if(from===to){
      const list=internal.get(e.from)??[];
      list.push(e.to);internal.set(e.from,list);
    }else{
      let group=adj.get(from);
      if(!group){group=new Map();adj.set(from,group);}
      let item=group.get(to);
      if(!item){item={from,to,ranks:[]};group.set(to,item);}
      item.ranks.push(e.rank);
    }
  }
  const targets=new Set(ends.map(n=>owner[n]));
  const frontier=[...new Set(starts.map(n=>owner[n]))],seen=new Set(frontier);
  if(frontier.some(n=>targets.has(n)))fail("Reveal both route endpoints before tracing.");
  const parent=new Map<number,Hop>();
  const hops:Hop[]=[];
  for(let k=0;k<frontier.length;k++){
    const node=frontier[k];
    if(targets.has(node)){
      for(let step=parent.get(node);step;step=parent.get(step.from))hops.push(step);
      hops.reverse();break;
    }
    const next=adj.get(node);
    if(next)for(const edge of next.values())if(!seen.has(edge.to)){
      parent.set(edge.to,edge);frontier.push(edge.to);seen.add(edge.to);
    }
  }
  if(!hops.length)return {hops};
  const byRank=new Map(edges.map(e=>[e.rank,e]));
  let entries=starts.filter(n=>owner[n]===hops[0].from);
  for(const [hop,step] of hops.entries()){
    const closure=new Set(entries);
    for(const id of closure)for(const next of internal.get(id)??[])closure.add(next);
    const choices=step.ranks.map(r=>byRank.get(r)!);
    const next=choices.filter(e=>closure.has(e.from)).map(e=>e.to);
    if(!next.length){
      return {hops,gap:{hop,cell:step.from,entries,reachable:[...closure],needed:[...new Set(choices.map(e=>e.from))]}};
    }
    entries=[...new Set(next)];
  }
  return {hops};
}
