import {fail} from "../format";
import {decimal} from "../invariance/fraction";
import {unit} from "../switching/interval";
import type {Study} from "./model";
import type {Pick} from "./choose";

// Check the search without the mask recurrence. Visit every subset as a
// sequence of take / leave choices, maintaining one counter per station
// and pair. Distances use the endpoints of the two expanded intervals.
export function verifyOptimum(r:Study){
  const {tests,designs,faulty,missing,budget,fees}=r.plan;
  const need=2*faulty+missing+1;
  const names=[...new Set(tests.map(t=>t.station))];
  const proved:number[][]=tests.map(()=>[]),possible:number[][]=tests.map(()=>[]);
  let pairs=0;
  for(let a=0;a<designs.length;a++)for(let b=a+1;b<designs.length;b++){
    if(designs[a].group===designs[b].group)continue;
    for(const [k,t]of tests.entries()){
      const x=r.predictions[a][k],y=r.predictions[b][k],e=decimal(t.tolerance);
      const left=(v:string)=>BigInt(v)*e.d-unit*e.n,right=(v:string)=>BigInt(v)*e.d+unit*e.n;
      if(right(x.hi)<left(y.lo)||right(y.hi)<left(x.lo))proved[k].push(pairs);
      if(right(x.lo)<left(y.hi)||right(y.lo)<left(x.hi))possible[k].push(pairs);
    }
    pairs++;
  }
  type Tally={by:Uint8Array[];sum:Uint8Array};
  function create():Tally{return {by:names.map(()=>new Uint8Array(pairs)),sum:new Uint8Array(pairs)};}
  const yes=create(),may=create();
  function change(stat:Tally,station:number,keys:number[],add:boolean){
    for(const k of keys){
      const row=stat.by[station];
      if(add){if(row[k]++===0)stat.sum[k]++;}
      else if(--row[k]===0)stat.sum[k]--;
    }
  }
  const use=new Uint8Array(names.length);
  const prices=new Array<number>(pairs+1).fill(Infinity);
  const selected=tests.map(t=>names.indexOf(t.station));
  let best:Pick|undefined,low=Infinity,seen=0;
  function walk(end:number,set:number,size:number,cost:number){
    if(end){
      const k=end-1,test=tests[k],j=selected[k];
      walk(k,set,size,cost);
      const fee=use[j]++?0:fees[test.station]??0;
      change(yes,j,proved[k],true);
      change(may,j,possible[k],true);
      walk(k,set+2**k,size+1,cost+test.cost+fee);
      change(yes,j,proved[k],false);
      change(may,j,possible[k],false);
      use[j]--;
      return;
    }
    let hits=0,credit=0,minimum=tests.length,feasible=true;
    for(let j=0;j<pairs;j++){
      if(may.sum[j]<need)feasible=false;
      minimum=Math.min(minimum,yes.sum[j]);
      if(yes.sum[j]>=need)hits++;
      credit+=Math.min(need,yes.sum[j]);
    }
    if(feasible)low=Math.min(low,cost);
    prices[hits]=Math.min(prices[hits],cost);
    if(cost>budget)return;
    seen++;
    // This traversal visits numerical subsets in increasing order.
    if(!best||hits>best.pairs||hits===best.pairs&&(credit>best.credits||
       credit===best.credits&&(cost<best.cost||cost===best.cost&&size<best.size)))
      best={set,size,cost,minimum,pairs:hits,credits:credit};
  }
  walk(tests.length,0,0,0);
  const {choice,lower,full,curve,tried}=r.study;
  const frontier=prices.flatMap((c,i)=>c<Infinity&&prices.slice(i+1).every(x=>x>c)?[i]:[]);
  if(!best||best.set!==choice.set||best.cost!==choice.cost||best.minimum!==choice.minimum||
    best.credits!==choice.credits||best.pairs!==choice.pairs||best.size!==choice.size||tried!==seen||
    (lower?.cost??Infinity)!==low||(full?.cost??Infinity)!==prices[pairs]||
    frontier.length!==curve.length||frontier.some((p,i)=>curve[i].pairs!==p||curve[i].cost!==prices[p]))
    fail("The independent check disagrees with the experiment search.");
}
