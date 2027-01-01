/** Exact finite experiment planning with bounded uncertainty.
 *
 * Each bit is a possible system. A measurement returns a real number
 * inside its closed interval for the true system. Within those bounds
 * nature may choose any reading, including shared endpoints. No priors,
 * rounding of outcomes, independence or repeated-sample gain are assumed.
 *
 * A decision is possible iff at least one action is valid for every
 * remaining system. Matching every pair separately is insufficient.
 */
export type Band={low:number;high:number};
export type Probe={cost:number; bands:(Band|null)[]};
export type Matrix={actions:number[]; probes:Probe[]};
export type Cell=Band & {closedLow:boolean;closedHigh:boolean;remaining:number};
export type Move={probe:number;cost:number;worst?:number;steps?:number;reason?:"blocked"|"overlap"|"unresolved"};
export type Node={remaining:number;actions:number;cost?:number;steps?:number;probe?:number};
export type Bundle={cost:number;probes:number[]};
export type Conflict={states:number;actions:number[]; reasons:({probe:number;blocked:number}|{probe:number;low:number;high:number})[]};

export const bits=(n:number)=>{
  const indices:number[]=[];
  while(n) {const one=n&-n;indices.push(31-Math.clz32(one));n^=one;}
  return indices;
};
const all=(n:number)=>(1<<n)-1;
export const includes=(mask:number,i:number)=>!!(mask&(1<<i));

/** Sweep endpoints directly. Computing a midpoint between adjacent
 * floating-point numbers can accidentally test the endpoint itself. */
export function partition(test:Probe):Cell[] {
  const ends=new Map<number,{enter:number;leave:number}>();
  function event(value:number) {
    let row=ends.get(value);
    if(!row) {row={enter:0,leave:0};ends.set(value,row);}
    return row;
  }
  test.bands.forEach((b,i)=>{
    if(!b)return;
    event(b.low).enter|=1<<i;
    event(b.high).leave|=1<<i;
  });
  const cells:Cell[]=[];
  let previous=0,mask=0;
  for(const [value,{enter,leave}] of [...ends].sort(([a],[b])=>a-b)) {
    if(mask) cells.push({low:previous,high:value,closedLow:false,closedHigh:false,remaining:mask});
    mask|=enter;
    cells.push({low:value,high:value,closedLow:true,closedHigh:true,remaining:mask});
    mask&=~leave;
    previous=value;
  }
  return cells;
}

function restrict(state:number,cells:Cell[]) {
  const list:Cell[]=[];
  for(const cell of cells) {
    const remaining=state & cell.remaining;
    if(!remaining) continue;
    const last=list.at(-1);
    if(last?.remaining===remaining && last.high===cell.low && (last.closedHigh||cell.closedLow)) {
      last.high=cell.high;last.closedHigh=cell.closedHigh;
    } else list.push({...cell,remaining});
  }
  return list;
}

export function planner({actions,probes}:Matrix) {
  if(!actions.length || actions.length>12 || probes.length>12 ||
     actions.some(x=>!Number.isInteger(x)||x<0||x>all(12)) ||
     probes.some(t=>t.bands.length!==actions.length || !Number.isInteger(t.cost) || t.cost<1 || t.cost>1_000_000 ||
       t.bands.some(b=>b!==null && (!Number.isFinite(b.low)||!Number.isFinite(b.high)||b.low>b.high))))
    throw Error("Expected a bounded decision table with valid costs and closed intervals.");
  const initial=all(actions.length);
  const shared=new Uint16Array(initial+1);
  shared[0]=all(12);
  for(let m=1;m<=initial;m++) shared[m]=shared[m&(m-1)]&actions[31-Math.clz32(m&-m)];
  const partitions=probes.map(partition);
  const allowed=probes.map(t=>t.bands.reduce((m,b,i)=>b?m|(1<<i):m,0));
  const outcomes=partitions.map(list=>[...new Set(list.map(x=>x.remaining))]);
  const split=(state:number,i:number)=>restrict(state,partitions[i]);
  const memo=new Map<number,Node>();
  const costs=(state:number)=>probes.map(({cost},probe):Move=>{
    const move={probe,cost};
    if(state & ~allowed[probe]) return {...move,reason:"blocked"};
    const next=outcomes[probe];
    if(next.some(m=>(m&state)===state))return {...move,reason:"overlap"};
    let worst=0,steps=0;
    for(const m of next){
      const child=m&state;
      if(!child)continue;
      const future=solve(child);
      if(future.cost===undefined)return {...move,reason:"unresolved"};
      worst=Math.max(worst,future.cost);
      steps=Math.max(steps,future.steps!);
    }
    return {...move,worst:worst+cost,steps:1+steps};
  });
  // An overlapping outcome preserving the whole state cannot improve a
  // worst-case guarantee. Every other move strictly reduces the state.
  // A used test can no longer split its survivors. No history bitset is
  // needed, so the recurrence has at most 2^12 - 1 nonempty states.
  function solve(remaining:number):Node {
    if(!Number.isInteger(remaining)||remaining<=0||remaining>initial)throw Error("Choose a nonempty set of models.");
    const cached=memo.get(remaining);
    if(cached)return cached;
    const actions=shared[remaining];
    const result:Node={remaining,actions};
    if(actions)Object.assign(result,{cost:0,steps:0});
    else {
      for(const move of costs(remaining)){
        if(move.worst===undefined || (result.cost!==undefined &&
          (move.worst>result.cost || (move.worst===result.cost && move.steps!>=result.steps!)))) continue;
        Object.assign(result,{cost:move.worst,steps:move.steps,probe:move.probe});
      }
    }
    memo.set(remaining,result);
    return result;
  }

  /** Non-adaptive benchmark. A fixed set must be usable in every remaining
   * world and separate every subset without a common action. A subset can
   * survive all measurements exactly when every selected interval family
   * has a nonempty intersection on it. Precompute losing panels by subset
   * closure instead of enumerating products of continuous measurements. */
  function fixed(state:number=initial):Bundle|undefined {
    if(shared[state])return {cost:0,probes:[]};
    const permitted=allowed.reduce((m,v,i)=>(v&state)===state?m|(1<<i):m,0);
    const lose=new Uint8Array(1<<probes.length);
    for(let sub=state;sub;sub=(sub-1)&state) {
      if(shared[sub])continue;
      let fails=0;
      for(const i of bits(permitted)) if(outcomes[i].some(m=>(m&sub)===sub))fails|=1<<i;
      if(fails===permitted)return;
      lose[fails]=1;
    }
    for(let m=permitted;m;m=(m-1)&permitted)if(lose[m])for(const i of bits(m))lose[m^(1<<i)]=1;
    let best:Bundle|undefined;
    for(let m=1;m<=permitted;m++) {
      if((m&~permitted) || lose[m])continue;
      const ids=bits(m);
      const cost=ids.reduce((v,i)=>v+probes[i].cost,0);
      if(!best || cost<best.cost || cost===best.cost && ids.length<best.probes.length)best={cost,probes:ids};
    }
    return best;
  }

  // Shrink until each single deletion allows a plan. Feasibility is
  // monotone under removal of alternatives. At a minimal conflict every
  // test is either forbidden somewhere or has a shared possible reading.
  function conflict(state:number):Conflict|undefined {
    if(solve(state).cost!==undefined)return;
    let states=state;
    for(const i of bits(state)){
      const sub=states^(1<<i);
      if(sub && solve(sub).cost===undefined)states=sub;
    }
    const remaining=bits(states);
    return {states,actions:remaining.map(i=>actions[i]),reasons:probes.map(({bands},probe)=>{
      const blocked=states&~allowed[probe];
      if(blocked)return {probe,blocked};
      const low=Math.max(...remaining.map(i=>bands[i]!.low)),high=Math.min(...remaining.map(i=>bands[i]!.high));
      if(low>high)throw Error("Could not reproduce a shared outcome.");
      return {probe,low,high};
    })};
  }

  function observe(state:number,probe:number,value:number) {
    if(!Number.isSafeInteger(probe)||probe<0||probe>=probes.length||!Number.isFinite(value))throw Error("Enter a finite reading for an available test.");
    if(state&~allowed[probe])throw Error("The test did not pass all model checks.");
    return probes[probe].bands.reduce((mask,b,i)=>b && b.low<=value && value<=b.high?mask|(state&(1<<i)):mask,0);
  }
  return {initial,solve,costs,fixed,split,conflict,observe};
}
