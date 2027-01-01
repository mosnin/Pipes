import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import type { Assembly } from "../assemble";
import { evaluate, measure, unitOf } from "../evaluate";
import { drift, flags, sameSequence } from "../contributions/model";
import { fail } from "../format";
import { type Packet } from "../transitions/run";
import { history, program, type Study, type Timeline } from "./clock";
import { analyze, type Evidence } from "./game";

export const version="fabric1.timed-transition.v1";
type Reason="review"|"deadline"|"numerical"|"scenario"|"drift"|"negative"|"capacity"|"criteria"|"event"|"bound"|"handoff";
export type Cell=Evidence&{
  reason?:Reason;drift?:number;value?:number;coarse?:number;end?:number;endCoarse?:number;at?:number;
};
export type Trace={times:number[];values:number[];final?:number[]};
export type Replay={runs:number;timeline:Timeline;cell:Cell;trace?:Trace};

export function replay(a:Assembly,s:Study,plan:number,world:number,trace=true):Replay{
  const timeline=history(s,plan,world),{finish}=timeline;
  const stop=(reason:Reason):Replay=>({runs:0,timeline,cell:{state:"fail",reason,finish}});
  if(timeline.premature)return stop("review");
  if(finish>s.clock.deadline)return stop("deadline");
  const updates=program(s,timeline);
  let runs=0;
  try{
    const {target,reading,exercise,tolerance}=s.spec;
    const {handoff}=s.clock;
    runs++;
    const one=evaluate(a,{},false,false,exercise,undefined,updates);
    runs++;
    const half=evaluate(a,{},true,false,exercise,undefined,updates);
    const v=a.variables.get(target)!;
    const goal={name:v.part.name,path:target,variable:target,scope:v.owner,reading};
    const coarse=measure(a,one.run,goal),fine=measure(a,half.run,goal);
    const tests=flags(one,half);
    const series=half.run.series[target],times=half.run.times;
    const upper=s.rule.direction==="maximum";
    const score=(upper?Math.max:Math.min)(coarse.value,fine.value);
    const bound=upper?score>s.rule.bound:score<s.rule.bound;
    let distance=drift(coarse.value,fine.value);
    for(const p of new Set([target,...(handoff?[handoff.target]:[])])){
      const x=one.run.series[p],y=half.run.series[p];
      if((x.length-1)*2!==y.length-1)fail("The replays need matching clocks.");
      for(let i=0;i<x.length;i++)distance=Math.max(distance,drift(x[i],y[2*i]));
    }
    const final=handoff?half.run.series[handoff.target]:undefined;
    const end=final?.at(-1),endCoarse=handoff?one.run.series[handoff.target].at(-1):undefined;
    const outside=!!handoff&&[end,endCoarse].some(x=>x===undefined||!isFinite(x)||
      x<(handoff.min??-Infinity)||x>(handoff.max??Infinity));
    const unknown=!sameSequence(one,half)?"scenario":distance>tolerance?"drift":undefined;
    const reason=unknown??(tests.negative?"negative":tests.capacity?"capacity":tests.criteria?"criteria":
      tests.missed?"event":bound?"bound":outside?"handoff":undefined);
    const cell:Cell={
      state:unknown?"open":reason?"fail":"pass",reason,finish,score,coarse:coarse.value,value:fine.value,
      ...(fine.at!==undefined&&{at:fine.at}),drift:distance,...(handoff&&{end,endCoarse})
    };
    return {runs,timeline,cell,...(trace&&{trace:{times:[...times],values:[...series],...(final&&{final:[...final]})}})};
  }catch{return {runs,timeline,cell:{state:"open",finish,reason:"numerical"}};}
}

export function* compute(a:Assembly,s:Study){
  const {budget:b}=s;
  if(!b.runnable)fail("Narrow the windows or use a shorter clock to fit the simulation budget.");
  const cells:Cell[]=[];
  let runs=0;
  for(let plan=0;plan<b.plans;plan++){
    for(let world=0;world<b.worlds;world++){
      const {cell,runs:attempted}=replay(a,s,plan,world,false);
      cells.push(cell);
      runs+=attempted;
      yield cells.length;
    }
  }
  const {handoff}=s.clock;
  return {
    clock:s.clock,budget:b,shape:s.shape,unit:s.unit,
    ...(handoff&&{endUnit:unitOf(a,handoff.target)}),
    rows:cells,games:analyze(s.shape,cells,s.rule.direction),
    counts:{passes:cells.filter(c=>c.state==="pass").length,unresolved:cells.filter(c=>c.state==="open").length,runs}
  };
}
export function study(a:Assembly,s:Study){
  const task=compute(a,s);
  let v=task.next();
  while(!v.done)v=task.next();
  return v.value;
}

export type Table=ReturnType<typeof study>;
export async function evidence(parent:Packet,report:Table){
  const {source,digest:plan}=parent;
  const request="faq_"+await sha256Hex(canonicalJson({version,plan,clock:report.clock}));
  const digest="fag_"+await sha256Hex(canonicalJson({version,plan,request,report}));
  return {format:version,source,plan,request,digest,report,external_action_authorized:false} as const;
}
export type Report=Awaited<ReturnType<typeof evidence>>;
