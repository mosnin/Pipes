import {BOUNDS,fail} from "../format";
import {contains,type Edge,type Item,type Structure} from "../structure/tree";

// A positive walk between quantities can stay inside a component, or
// escape to a parent and return, or both. Keep these two layers apart.
// Every edge is priced by the smallest ancestor of the component that
// contains it. Only the maximum level on a walk matters.
export type Arc={to:number;rank:number;level:number};
export type Graph={size:number;levels:number;adj:Arc[][]};
export type Network={graph:Graph;chain:Item[];edges:Map<number,Edge>;part:Item;root:Item};
export const never=255;
export const visitCost=(index:Structure)=>2*(index.items.length+index.edges.length)+BOUNDS.depth+1;

export function mounted(index:Structure,root:Item,part:Item):Network{
  if(part.kind!=="system"||root.kind!=="system"||!contains(root,part.id))
    fail("Select an installed system inside this boundary.");
  const chain=[part];
  for(let at=part;at.id!==root.id;){
    at=index.items[at.parent];
    chain.push(at);
  }
  // Paint each occurrence once from the inside out. The owner of a
  // resolved edge is the least common ancestor of its two endpoints.
  const levels=new Uint8Array(index.items.length);
  for(let k=1;k<chain.length;k++){
    const inner=chain[k-1],outer=chain[k];
    levels.fill(k,outer.id,inner.id);
    levels.fill(k,inner.end,outer.end);
  }
  const size=root.end-root.id;
  const adj=Array.from({length:size},()=>[] as Arc[]);
  const edges=new Map<number,Edge>();
  for(const edge of index.edges)if(contains(root,edge.owner)){
    const {from,to,owner,rank}=edge;
    adj[from-root.id].push({to:to-root.id,rank,level:levels[owner]});
    edges.set(rank,edge);
  }
  return {part,root,chain,edges,graph:{size,levels:chain.length,adj}};
}

// Integer buckets implement a bottleneck shortest-path search. For a
// fixed source each layer of a vertex settles at most once. Seed with
// edges, never a zero-hop visit to an alias of the same quantity.
export function thresholds(g:Graph,start:number){
  const {size,levels,adj}=g;
  const label=new Uint8Array(size*2);
  label.fill(never);
  const buckets=Array.from({length:levels},()=>[] as number[]);
  function expand(u:number,at:number){
    for(const e of adj[u%size]){
      const weight=Math.max(at,e.level);
      const v=e.to+(weight?size:0);
      if(weight<label[v]){
        label[v]=weight;
        buckets[weight].push(v);
      }
    }
  }
  expand(start,0);
  for(let i=0;i<levels;i++)for(const u of buckets[i])if(label[u]===i)expand(u,i);
  return label;
}

export type Trail={ranks:number[];seen:number;states:number[]};
// Rebuild a shortest positive walk at the selected level. A shortest
// walk at a given width need not follow the best ascending labels.
export function trail(g:Graph,start:number,end:number,outside:boolean,cap:number):Trail{
  const {size,adj}=g;
  const target=end+(outside?size:0);
  const prev=new Int32Array(2*size),via=new Int32Array(2*size);
  prev.fill(-2);
  const queue:number[]=[];
  const visit=(u:number)=>{
    const from=u<0?start:u%size;
    for(const e of adj[from]){
      if(e.level>cap)continue;
      const v=e.to+(u>=size||e.level>0?size:0);
      if(prev[v]!==-2)continue;
      prev[v]=u;via[v]=e.rank;queue.push(v);
    }
  };
  visit(-1);
  for(const u of queue){
    if(prev[target]!==-2)break;
    visit(u);
  }
  const ranks:number[]=[];
  if(prev[target]!==-2)for(let v=target;v>=0;v=prev[v])ranks.push(via[v]);
  ranks.reverse();
  return {ranks,seen:queue.length,states:queue};
}

// A failed search can supply an exclusion certificate. A closed set
// containing every legal first step and excluding the target suffices.
// This check needs no queue order, predecessor pointers or path labels.
export function checkBarrier(g:Graph,start:number,end:number,outside:boolean,cap:number,states:number[]){
  const {size,adj}=g;
  if(!Number.isInteger(cap)||cap<0||cap>=g.levels)return false;
  if(states.length>size*2||start<0||end<0||start>=size||end>=size)return false;
  const reached=new Set(states);
  if(reached.size!==states.length||reached.has(end+(outside?size:0)))return false;
  function closed(i:number){
    if(!Number.isInteger(i)||i<0||i>=2*size)return false;
    for(const arc of adj[i%size]){
      if(arc.level<=cap&&!reached.has(arc.to+(i>=size||arc.level!==0?size:0)))return false;
    }
    return true;
  }
  return closed(start)&&states.every(closed);
}

export type Step={rank:number;from:string;to:string;kind:string;phase:"inside"|"exit"|"outside"|"return"};
export function evidence(net:Network,start:number,end:number,outside:boolean,level:number|null){
  const {graph:g,chain,root,part}=net;
  const cap=level??(outside?chain.length-1:0);
  const expected=level!==null;
  const current=trail(g,start,end,outside,cap);
  if(expected!==!!current.ranks.length)fail("The port relation failed a separate reachability check.");
  const lower=expected&&outside?trail(g,start,end,true,cap-1):undefined;
  if(lower?.ranks.length)fail("A nearer system already allows this return.");
  const excluded=expected?lower:current;
  const barrier=excluded?{cap:lower?cap-1:cap,states:excluded.states}:undefined;
  if(barrier&&!checkBarrier(g,start,end,outside,barrier.cap,barrier.states))
    fail("A wire escapes the exclusion set or reaches the claimed missing port.");
  let u=start+root.id;
  let excursions=0;
  let usesContext=false;
  const steps:Step[]=current.ranks.map(rank=>{
    const edge=net.edges.get(rank);
    if(!edge||edge.from!==u||!contains(chain[cap],edge.owner))fail("A witness wire left the selected boundary.");
    if(!contains(part,edge.owner))usesContext=true;
    const inner=contains(part,edge.from);
    u=edge.to;
    const stays=contains(part,u);
    if(!inner&&stays)excursions++;
    return {rank,from:edge.wire.source,to:edge.wire.target,kind:edge.wire.kind,
      phase:inner?(stays?"inside":"exit"):(stays?"return":"outside")};
  });
  if(expected&&(u!==end+root.id||outside!==usesContext))fail("The port walk has the wrong endpoint or boundary.");
  return {steps,excursions,limit:chain[cap].path,seen:current.seen,nearer:lower?.seen,barrier};
}
