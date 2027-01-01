import {fail} from "../format";

// A source can either serve one selected input or broadcast to all of
// them. This is a local wiring rule, not a limit on unrelated endpoints.
export const MAX_PORTS=12;
export type Shortage={targets:number[];sources:number[];missing:number};

function indices(mask:number,n:number){
  const result:number[]=[];
  for(let k=0;k<n;k++)if(mask&(1<<k))result.push(k);
  return result;
}

/** A smallest Hall witness. A set touching a broadcast source cannot
 * witness a shortage because it has unbounded capacity in this problem. */
function shortage(masks:number[],size:number,broadcast:number){
  let best:Shortage|undefined;
  for(let selection=1;selection<(1<<masks.length);selection++){
    const targets=indices(selection,masks.length);
    if(best&&targets.length>=best.targets.length)continue;
    const union=targets.reduce((n,i)=>n|masks[i],0);
    if(union&broadcast)continue;
    const sources=indices(union,size);
    if(sources.length<targets.length)best={targets,sources,missing:targets.length-sources.length};
  }
  return best??fail("No shortage witness. Recheck the connection rules.");
}

/** Count legal labelled assignments and compute support for every arc.
 * Each suffix state keeps only one-use sources consumed by its prefix.
 * There are at most 13*4096 states and 12^12 layouts, exact in Number. */
export function space(matrix:boolean[][],broadcast:boolean[]){
  const n=broadcast.length,m=matrix.length;
  if(!m||!n||Math.max(m,n)>MAX_PORTS||matrix.some(r=>r.length!==n))fail("Use 1 to 12 outputs and 1 to 12 inputs.");
  const bits=(r:boolean[])=>r.reduce((v,on,j)=>on?v|(1<<j):v,0);
  const unlimited=bits(broadcast),masks=matrix.map(bits);
  const memo=Array.from({length:m},()=>new Map<number,number>());
  const next=(used:number,j:number)=>used|((1<<j)&~unlimited);
  const open=(i:number,j:number,used:number)=>!!((masks[i]&~used)&(1<<j));
  function count(i:number,used:number):number{
    if(i===m)return 1;
    const prev=memo[i].get(used);
    if(prev!==undefined)return prev;
    let total=0;
    for(let j=0;j<n;j++)if(open(i,j,used))total+=count(i+1,next(used,j));
    memo[i].set(used,total);
    return total;
  }
  const total=count(0,0);
  const support=matrix.map(row=>row.map(()=>0));
  let prefixes=new Map([[0,1]]);
  for(let i=0;i<m;i++){
    const more=new Map<number,number>();
    for(const [used,ways] of prefixes)for(let j=0;j<n;j++)if(open(i,j,used)){
      const mask=next(used,j),tails=count(i+1,mask);
      if(!tails)continue;
      support[i][j]+=ways*tails;
      more.set(mask,(more.get(mask)??0)+ways);
    }
    if(support[i].reduce((a,b)=>a+b,0)!==total)fail("Connection counts do not cover the search space.");
    prefixes=more;
  }
  // Ranks are zero based in the API. Every input names exactly one output.
  function layout(rank:number){
    if(!Number.isSafeInteger(rank)||rank<0||rank>=total)fail("Choose a connection rank inside the search space.");
    let used=0,remain=rank;
    const assignment:number[]=[];
    for(let i=0;i<m;i++){
      for(let j=0;j<n;j++)if(open(i,j,used)){
        const mask=next(used,j),size=count(i+1,mask);
        if(remain<size){assignment.push(j);used=mask;break;}
        remain-=size;
      }
    }
    if(assignment.length!==m||remain!==0)fail("No complete layout at this rank.");
    return assignment;
  }
  function rank(assignment:number[]){
    if(assignment.length!==m)fail("Connect every selected input.");
    let used=0,result=0;
    for(const [i,target] of assignment.entries()){
      if(!Number.isInteger(target)||target<0||target>=n||!open(i,target,used))fail("Check the source for input "+(i+1)+".");
      for(let j=0;j<target;j++)if(open(i,j,used))result+=count(i+1,next(used,j));
      used=next(used,target);
    }
    return result;
  }
  return {total,support,layout,rank,shortage:total?null:shortage(masks,n,unlimited)};
}
