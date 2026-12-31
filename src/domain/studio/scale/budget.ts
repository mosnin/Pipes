import {fail,MAX_QUANTITY} from "../format";
import type {Table} from "./fold";
import type {Plan} from "./plan";

type Point={limits:number[];fit:bigint;cost:number};

/** Every capacity above the current limit can be lowered to an attained
 * demand without losing any admitted assignment. Positive prices make this
 * a complete finite search. Keep one witness for every strict gain. */
export function invest(t:Table,p:Plan){
  const {pools,request:{prices,budget}}=p;
  const current=pools.map(r=>r.limit);
  if(budget===undefined)return;
  const ceiling=budget;
  const price=pools.map(r=>prices?.[r.id]??1);
  const rows=[...t.buckets.values()];
  const options=current.map((c,i)=>{
    const max=Math.min(MAX_QUANTITY,c+Math.floor(budget/price[i]));
    return [...new Set([c,...rows.map(r=>r.values[i]).filter(v=>v>c&&v<=max)])].sort((a,b)=>a-b);
  });
  const points=new Map<number,Point>();
  const values=current.slice();
  let work=0,enumerated=0;
  function visit(i:number,cost:number){
    if(++work>8_000_000)fail("The budget search is too large. Reduce the budget or use specified limits.");
    if(i<values.length){
      for(const x of options[i]){
        const next=cost+(x-current[i])*price[i];
        if(next>ceiling)break;
        values[i]=x;
        visit(i+1,next);
      }
      return;
    }
    ++enumerated;
    work+=rows.length*values.length;
    if(work>8_000_000||enumerated>65000)fail("The budget search is too large. Reduce the budget or use specified limits.");
    let fit=0n;
    for(const r of rows)if(r.values.every((x,j)=>x<=values[j]))fit+=r.n;
    const prior=points.get(cost);
    if(!prior||prior.fit<fit)points.set(cost,{limits:values.slice(),fit,cost});
  }
  visit(0,0);
  let best=-1n;
  const frontier=[];
  for(const v of [...points.values()].sort((a,b)=>a.cost-b.cost)){
    if(v.fit<=best)continue;
    best=v.fit;
    frontier.push({...v,fit:String(v.fit)});
  }
  return {budget,price,enumerated,frontier,selected:frontier[frontier.length-1]};
}
