import {z} from "zod";
import {address,BOUNDS,fail} from "../format";
import {contains,locate,partition,type Structure,type Item} from "../structure/tree";
import {projection} from "./folded";
import {separate,verifySeparation} from "./flow";

const wireRank=z.number().int().min(0).max(BOUNDS.links-1);
export const settings=z.strictObject({
  focus:address,to:address,depth:z.number().int().min(1).max(BOUNDS.depth+1).default(1),
  omit:z.array(wireRank).max(BOUNDS.links).default([])
});
export type Choices=z.input<typeof settings>;

export function endpoints(index:Structure,scope:string,start:string,end:string){
  const from=locate(index,scope,start),to=locate(index,scope,end);
  if(contains(from,to.id)||contains(to,from.id))fail("Choose two separate parts. Neither may contain the other.");
  const ids=(n:Item)=>index.items.slice(n.id,n.end).filter(n=>n.kind!=="system").map(n=>n.id);
  const starts=ids(from),ends=ids(to);
  if(!starts.length||!ends.length)fail("Both sides need at least one quantity.");
  return {from,to,starts,ends};
}

export function analyzeRoutes(index:Structure,scope:string,options:Choices){
  const valid=settings.safeParse(options);
  if(!valid.success)fail("Choose two addresses, a depth and valid wire IDs.");
  const q=valid.data;
  const {from,to,starts,ends}=endpoints(index,scope,q.focus,q.to);
  const view=partition(index,scope,{focus:q.focus,depth:q.depth},q.to);
  const lines=index.edges.filter(e=>contains(view.root,e.owner));
  const omit=new Set(q.omit);
  const edges=lines.filter(e=>!omit.has(e.rank));
  if(lines.length-edges.length!==q.omit.length)fail("Choose distinct wires inside the selected boundary and direction.");
  const analysis=separate(index.items.length,edges,starts,ends);
  const projectionResult=projection(view,starts,ends,edges);
  if(!verifySeparation(edges,starts,ends,analysis.routes,analysis.near)||
    !verifySeparation(edges,starts,ends,analysis.routes,analysis.far))fail("The independent path and cut check failed.");
  const count=analysis.routes.length;
  const baseline=omit.size?separate(index.items.length,lines,starts,ends).routes.length:count;
  const {gap,hops}=projectionResult;
  if(!count&&hops.length&&!gap||count&&!hops.length)fail("The folded route and resolved graph disagree.");
  const verdict:"connected"|"detour"|"folded"|"disconnected"=count?(gap?"detour":"connected"):(gap?"folded":"disconnected");
  const byRank=new Map(lines.map(e=>[e.rank,e]));
  return {index,view,from,to,starts,ends,lines,byRank,edges,omit,analysis,count,baseline,hops,gap,verdict};
}
export type Study=ReturnType<typeof analyzeRoutes>;
