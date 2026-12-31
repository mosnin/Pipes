import {fail,join} from "../format";
import {digits,none,plus,type Count,type Table} from "./fold";
import type {Plan} from "./plan";
import type {Tape} from "./tape";
import {panel} from "./panel";

export type Target="held"|"local"|"unknown"|"miss";
const names=["fit","held","local","unknown"] as const;
type Result=typeof names[number];
type Values=Record<Result,Count>;
const blank=():Values=>({fit:none(),held:none(),local:none(),unknown:none()});
function combine(items:Values[]){
  const v=blank();
  for(const row of items)for(const k of names)v[k]=plus(v[k],row[k]);
  return v;
}
function goal(v:Values,target:Target){
  return target==="miss"?plus(v.local,v.held):v[target];
}
function record(v:Values){
  return {fit:digits(v.fit),held:digits(v.held),local:digits(v.local),unknown:digits(v.unknown)};
}
function assertTable(v:Values,r:Values){
  for(const k of names)if(v[k].n!==r[k].n||v[k].first!==r[k].first)
    fail("Load counts or first cases do not reconstruct the whole system.");
}

type Interval={low:number;high:number};
const compatible=(a:Interval,b:Interval)=>a.low<=b.high&&b.low<=a.high;

/** One representative for every distinct set of compatible load cases.
 * Include closed endpoints, even when a pair meets at a single reading.
 * Prefer nominal values to endpoints. Skip open gaps between adjacent doubles. */
export function regions(ranges:Interval[],values:number[]){
  const points=[...new Set(ranges.flatMap(v=>[v.low,v.high]))].sort((a,b)=>a-b);
  const rows=new Map<string,{reading:number;loads:number[]}>();
  function add(reading:number){
    const loads=ranges.flatMap(({low,high},i)=>low<=reading&&reading<=high?[i]:[]);
    const key=loads.join(",");
    if(key&&!rows.has(key))rows.set(key,{reading,loads});
  }
  values.forEach(add);
  for(const [j,p] of points.entries()){
    add(p);
    if(j===0)continue;
    const lo=points[j-1];
    let mid=lo/2+p/2;
    if(!(lo<mid&&mid<p)){
      const next=new DataView(new ArrayBuffer(8));
      next.setFloat64(0,lo===0?0:lo);
      next.setBigUint64(0,next.getBigUint64(0)+(lo<0?-1n:1n));
      mid=next.getFloat64(0);
    }
    if(lo<mid&&mid<p)add(mid);
  }
  return [...rows.values()].sort((a,b)=>a.reading-b.reading);
}

/** A pair consists of one target start and one passing start. Two starts
 * remain confusable if they can produce at least one common reading. The
 * total counts each pair once, even across many overlapping intervals. */
function score(rows:Values[],target:Target,match:(i:number,j:number)=>boolean){
  let ambiguous=0n;
  let example:{target:string;fit:string;i:number;j:number}|undefined;
  for(const [i,a] of rows.entries()){
    const v=goal(a,target);
    if(!v.n)continue;
    for(const [j,b] of rows.entries()){
      if(!b.fit.n||!match(i,j))continue;
      ambiguous+=v.n*b.fit.n;
      if(!example)example={target:String(v.first),fit:String(b.fit.first),i,j};
    }
  }
  return {ambiguous,...(example?{example}:{})};
}

export function diagnose(p:Plan,tape:Tape,table:Table,limits:number[],target:Target){
  const sources:{[K in Result]:Count[]}={fit:[],held:[],local:[table.local],unknown:[table.unknown]};
  for(const b of table.buckets.values())
    sources[b.values.every((n,i)=>n<=limits[i])?"fit":"held"].push(b);
  const totals=blank();
  for(const name of names)for(const {n,first}of sources[name])totals[name]=plus(totals[name],{n,first});
  const targetCount=goal(totals,target);
  const pairs=targetCount.n*totals.fit.n;
  const byPath=new Map(p.units.map(unit=>[unit.path,unit.spec.cases.map(blank)]));
  const cost=tape.trace(sources,({outcome,path,load,n,first})=>{
    const row=byPath.get(path)?.[load];
    if(!row||!Object.hasOwn(row,outcome))fail("Unknown installation in the load trace.");
    const key=outcome as Result;
    row[key]=plus(row[key],{n,first});
  });
  const installed=p.units.map(u=>{
    const cases=byPath.get(u.path)!;
    assertTable(combine(cases),totals);
    return {path:u.path,definition:u.definition,loads:cases.map(record)};
  });

  const conditions=(p.request.drivers??[]).map(({id,members})=>{
    const labels=[...new Set(members[0].states)].sort();
    const states=members.map(m=>labels.map(state=>combine(byPath.get(m.path)!.filter((_,i)=>m.states[i]===state))));
    for(const other of states.slice(1))other.forEach((v,i)=>assertTable(v,states[0][i]));
    const {ambiguous,example}=score(states[0],target,(i,j)=>i===j);
    return {id,states:states[0].map((r,i)=>({state:labels[i],...record(r)})),ambiguous:String(ambiguous),
      ...(example?{example:{target:example.target,fit:example.fit,state:labels[example.i]}}:{})};
  });

  let patterns=0;
  const readings=p.units.flatMap(({path,spec})=>{
    const cases=byPath.get(path)!;
    return spec.signals.flatMap(({index,tolerance,cost})=>{
      const signal=join(path,spec.basis[index].path);
      if(p.request.observed?.[signal]!==undefined)return [];
      const values=spec.cases.map(v=>v.values[index]);
      const ranges=values.map(x=>({low:x-tolerance,high:x+tolerance}));
      const {ambiguous,example}=score(cases,target,(i,j)=>compatible(ranges[i],ranges[j]));
      let worst=0n;
      const options=regions(ranges,values).flatMap(({reading,loads})=>{
        const row=combine(loads.map(i=>cases[i]));
        if(!names.some(n=>row[n].n))return [];
        if(++patterns>2048)fail("Too many reading patterns. Use fewer signals for this trace.");
        const count=goal(row,target).n*row.fit.n;
        if(count>worst)worst=count;
        return [{reading,loads,...record(row)}];
      });
      if(worst>ambiguous||ambiguous>pairs)fail("Ambiguous pairs exceed the comparison population.");
      return [{path:signal,owner:path,unit:spec.basis[index].unit,tolerance,cost,options,
        ambiguous:String(ambiguous),worst:String(worst),
        ...(example?{example:{target:example.target,fit:example.fit,
          reading:Math.max(ranges[example.i].low,ranges[example.j].low)}}:{})}];
    });
  });
  readings.sort((a,b)=>{
    for(const k of ["ambiguous","worst"] as const)if(a[k]!==b[k])return BigInt(a[k])<BigInt(b[k])?-1:1;
    return a.cost-b.cost||(a.path<b.path?-1:a.path>b.path?1:0);
  });
  const focus=target==="miss"?[...sources.local,...sources.held]:sources[target];
  return {target,focus:digits(targetCount),pairs:String(pairs),installed,conditions,readings,cost:{...cost,patterns},
    ...(p.request.panel?{panel:panel(p,tape,targetCount,focus,sources.fit)}:{})};
}
export type Diagnosis=ReturnType<typeof diagnose>;
