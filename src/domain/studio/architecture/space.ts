import { z } from "zod";
import type { Levels } from "./joint";
import { fail, type Family } from "../format";

export const synthesisSchema=z.strictObject({
  // Fixed comparisons pin affordable ranks. Rank 0 is always the incumbent.
  ranks:z.array(z.string().regex(/^[1-9][0-9]{0,71}$/)).min(1).max(59).optional(),
  trials:z.number().int().min(2).max(60).default(20),
  seed:z.number().int().min(0).max(0xffffffff).default(33731),
  budget:z.number().int().min(0).max(32_000_000_000).optional(),
  priority:z.enum(["cost","risk","performance"]).default("cost")
});
export type Synthesis=z.output<typeof synthesisSchema>;
export type Proposal={
  choices:number[]; cost:number; changes:number; rank:string;
  method:"base"|"exact"|"single"|"common"|"sample"|"mutation"|"crossover";
  parents:number[];
};
export type Architecture=Proposal & {indices?:number[];risk?:number; shared?:number; instances?:number; checks?:number};

const compare=(x:number[],y:number[])=>{
  for(let i=0;i<x.length;i++) if(x[i]!==y[i]) return x[i]-y[i];
  return 0;
};

// Count and unrank without materializing the Cartesian product. Branch zero
// always retains the installed system. Prices are additive per placement,
// distinct from the shared-cause semantics of the reliability analysis.
export function placementSpace(family:Family,budget?:number,axes:Levels[]=[]) {
  const {slots,variants}=family;
  if(!slots.length) fail("Assign alternatives to at least one subsystem.");
  const fee=new Map(variants.map(v=>[v.id,v.cost]));
  const prices=slots.map(s=>[0,...s.options.map(id=>fee.get(id)??fail("Missing implementation "+id+"."))]);
  // Tune independent host parameters as extra dimensions, without
  // creating variants or allocating the Cartesian product.
  for(const axis of axes)prices.push(axis.values.map(()=>0));
  const maximum=[...prices.map(()=>0),0];
  let total=1n;
  for(let i=prices.length-1;i>=0;i--) {
    maximum[i]=Math.max(...prices[i])+maximum[i+1];
    total*=BigInt(prices[i].length);
  }
  const cap=Math.min(budget??maximum[0],maximum[0]);
  const cache=prices.map(()=>new Map<number,bigint>());
  let states=0;
  function count(i:number,left:number):bigint {
    if(left<0) return 0n;
    if(i===prices.length) return 1n;
    left=Math.min(left,maximum[i]);
    const prior=cache[i].get(left);
    if(prior!==undefined) return prior;
    if(++states>50_000) fail("Too many distinct remaining budgets. Use coarser cost units or split this design library.");
    let n=0n;
    for(const cost of prices[i]) n+=count(i+1,left-cost);
    cache[i].set(left,n);
    return n;
  }
  const affordable=count(0,cap);
  function decode(rank:bigint) {
    if(rank<0n || rank>=affordable) fail("Unknown design rank.");
    const out:number[]=[];
    let left=cap;
    for(const [i,row] of prices.entries()) for(const [j,cost] of row.entries()) {
      const n=count(i+1,left-cost);
      if(rank<n) {out.push(j);left-=cost;break;}
      rank-=n;
    }
    return out;
  }
  function describe(v:number[]) {
    if(v.length!==prices.length) fail("Choose one implementation per position.");
    let rank=0n, cost=0, changes=0;
    for(let i=0;i<prices.length;i++) {
      const row=prices[i];
      if(!Number.isInteger(v[i]) || v[i]<0 || v[i]>=row.length) fail("Unknown implementation choice.");
      for(let j=0;j<v[i];j++) rank+=count(i+1,cap-cost-row[j]);
      cost+=row[v[i]];
      if(cost>cap) return;
      if(v[i]) changes++;
    }
    return {choices:[...v],cost,changes,rank:rank.toString()};
  }
  return {prices,total,affordable,decode,describe,cap,states};
}

/** A seeded exploration of an archive of best designs by intervention
 * count and cost band. Only design scores are passed to observe(). A rank
 * fallback guarantees that retries never consume the evaluation budget. */
export function discovery(family:Family,spec:Synthesis,axes:Levels[]=[]) {
  const space=placementSpace(family,spec.budget,axes);
  const {prices,total,affordable,cap,describe,decode}=space;
  const ranks=spec.ranks;
  if(ranks){
    if(ranks.length+1!==spec.trials)fail("Count the installed design and each supplied rank exactly once.");
    let previous=0n;
    for(const text of ranks){
      if(!/^[1-9][0-9]{0,71}$/.test(text))fail("Give positive decimal ranks.");
      const rank=BigInt(text);
      if(rank<=previous||rank>=affordable)fail("Use increasing distinct ranks inside the affordable set.");
      previous=rank;
    }
  }
  const exhaustive=affordable<=BigInt(spec.trials);
  const count=exhaustive ? Number(affordable) : spec.trials;
  const proposals:Proposal[]=[], evaluated:number[][]=[];
  const archive=new Map<string,number>();
  const seen=new Set<string>();
  const zero=prices.map(()=>0);
  let seed=spec.seed;
  // Mulberry32 supplies reproducible simulation choices only.
  const draw=()=>{
    seed=(seed+0x6D2B79F5)>>>0;
    let x=Math.imul(seed^(seed>>>15),1|seed);
    x^=x+Math.imul(x^(x>>>7),61|x);
    return (x^(x>>>14))>>>0;
  };
  const index=(n:number)=>Math.floor((draw()/0x100000000)*n);
  function uniform() {
    const bits=affordable.toString(2).length;
    const mask=(1n<<BigInt(bits))-1n;
    for(let i=0;i<24;i++) {
      let v=0n;
      for(let j=0;j<bits;j+=32) v=(v<<32n)+BigInt(draw());
      if((v&mask)<affordable) return v&mask;
    }
    return 0n;
  }
  const starters:{v:number[];kind:"single"|"common"}[]=[];
  const singles=prices.flatMap((row,i)=>row.slice(1).map((cost,j)=>{
    const v=zero.slice();v[i]=j+1;return {v,cost};
  })).sort((a,b)=>a.cost-b.cost);
  if(singles.length) starters.push({v:singles[0].v,kind:"single"});
  for(const m of family.variants) {
    let left=cap;
    const v=family.slots.map(s=>{
      const k=s.options.indexOf(m.id);
      if(k<0 || m.cost>left) return 0;
      left-=m.cost;
      return k+1;
    });
    if(v.some(Boolean)) starters.push({v:[...v,...axes.map(()=>0)],kind:"common"});
  }
  for(const {v} of singles.slice(1)) starters.push({v,kind:"single"});
  function offer(v:number[],method:Proposal["method"],parents:number[]=[]):Proposal|undefined {
    const details=describe(v);
    if(!details || seen.has(details.rank)) return;
    const row={...details,method,parents};
    seen.add(details.rank);
    proposals.push(row);
    return row;
  }
  let remaining=0n;
  function propose():Proposal {
    const n=evaluated.length;
    if(n!==proposals.length || n>=count) fail("Finish the current design before asking for another.");
    if(n===0) return offer(zero,"base")!;
    if(exhaustive) return offer(decode(BigInt(n)),"exact")!;
    if(ranks)return offer(decode(BigInt(ranks[n-1])),"sample")!;
    if(n<=Math.max(2,Math.floor(count/4))) while(starters.length) {
      const row=starters.shift()!, next=offer(row.v,row.kind);
      if(next) return next;
    }
    const parents=[...archive.values()];
    for(let k=0;k<16;k++) {
      if(n%4===0 || k>7 || !parents.length) {
        const candidate=offer(decode(uniform()),"sample");
        if(candidate) return candidate;
        continue;
      }
      const a=parents[index(parents.length)],b=parents[index(parents.length)];
      const x=proposals[a].choices,y=proposals[b].choices;
      const cross=a!==b && (n+k)%3===0;
      const v=cross ? x.map((j,i)=>index(2)?j:y[i]) : x.slice();
      if(!cross || k>2) {
        const i=index(prices.length),width=prices[i].length;
        v[i]=(v[i]+1+index(width-1))%width;
      }
      const next=offer(v,cross?"crossover":"mutation",cross?[a,b]:[a]);
      if(next) return next;
    }
    while(seen.has(String(remaining))) remaining++;
    return offer(decode(remaining),"sample")!;
  }
  function observe(id:number,score:number[]) {
    if(id!==evaluated.length || id!==proposals.length-1 || !score.length || score.some(x=>!Number.isFinite(x)))
      fail("Invalid design score or evaluation order.");
    const {changes,cost}=proposals[id];
    const cell=changes+"/"+Math.min(7,Math.floor(cost*8/Math.max(1,cap)));
    const current=archive.get(cell);
    if(current===undefined || compare(score,evaluated[current])<0) archive.set(cell,id);
    evaluated.push([...score]);
  }
  function summary() {
    return {total:String(total),affordable:String(affordable),complete:affordable===BigInt(evaluated.length),
      evaluated:evaluated.length,archive:[...archive.values()],budget:cap};
  }
  return {propose,observe,count,summary};
}
