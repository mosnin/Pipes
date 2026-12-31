import {guard} from "./algebra";
import {decimal} from "../invariance/fraction";
import type {Assembly} from "../assemble";
import {project,type Model} from "./model";
import {conflicts,exact,finite,verdict,type Side,type Verdict} from "./output";
import {prepare,specialize,tail,type Basis} from "./prepare";
import {sweep,type Probe,type Sample,type Sweep} from "./sweep";

function witness(m:Model,s:Sweep,x:Sample,side:Side){
  const k=side==="high"?1:-1;
  const set=m.columns.map(({path,lo,hi,kind},i)=>{
    const dir=k*x.signs[i];
    const value=dir>0?String(hi):dir<0?String(lo):finite(decimal(lo).plus(decimal(hi)).over(decimal(2)));
    return {kind,path,value};
  });
  // h(s) multiplies the input at time t-s. Lag slices are therefore
  // reversed for a driver that plays from the start of the experiment.
  const schedule:{from:number;until:number;levels:number[]}[]=[];
  if(m.channelIds.length)for(let i=0;i<x.i;i++){
    const levels=s.switches[x.i-1-i].map(v=>v===0?0:k*v);
    const previous=schedule[schedule.length-1];
    if(previous&&levels.every((v,j)=>v===previous.levels[j]))previous.until=i+1;
    else schedule.push({from:i,until:i+1,levels});
  }
  const value=side==="high"?x.maximum:x.minimum;
  return {i:x.i,time:finite(m.dt.times(decimal(x.i))),side,
    atLeast:side==="high"?exact(value):undefined,atMost:side==="low"?exact(value):undefined,
    outside:conflicts(s.limitsHere,x.minimum,x.maximum).includes(side),set,schedule};
}

function check(m:Model,b:Basis,q:Probe){
  const p=specialize(m,b,q);
  const s=sweep(m,p,q),after=tail(p,s.weights);
  const open=s.cells.filter(row=>row.possible.length);
  const miss=s.points.find(row=>row.outside.length);
  const earliest=open.length?{
    from:finite(m.dt.times(decimal(open[0].i))),
    by:miss?finite(m.dt.times(decimal(miss.i))):null
  }:null;
  const status:Verdict=miss?"violation":open.length?"inconclusive":"safe";
  const rest=after.bound;
  let extension=null;
  if(rest!==null){
    const lo=guard(s.last.low-rest),hi=guard(s.last.high+rest);
    extension={low:exact(lo),high:exact(hi),radius:exact(rest),possible:conflicts(s.limitsHere,lo,hi)};
  }
  const allTime:Verdict=status==="violation"?"violation":
    status==="safe"&&extension&&!extension.possible.length?"safe":"inconclusive";
  const {example,...bounds}=s.reserve;
  const exampleInput=example?witness(m,s,s.samples[example.i],example.side):null;
  const reserve=m.channelIds.length?{...bounds,driver:exampleInput?{
    time:exampleInput.time,i:exampleInput.i,side:exampleInput.side,
    set:exampleInput.set,schedule:exampleInput.schedule}:null}:null;
  const inactive=m.channelIds.filter((_,i)=>p.quiet[i]);
  return {earliest,reserve,inactive,target:q.target,unit:q.unit,status,allTime,
    tail:{...after.detail,extension},open:open.length,firstPossible:open[0]?.i??null,
    firstViolation:miss?witness(m,s,s.samples[miss.i],miss.outside[0]):null,
    low:exact(s.low),high:exact(s.high),
    trough:witness(m,s,s.minimum,"low"),peak:witness(m,s,s.maximum,"high"),
    points:s.points,cells:s.cells};
}

export function solve(m:Model){
  const p=prepare(m),checks=m.probes.map(q=>check(m,p,q));
  const open=checks.flatMap(c=>c.firstPossible===null?[]:[c.firstPossible]);
  const seen=checks.flatMap(c=>c.firstViolation?[c.firstViolation.i]:[]);
  const from=Math.min(...open),by=Math.min(...seen);
  const clockAt=(i:number)=>finite(m.dt.times(decimal(i)));
  // Narrow the first possible crossing across the whole target set. An
  // earlier unresolved interval on another output can move the start.
  const earliest=open.length?{from:clockAt(from),by:seen.length?clockAt(by):null,
    width:seen.length?clockAt(by-from):null,cells:seen.length?by-from:null}:null;
  return {version:"fabric1.reach.1" as const,plan:m.plan,work:m.work,clock:m.clock,earliest,
    step:finite(m.dt),states:m.states,channels:m.channelIds,
    status:verdict(checks.map(c=>c.status)),allTime:verdict(checks.map(c=>c.allTime)),checks};
}

export function reach(a:Assembly,input:unknown){return solve(project(a,input));}
export type Review=ReturnType<typeof solve>;
export type Check=Review["checks"][number];
export type Witness=Check["peak"];
