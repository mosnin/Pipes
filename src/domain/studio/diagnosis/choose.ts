import {fail} from "../format";

// A station is the unit of failure. Several tests on one station can
// distinguish different pairs, but they cannot outvote a faulty station.
export type Measure={station:string;cost:number};
export type Pair={a:number;b:number;separate:number;maybe:number};
export type Pick={set:number;cost:number;pairs:number;credits:number;minimum:number;size:number};
export type Sheet=ReturnType<typeof optimize>;
export const bit=(i:number)=>1<<i;
export const indices=(set:number)=>Array.from({length:16},(_,i)=>i).filter(i=>set&bit(i));
const count=(x:number)=>{
  let n=0;
  while(x){n++;x&=x-1;}
  return n;
};
export function stations(tests:Measure[]){
  const names=[...new Set(tests.map(t=>t.station))];
  const active=(set:number)=>names.filter((_,i)=>set&bit(i));
  const station=tests.map(t=>bit(names.indexOf(t.station)));
  const byStation=names.map(id=>tests.reduce((r,t,i)=>id===t.station?r|bit(i):r,0));
  const occupied=(set:number)=>byStation.reduce((acc,g,i)=>acc|((set&g)?bit(i):0),0);
  return {names,active,station,byStation,occupied};
}
function better(v:Pick,w?:Pick){
  return !w||v.pairs>w.pairs||v.pairs===w.pairs&&(
    v.credits>w.credits||v.credits===w.credits&&(
      v.cost<w.cost||v.cost===w.cost&&(v.size<w.size||v.size===w.size&&v.set<w.set)));
}

// Enumerate every permitted subset once. The union of station sets is
// counted over the subset of tests separating a given pair. Prefix costs
// include one setup fee per represented station.
export function optimize(tests:Measure[],fees:Record<string,number>,pairs:Pair[],need:number,budget:number){
  if(!pairs.length||!tests.length||tests.length>16||need<1)fail("Supply tests and at least two groups of designs.");
  const group=stations(tests);
  const n=bit(tests.length), used=new Uint16Array(n);
  const sizes=new Uint8Array(n), prices=new Float64Array(n), hits=new Uint8Array(n);
  const frontier=new Map<number,Pick>();
  const tally=(mask:number,set:number)=>hits[set&mask];
  let lower:Pick|undefined,all:Pick|undefined,affordable:Pick|undefined;
  const limit=prices.length;
  let tried=0;
  for(let set=0;set<limit;set++){
    if(set){
      const i=31-Math.clz32(set&-set);
      const rest=set&(set-1);
      used[set]=used[rest]|group.station[i];
      prices[set]=prices[rest]+tests[i].cost+
        (used[rest]===used[set]?0:fees[tests[i].station]??0);
      hits[set]=count(used[set]);
      sizes[set]=1+sizes[rest];
    }
    const cost=prices[set];
    let complete=0,credits=0,minimum=tests.length,possible=true;
    for(const p of pairs){
      const d=tally(p.separate,set);
      minimum=Math.min(minimum,d);
      if(d>=need)complete++;
      else if(tally(p.maybe,set)<need)possible=false;
      credits+=Math.min(need,d);
    }
    const v={set,cost,pairs:complete,credits,minimum,size:sizes[set]};
    if(possible&&(!lower||cost<lower.cost||cost===lower.cost&&(v.size<lower.size||v.size===lower.size&&set<lower.set)))lower=v;
    if(better(v,all))all=v;
    if(cost<=budget){
      tried++;
      if(better(v,affordable))affordable=v;
    }
    const best=frontier.get(complete);
    if(!best||cost<best.cost||cost===best.cost&&better(v,best))frontier.set(complete,v);
  }
  const full=all!.pairs===pairs.length?all!:undefined;
  const status=affordable!.pairs===pairs.length?"ready":
    !lower?"impossible":lower.cost>budget?"over budget":"unresolved";
  const rows=pairs.map(p=>({
    ...p,seen:group.occupied(p.separate&affordable!.set),
    bound:group.occupied(p.maybe&affordable!.set),
    available:group.occupied(p.separate),
    maximum:group.occupied(p.maybe)
  }));
  // Keep the cheapest point for each achievable number of complete
  // pairs. A point dominated in both price and coverage is unnecessary.
  const curve=[...frontier.values()].filter(v=>![...frontier.values()].some(
    q=>q.cost<=v.cost&&q.pairs>v.pairs)).sort((a,b)=>a.cost-b.cost);
  return {names:group.names,rows,choice:affordable!,full,lower,status,
    exact:!!full&&full.cost===lower?.cost,curve,tried,subsets:n,need} as const;
}
