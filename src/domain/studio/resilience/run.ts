import type { StudySpec, Trial } from "../study";
import { compareSteps, type Comparison } from "../pairs";
import type { Assembly } from "../assemble";
import { evaluate, type Settings, type Result } from "../evaluate";
import { fail } from "../format";
import { magnitude } from "../response/linear";
import { responseSteps } from "../response/run";
import { challengeSpec, pointKey, type Resilience, type ResiliencePlan } from "./spec";

const tick = (t:number, start:number, dt:number) => Math.round((t-start)/dt);

/** Compare with fixed targets common to all candidates. Deviations from a
 * moving baseline can reward an implementation that simply drifts away. */
export function envelope(s:Resilience, times:number[], value:(j:number,k:number)=>number) {
  const dt=times[1]-times[0];
  const deadline=tick(s.recoverBy,times[0],dt);
  if (deadline<=0 || deadline>=times.length) fail("The trajectory does not cover the recovery deadline.");
  const norm:number[]=[];
  let peak=0, tail=deadline, outside=-1;
  for (let k=0;k<times.length;k++) {
    const offsets=s.outputs.map(({target,scale},j)=>(value(j,k)-target)/scale);
    const size=magnitude(offsets);
    if (!Number.isFinite(size) || size>1e100) fail("Rescale the observation or shorten the test.");
    norm.push(size);
    if (size>norm[peak]) peak=k;
    if (k>=deadline && size>norm[tail]) tail=k;
    if (size>s.band) outside=k;
  }
  const changes=s.outputs.map(({target},j)=>value(j,peak)-target);
  const rel=changes.map((v,j)=>Math.abs(v/s.outputs[j].scale));
  const signal=rel.indexOf(Math.max(...rel));
  return {norm, summary:{
    peak:norm[peak], peakAt:times[peak], tail:norm[tail], tailAt:times[tail], last:norm.at(-1)!,
    signal, change:changes[signal],
    ...(outside+1<times.length?{returned:times[outside+1]}:{}),
    inside:outside===-1, within:norm[peak]<=s.limit && norm[tail]<=s.band
  }};
}
export type Stress=ReturnType<typeof envelope>["summary"];

export function runStress(a:Assembly, s:Resilience, settings:Settings, delta:number[], fine:boolean, exercise?:string) {
  const clock=a.book.time;
  const step=tick(s.at,clock.start,clock.dt)*(fine?2:1);
  const entries=s.sources.map(({path},i)=>[path,delta[i]] as const).filter(([,v])=>v!==0);
  const impulse=entries.length?{step,changes:Object.fromEntries(entries)}:undefined;
  const result=evaluate(a,settings,fine,false,exercise,impulse);
  for (const [path,v] of entries) {
    if (Math.abs(result.run.series[path][step])*Number.EPSILON>Math.abs(v)*.01)
      fail("The disturbance is too small for the stock precision at "+path+".");
  }
  const signals=s.outputs.map(c=>result.run.series[c.path]);
  const times=result.run.times.slice(step);
  const {norm,summary}=envelope(s,times,(j,k)=>signals[j][k+step]);
  const augmented=includeCriteria(result,s,summary);
  return {result:augmented,stress:summary,norm,times};
}

export const stressNames=["Peak deviation","Deviation after deadline"] as const;
function includeCriteria(r:Result,s:Resilience,summary:Stress): Result {
  const extra=stressNames.map((name,i)=>{
    const max=i===0?s.limit:s.band;
    const value=i===0?summary.peak:summary.tail;
    const at=i===0?summary.peakAt:summary.tailAt;
    return {scope:"",path:"",variable:"",name,unit:"1",reading:"maximum" as const,value,at,max,pass:value<=max};
  });
  return {...r,readings:[...r.readings,...extra],tested:r.tested+2,passed:r.passed+extra.filter(x=>x.pass).length};
}

export type Round={
  candidate:number; delta:number[]; peak:number; estimated:number;
  replays:{ sign:1|-1; stress:Stress; coarse:Stress; pair:Comparison; criteria:boolean }[];
  warnings:string[]; counterexample:boolean; added:number[];
};
export type ChallengeReport=ResiliencePlan & {
  status:"fixed"|"clear"|"review"|"exhausted"|"repeated"|"infeasible";
  history:Round[]; simulations:number;
};

/** The adversary receives only the selected model, measurement contract and
 * one design condition. It cannot request or evaluate validation cases. */
export function* challenge(a:Assembly, spec:StudySpec, candidate:number, setting:Settings,
  summarize:(r:Result)=>Trial,tolerance:number) {
  const s=spec.resilience!;
  const records=new Map<string,{row:Trial; stress:Stress}>();
  // Observe the original unrounded signals at both steps. A moving nominal
  // trajectory and a fixed target can give very different recovery times.
  const checks=responseSteps(a,challengeSpec(s,setting,spec.exercise),(label,fine,result,first)=>{
    const signals=s.outputs.map(c=>result.run.series[c.path]);
    const stress=envelope(s,result.run.times.slice(first),(j,k)=>signals[j][k+first]).summary;
    records.set(label+fine,{row:summarize(includeCriteria(result,s,stress)),stress});
  });
  const r=yield* checks;
  const delta=s.sources.map((x,i)=>r.pattern[i]*x.scale);
  const replays=r.replays.map(row=>{
    const base=records.get(row.label+false), fine=records.get(row.label+true);
    if (!base || !fine) fail("A signed challenge is missing a replay.");
    const pair=compareSteps(base.row,fine.row,spec,tolerance);
    const criteria=base.row.complete && fine.row.complete;
    return {sign:row.sign,stress:fine.stress,coarse:base.stress,pair,criteria};
  });
  const round:Round={candidate,delta,estimated:r.summary.estimated,
    peak:Math.max(...replays.map(x=>x.stress.peak)),replays,
    warnings:r.summary.advisory,counterexample:replays.some(x=>!x.pair.ok),added:[]};
  return round;
}

export function additions(a:Assembly,s:Resilience,train:Settings[],round:Round) {
  const existing=new Set(train.map((row,i)=>pointKey(a,row,s,s.design[i],false)));
  const setting=train[s.challenge!.condition];
  return [round.delta,round.delta.map(v=>-v)].filter(values=>!existing.has(pointKey(a,setting,s,values,false)));
}
