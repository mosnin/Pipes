import {causalLinks,loopPolarity,type CausalLink} from "@/domain/dynamics/loops";
import {inferPolarities} from "@/domain/dynamics/dominance";
import {flatten} from "@/domain/dynamics/flatten";
import {evaluate} from "../evaluate";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {prepare,type Request} from "./compile";

/** Return one shortest closed walk through each chosen link. All
 * continuations have equal cost. A second minimum is flagged rather
 * than enumerated. Cycle identity is invariant under rotation. */
export function returns(edges:CausalLink[],added:string[]){
  const byId=new Map(edges.map(e=>[e.id,e]));
  const from=new Map<string,CausalLink[]>();
  for(const e of edges){
    const next=from.get(e.from)??[];
    next.push(e);from.set(e.from,next);
  }
  const groups=new Map<string,{edges:CausalLink[];inputs:number[];ties:number[]}>();
  const open:number[]=[];
  for(const [input,id] of added.entries()){
    const seed=byId.get(id)??fail("A proposed signal does not appear in the flattened model.");
    const nodes=[seed.to];
    const prev=new Map<string,CausalLink>();
    const depth=new Map([[seed.to,0]]),ties=new Set<string>();
    for(let i=0;i<nodes.length;i++){
      const u=nodes[i];
      if(u===seed.from)break;
      const level=depth.get(u)!+1;
      for(const e of from.get(u)??[]){
        if(!depth.has(e.to)){
          depth.set(e.to,level);
          nodes.push(e.to);
          prev.set(e.to,e);
          if(ties.has(u))ties.add(e.to);
        }else if(depth.get(e.to)===level)ties.add(e.to);
      }
    }
    if(!depth.has(seed.from)){open.push(input);continue;}
    let node=seed.from;
    const path:CausalLink[]=[];
    while(node!==seed.to){
      const e=prev.get(node)!;
      path.push(e);node=e.from;
    }
    const cycle=[seed,...path.reverse()];
    // A shortest circuit is simple, so its edge set determines its order.
    const key=JSON.stringify(cycle.map(e=>e.id).sort());
    const row=groups.get(key)??{edges:cycle,inputs:[],ties:[]};
    row.inputs.push(input);
    if(ties.has(seed.from))row.ties.push(input);
    groups.set(key,row);
  }
  const cycles=Array.from(groups.values(),cycle=>({...cycle,
    sign:loopPolarity(cycle.edges.map(e=>e.polarity)),
    delayed:cycle.edges.some(e=>e.delayed)}));
  return {cycles,open};
}
export type Circuits=ReturnType<typeof returns>;

export function circuits(a:Assembly,q:Request,rank:number):Circuits{
  const plan=prepare(a,q);
  const layout=plan.matches.layout(rank);
  const model=plan.build(rank);
  const local=model.scopes.get(q.scope)??fail("Check the selected subsystem.");
  const wires=layout.map((j,i)=>{
    const edge=local.wires.find(w=>!w.implicit&&w.from===q.sources[j]&&w.to===q.targets[i]);
    return edge?.id??fail("Could not resolve a selected wire.");
  });
  const graph=model.root.graph;
  const run=evaluate(model,{}).run;
  const signs=inferPolarities(graph,run);
  return returns(causalLinks(flatten(graph).graph,signs),wires);
}
