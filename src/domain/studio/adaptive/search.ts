import type {Assembly} from "../assemble";
import {fail} from "../format";
import type {Limits} from "../invariance/model";
import type {Q} from "../invariance/fraction";
import {children,format,limitsIn,maximum,prepare,trueRange,type Band,type Cell,type RangePair,type Split,type Study} from "./partition";

type Vertex={key:string;bands:Band[];cell:Cell;forks:Split[]};
type Choice={leaves:number;fork?:Split};
type Test={i:number;k:number;cost:number};
export type Node={
  id:string;cost:number;cell:Cell;bands:Band[];ranges:RangePair[];
  test?:Test;
};
export type Obstacle={reason:"depth"|"thresholds";bands:Band[];cell:Cell;ranges:RangePair[]};

// First minimize worst acquisition cost. In a second pass let BOTH
// children spend the whole remaining budget. A locally cheaper subtree
// can have more leaves without improving the maximum at its parent.
export function optimize(study:Study){
  const {sensors,bands,design,model,setting,horizon,tolerance}=study;
  const vertices=new Map<string,Vertex>();
  const costs=new Map<string,number>();
  const policies=new Map<string,Choice>();
  let visits=0;
  const tick=()=>{
    if(++visits>maximum.visits)fail("Search incomplete. Try a smaller depth or fewer thresholds.");
  };
  const ranges=(b:Band[])=>sensors.map((s,i)=>trueRange(s,b[i]));
  const vertex=(b:Band[])=>{
    const key=b.map(([l,h])=>l+":"+h).join(",");
    const cached=vertices.get(key);
    if(cached)return cached;
    if(vertices.size>=maximum.states)fail("Search incomplete. Reduce the number of measured inputs.");
    const cell=limitsIn(study,b);
    const v={key,bands:b,cell,forks:cell.possible?[]:children(sensors,b)};
    vertices.set(key,v);
    return v;
  };
  let obstruction:Obstacle|undefined;
  const cost=(v:Vertex,d:number):number=>{
    tick();
    if(v.cell.possible)return 0;
    const id=v.key+"/"+d;
    const cached=costs.get(id);
    if(cached!==undefined)return cached;
    let least=Infinity;
    if(!d||!v.forks.length){
      obstruction??={reason:!v.forks.length?"thresholds":"depth",bands:v.bands,ranges:ranges(v.bands),cell:v.cell};
    }else for(const f of v.forks){
      if(f.cost>=least)continue;
      const l=cost(vertex(f.left),d-1);
      if(f.cost+l>=least)continue;
      const r=cost(vertex(f.right),d-1);
      least=Math.min(least,f.cost+Math.max(l,r));
    }
    costs.set(id,least);
    return least;
  };
  const pick=(v:Vertex,d:number,budget:number):Choice=>{
    tick();
    if(v.cell.possible)return {leaves:1};
    const id=v.key+"/"+d+"/"+budget;
    const found=policies.get(id);
    if(found)return found;
    let best:Choice={leaves:Infinity};
    if(d>0)for(const fork of v.forks){
      const remaining=budget-fork.cost;
      if(remaining<0)continue;
      const l=vertex(fork.left);
      if(cost(l,d-1)>remaining)continue;
      const r=vertex(fork.right);
      if(cost(r,d-1)>remaining)continue;
      const leaves=pick(l,d-1,remaining).leaves+pick(r,d-1,remaining).leaves;
      if(leaves<best.leaves)best={fork,leaves};
      if(best.leaves===2)break;
    }
    policies.set(id,best);
    return best;
  };
  const root=vertex(bands);
  const worst=cost(root,design.depth);
  const possible=Number.isFinite(worst);
  const nodes:Node[]=[];
  let depth=0,leaves=0,margin:Q|undefined;
  const emit=(v:Vertex,id:string,budget:number)=>{
    const {fork}=pick(v,design.depth-id.length+1,budget);
    const {bands,cell}=v;
    const item:Node={id,cost:worst-budget,cell,bands,ranges:ranges(bands)};
    nodes.push(item);
    if(fork){
      const {i,k,cost}=fork;
      item.test={i,k,cost};
      emit(vertex(fork.left),id+"0",budget-cost);
      emit(vertex(fork.right),id+"1",budget-cost);
    }else{
      if(!cell.possible)fail("Policy reconstruction failed. No decision is available.");
      depth=Math.max(depth,id.length-1);
      leaves++;
      const extra=cell.room.minus(tolerance);
      if(!margin||margin.cmp(extra)>0)margin=extra;
    }
  };
  if(possible)emit(root,"r",worst);
  return {format,status:!possible?"unresolved" as const:root.cell.possible?"fixed" as const:"adaptive" as const,
    nodes,sensors,design,setting,horizon,tolerance,timeUnit:model.timeUnit,fixed:root.cell,
    depth,leaves,cost:possible?worst:undefined,margin,obstruction:possible?undefined:obstruction,
    work:{boxes:vertices.size,visits,corners:model.w.corners,operations:model.w.used},
    external_action_authorized:false as const};
}

export function synthesize(a:Assembly,input?:unknown,spec?:Limits){
  return optimize(prepare(a,input,spec));
}
export type Policy=ReturnType<typeof synthesize>;
