import type {Assembly} from "../assemble";
import {canonicalJson} from "../../runs/version";
import {sameContent} from "../composition";
import {evaluate,measure,unitOf,type Result} from "../evaluate";
import {BOUNDS,ModelError} from "../format";
import {four,type Four} from "./language";

type NumberAt=number|null;
export type Relation="same"|"preserved"|"unexpected"|"dropped"|"disagreement";
/** Section 4 of Sousa, Dillig and Lahiri, OOPSLA 2018. This specializes
 * the observation conditions to an actual finite replay. No tolerance
 * can silently hide an interaction. Null is absence, never zero. */
export function relation<T>([o,l,r,m]:Four<T>):Relation{
  if(l===o&&r===o)return m===o?"same":"unexpected";
  if(l!==o&&r!==o&&l!==r)return "disagreement";
  return m===(l===o?r:l)?"preserved":"dropped";
}
type Difference=Exclude<Relation,"same"|"preserved">;
type Example={at:number;values:Four<NumberAt>;reason:Difference};
export type SignalRow={
  path:string;unit:string;
  status:"same"|"preserved"|"different"|"incompatible";
  samples:number;edits:number;differences:number;
  first?:Example;bands?:number[];
  /** Largest distance from a required value. A missing value has no
   * numeric distance and overflow is represented by null. */
  gap?:number|null;
};
type ReadingRow={
  name:string;path:string;unit:string;scope:string;
  values:Four<NumberAt>;passes:Four<boolean|null>;relation:Relation;retained:Four<boolean>;
  from?:number;until?:number;
  min?:number;max?:number;reading:string;
};
export type Grid={
  dt:number;ticks:number;signals:SignalRow[];measures:ReadingRow[];
  samples:number;differences:number;incompatible:number;changed:number;
  checked:Four<{tested:number;passed:number;negative:number;timing:number}>;
};
export type Replays={
  status:"sampled"|"different"|"unknown"|"none";
  work:number;timeUnit:string;scenario?:string;grids:Grid[];reason?:string;
};
const present=(a:Assembly,key:string)=>a.variables.has(key)&&a.variables.get(key)?.part.kind!=="cloud";
const incompatible=(models:Four<Assembly>,path:string)=>{
  const found=models.filter(a=>present(a,path));
  return found.some(a=>a.variables.get(path)!.part.kind!==found[0].variables.get(path)!.part.kind||
    unitOf(a,path)!==unitOf(found[0],path));
};

function compareSignal(models:Four<Assembly>,runs:Four<Result>,path:string):SignalRow{
  const series=four(runs,(run,i)=>present(models[i],path)?run.run.series[path]:null);
  const unit=unitOf(models.find(a=>present(a,path))!,path);
  const times=runs[0].run.times;
  const row:SignalRow={path,unit,status:"same",samples:0,edits:0,differences:0};
  if(incompatible(models,path)||series.some(s=>s!==null&&(!s||s.length!==times.length)))return {...row,status:"incompatible"};
  let gap=0;
  for(let i=0;i<times.length;i++){
    const values=four(series,s=>s?s[i]:null);
    const [base,left,right,candidate]=values;
    const kind=relation(values);
    row.samples++;
    if(left!==base||right!==base)row.edits++;
    if(kind==="same"||kind==="preserved")continue;
    row.differences++;
    row.bands??=new Array(Math.min(28,times.length)).fill(0);
    row.bands[Math.floor(i*row.bands.length/times.length)]++;
    row.first??={at:times[i],values,reason:kind};
    const changed=[left,right].filter(x=>x!==base);
    for(const value of changed.length?changed:[base]){
      if(value===null||candidate===null)gap=Infinity;
      else gap=Math.max(gap,Math.abs(candidate-value));
    }
  }
  row.status=row.differences?"different":row.edits?"preserved":"same";
  if(row.differences)row.gap=Number.isFinite(gap)?gap:null;
  return row;
}

function grid(models:Four<Assembly>,fine:boolean,scenario?:string):Grid{
  const results=four(models,a=>evaluate(a,{},fine,false,scenario));
  const paths=Array.from(new Set(models.flatMap(a=>[...a.variables.keys()].filter(k=>present(a,k))))).sort();
  const signals=paths.map(path=>compareSignal(models,results,path));
  const base=results[0].run;
  // Hold the original target, path, reading and window fixed. A draft
  // cannot make a failing requirement disappear by changing its own bound.
  const definitions=four(models,a=>new Set(a.goals.map(canonicalJson)));
  const measures=models[0].goals.map(goal=>{
    const key=canonicalJson(goal);
    const retained=four(definitions,d=>d.has(key));
    const path=goal.variable;
    const matched=!incompatible(models,path);
    const read=four(results,(result,i)=>matched&&present(models[i],path)?measure(models[i],result.run,goal):null);
    if(read.some(r=>r&&!Number.isFinite(r.value)))throw new ModelError("A measurement exceeds numeric range.");
    const values=four(read,r=>r?.value??null);
    return {name:goal.name,path,scope:goal.scope,unit:read[0]?.unit??"",reading:goal.reading,retained,
      ...(goal.from!==undefined?{from:goal.from}:{}),...(goal.until!==undefined?{until:goal.until}:{}),
      ...(goal.min!==undefined?{min:goal.min}:{}),...(goal.max!==undefined?{max:goal.max}:{}),
      values,passes:four(read,r=>r?.pass??null),relation:relation(values)};
  });
  signals.sort((a,b)=>b.differences-a.differences||b.edits-a.edits);
  return {dt:base.dt,ticks:base.times.length,signals,measures,
    samples:signals.reduce((n,s)=>n+s.samples,0),differences:signals.reduce((n,s)=>n+s.differences,0),
    incompatible:signals.filter(s=>s.status==="incompatible").length,
    changed:signals.filter(s=>s.differences).length,
    checked:four(results,r=>({tested:r.tested,passed:r.passed,negative:r.negatives.length,timing:r.timing?.length??0}))};
}

export function compareSamples(models:Four<Assembly>,scenario?:string):Replays{
  const time=models[0].book.time;
  const result:Replays={status:"unknown",timeUnit:time.unit,...(scenario?{scenario}:{}),grids:[],work:0};
  const hold=(reason:string):Replays=>({...result,reason});
  const one=models.reduce((n,a)=>n+a.work,0);
  if(!models.some(a=>[...a.variables.keys()].some(k=>present(a,k))))return {...result,status:"none"};
  if(models.some(a=>!sameContent(time,a.book.time)))return hold("Match the start, end, step and time unit in all four systems.");
  if(scenario&&models.some(a=>!a.book.scenarios?.some(s=>s.id===scenario)))return hold("Choose a scenario installed in every version.");
  if(one>BOUNDS.studyWork||models.some(a=>a.work>BOUNDS.samples))return hold("The four simulations exceed the sample budget.");
  try{
    result.work+=one;
    result.grids.push(grid(models,false,scenario));
    if(3*one<=BOUNDS.studyWork&&models.every(a=>2*a.work<=BOUNDS.samples)){
      result.work+=2*one;
      result.grids.push(grid(models,true,scenario));
    }else result.reason="The sample budget covers the model step only.";
  }catch(e){
    if(!(e instanceof ModelError))throw e;
    return hold(e.message);
  }
  const different=result.grids.some(g=>g.changed||g.measures.some(m=>!(m.relation==="same"||m.relation==="preserved")));
  return {...result,status:different?"different":result.grids.some(g=>g.incompatible)?"unknown":"sampled"};
}
