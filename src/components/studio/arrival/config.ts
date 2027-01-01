import type { Assembly } from "@/domain/studio/assemble";
import { prepareClock, type Clock, type Study } from "@/domain/studio/arrival/clock";
import type { Cell } from "@/domain/studio/arrival/simulation";
import type { Result } from "@/domain/studio/transitions/run";
import { message } from "../context";
import type { Point } from "./worker";

export type Span=[string,string];
export type Draft={
  launch:Span[];duration:Record<string,Span>;target:string;min:string;max:string;
  pause:string;deadline:string;
};

export const tickUnit=(unit:string)=>unit==="hour"?"h":unit==="minute"?"min":unit==="second"?"s":unit;
export const states={pass:"Pass",fail:"Fail",open:"Unresolved"};
export const titles={fixed:"Fixed times",responsive:"After observation",hindsight:"Hindsight only"};
export const causes:Record<NonNullable<Cell["reason"]>,string>={
  deadline:"Late completion",review:"Premature dispatch",numerical:"Calculation error",drift:"Excess drift",
  scenario:"Event order changed",event:"Command missed",negative:"Negative stock",capacity:"Capacity exceeded",
  criteria:"System check missed",bound:"Limit missed",handoff:"Final reading outside target"
};
export const explain=(cell:Cell)=>cell.reason?causes[cell.reason]:"Every check passed";

export function draft(c:Clock):Draft{
  const span=([a,b]:[number,number]):Span=>[String(a),String(b)];
  return {launch:c.dispatch.map(span),
    duration:Object.fromEntries(Object.entries(c.duration).map(([k,p])=>[k,span(p)])),
    target:c.handoff?.target??"",min:String(c.handoff?.min??""),max:String(c.handoff?.max??""),
    pause:String(c.review),deadline:String(c.deadline)};
}
const num=(s:string)=>s.trim()?Number(s):NaN;
export function quote(a:Assembly,r:Result,d:Draft):{s?:Study;error?:string}{
  const pair=([x,y]:Span)=>[num(x),num(y)];
  const input={
    dispatch:d.launch.map(pair),review:num(d.pause),deadline:num(d.deadline),
    duration:Object.fromEntries(Object.entries(d.duration).map(([k,p])=>[k,pair(p)])),
    ...(d.target&&{handoff:{target:d.target,...(d.min&&{min:num(d.min)}),...(d.max&&{max:num(d.max)})}})
  };
  try{return {s:prepareClock(a,r,input)};}catch(e){return {error:message(e)};}
}

export function initial(rows:Cell[],size:number):Point{
  const candidates=[rows.findIndex(c=>c.reason==="criteria"||c.reason==="bound"||c.reason==="negative"),
    rows.findIndex(c=>c.state==="fail"&&c.value!==undefined),rows.findIndex(c=>c.state!=="pass"),
    rows.findIndex(c=>c.state==="pass")];
  const k=candidates.find(i=>i>=0)??0;
  return {plan:Math.floor(k/size),world:k%size};
}
