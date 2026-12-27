import type { Assembly } from "../assemble";
import type { Candidate, StudySpec, Trial } from "../study";
import { residuals } from "./observations";

type Fold={leftOut:number;selected:number;transferred:boolean};
type Range={path:string;min:number;max:number;distinct:number};
export type FitProfile={
  admissible:number[]; ranges:Range[]; folds:Fold[];
  training:number; reserved:number;
  rows:{id:number;passed:number;errors:number;peak?:number;rmse?:number;step?:number}[];
};

/** Only paired design records enter this function. Fit once more on each
 * leave-one-condition-out subset, reusing simulated predictions instead of
 * launching another integration. A sample within a trace is never a fold. */
export function profile(a:Assembly,spec:StudySpec,choices:Candidate[],design:Trial[][],half:Trial[][],
                        select:(excluded:number)=>number):FitProfile {
  const c=spec.calibration!;
  const size=spec.design.length;
  const rows=choices.map(({id})=>{
    const all=[...design[id],...half[id]];
    const errors=all.filter(r=>!r.fit).length;
    return {id,passed:half[id].filter(t=>t.pair?.ok).length,errors,...(!errors?{
      peak:Math.max(...all.map(t=>t.fit!.peak)),rmse:Math.max(...all.map(t=>t.fit!.rmse)),
      step:Math.max(...half[id].map(t=>t.pair?.signal?.drift??0))
    }:{})};
  });
  const admissible=rows.filter(r=>r.passed===size).map(r=>r.id);
  const ranges=admissible.length?spec.axes.map(({path})=>{
    const values=admissible.map(i=>choices[i].settings[path]??a.controls.get(path)!);
    return {path,min:Math.min(...values),max:Math.max(...values),distinct:new Set(values).size};
  }):[];
  const folds=size<2 ? [] : spec.design.map((_,leftOut)=>{
    const selected=select(leftOut);
    return {leftOut,selected,transferred:!!half[selected][leftOut]?.pair?.ok};
  });
  const count=(traces:number[][][])=>traces.reduce((n,trace)=>n+trace.length*c.channels.length,0);
  return {rows,admissible,ranges,folds,training:count(c.traces.slice(0,size)),reserved:count(c.traces.slice(size))};
}

export function fitFacts(f:FitProfile,selected:number) {
  return {admissible:f.admissible.length,training:f.training,reserved:f.reserved,folds:f.folds.length,
    stable:f.folds.filter(x=>x.selected===selected).length,transferred:f.folds.filter(x=>x.transferred).length,
    worstRMSE:f.rows[selected].rmse,peak:f.rows[selected].peak};
}

export function compareSignals(spec:StudySpec,row:Trial) {
  const c=spec.calibration!;
  if(!row.fit) return [];
  const trace=row.scenario+(row.phase==="validation"?spec.design.length:0);
  const values=residuals(c,row.fit,trace);
  return c.channels.map(({path,unit,tolerance},signal)=>{
    const samples=values.filter(x=>x.signal===signal);
    const n=samples.length;
    const signed=samples.reduce((m,s)=>m+s.error/n,0);
    const peak=Math.max(...samples.map(s=>Math.abs(s.error)));
    const rmse=Math.sqrt(samples.reduce((m,s)=>m+s.error*s.error/n,0));
    const mae=samples.reduce((m,s)=>m+Math.abs(s.error)/n,0);
    return {signal,path,unit,tolerance,samples,peak,rmse,mae,bias:signed};
  });
}
