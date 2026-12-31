import {fail} from "../format";

/** Exact minimum-weight hitting set on the unresolved counterexamples.
 * Secondary order is number of channels, then the earliest sorted path.
 * A budget failure is explicit. A partial set is never a checked answer. */
export type Effort={calls:number;states:number;branches:number;visits:number};
export class Limit extends Error {}
export type SetCost={cost:number;size:number;mask:bigint};
export type Rule={mask:bigint;fit:bigint};

function earlier(a:SetCost,b:SetCost){
  if(a.cost!==b.cost)return a.cost<b.cost;
  if(a.size!==b.size)return a.size<b.size;
  const diff=a.mask^b.mask;
  return !!(a.mask&(diff&-diff));
}

export function minimum(rules:Rule[],costs:number[],work:Effort){
  const bits=costs.map((_,i)=>1n<<BigInt(i));
  const keys=rules.map((_,i)=>1n<<BigInt(i));
  const covers=bits.map(bit=>rules.reduce((v,r,i)=>r.mask&bit?v|keys[i]:v,0n));
  // Branch on the shortest unsatisfied clause. Each recursive call removes
  // every clause hit by the chosen signal, so the memo key is sufficient.
  const order=rules.map(({mask},i)=>({key:keys[i],moves:bits.flatMap((bit,j)=>mask&bit?[j]:[])}))
    .sort((a,b)=>a.moves.length-b.moves.length);
  const cache=new Map<bigint,SetCost>();
  function search(rest:bigint):SetCost{
    if(!rest)return {mask:0n,cost:0,size:0};
    const known=cache.get(rest);
    if(known)return known;
    if(++work.states>65000)throw new Limit();
    const clause=order.find(v=>rest&v.key);
    if(!clause?.moves.length)fail("Missing distinguishing readings.");
    let best:SetCost|undefined;
    for(const i of clause.moves){
      if(++work.branches>240000)throw new Limit();
      const next=search(rest&~covers[i]);
      const option={mask:next.mask|bits[i],size:next.size+1,cost:next.cost+costs[i]};
      if(!best||earlier(option,best))best=option;
    }
    if(!best)fail("Incomplete measurement plan.");
    cache.set(rest,best);
    return best;
  }
  return search((1n<<BigInt(rules.length))-1n);
}
