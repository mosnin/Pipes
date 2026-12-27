"use client";

import { useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import type { BenchmarkResult } from "@/domain/cloud/benchmark";
import type { CutoffPoint } from "@/domain/cloud/cutoff-study";
import { shortRule } from "./field-rule";
import { useAction, useCloud, useRecord } from "./data";
import { Action, canEdit, CloudLink, Jump, Notice } from "./ui";
import "./cutoff-comparison.css";

const money=(v:number)=>"$"+(v/1e6).toFixed(6).replace(/0{1,4}$/,"");
const band=(n:number,top:number,unit:(v:number)=>string=String)=>unit(n)+(n===top?"":"–"+unit(top));
const outcome={right:"Correct",wrong:"Wrong",withheld:"Held",unknown:"Unknown"};

function Range({lower,upper,total,reference}:{lower:number;upper:number;total:number;reference:number}) {
  const pos=(v:number)=>100*v/(total||1)+"%";
  return <span className="cut-track" aria-hidden="true">
    <i style={{width:pos(lower)}}/>
    {upper!==lower && <i className="cut-open" style={{left:pos(lower),width:pos(upper-lower)}}/>}
    <i className="cut-ref" style={{left:pos(reference)}}/>
  </span>;
}

function Differences({point,value}:{point:CutoffPoint;value:BenchmarkResult}) {
  if(!point.differences.length) return <p>No trial changes its release round or outcome.</p>;
  return <div className="cut-changes" aria-label="Affected trials">
    {point.differences.map(([slot,round,result])=>{
      const trial=value.trials[slot];
      const end=trial.rounds?.findIndex(r=>r.state==="accepted"||r.state==="exhausted") ?? -1;
      const before=trial.state!=="completed"?"withheld":trial.pass?"right":"wrong";
      const severity=result==="unknown"?"retry":before===result?"same":result==="right"?"right":before==="right"?"held":"wrong";
      return <CloudLink className="cut-case" key={slot} href={"/projects/"+trial.project}>
        <span>Case {trial.index+1}{value.info.repetitions>1?"."+trial.repetition:""}</span>
        <span>{outcome[before]} · R{end+1}</span><span aria-hidden="true">→</span>
        <span className={"state-"+severity}>{outcome[result]}{result==="unknown"?" after R"+round:" · R"+round}</span>
      </CloudLink>;
    })}
  </div>;
}

export function CutoffComparison({value}:{value:BenchmarkResult}) {
  const { go }=useCloud();
  const { submit,busy,error }=useAction();
  const overview=useRecord("overview");
  const study=value.cutoffs!;
  const { rule,points,origin,reason }=study;
  const [chosen,choose]=useState(origin?.value ?? rule.value);
  const current=points.find(r=>r.value===rule.value);
  const selected=points.find(r=>r.value===chosen) ?? current;
  if(!current || !selected) return <p className="iteration-note">{reason}</p>;
  const max=Math.max(...points.map(p=>p.upperMicros));
  const cases=value.info.cases;
  const guide=origin?.value===selected.value;
  const same=selected.value===rule.value;
  const draft=async()=>{
    const next=await submit("decisionDraft",{benchmark:value.info.id});
    if(next) go("/evaluations?report="+next.evaluation.id);
  };
  const target=overview.data?.versions.find(v=>v.cutoff?.benchmark===value.info.id);
  const edit=overview.data && canEdit(overview.data.workspace.role);
  const label=(row:CutoffPoint)=>row.value===rule.value?"Current":row.value===origin?.value?"Test":"";
  const aim=shortRule({...rule,value:selected.value});
  const correct=band(selected.correct,selected.possible);
  const spend=band(selected.costMicros,selected.upperMicros,money);
  return <div className="cut-review">
    <div className="cut-intro">
      <span>Current rule <code>{shortRule(rule)}</code></span>
      <span>{cases} cases · {value.info.repetitions}× each</span>
    </div>
    <div role="group" aria-label="Recorded cutoff comparison">
      <div className="cut-grid cut-head"><span>Cutoff</span><span>Correct cases</span><span>Spend</span><span>Unknown</span></div>
      {points.map(r=>{
        const n=band(r.correct,r.possible);
        const cost=band(r.costMicros,r.upperMicros,money);
        return <SurfaceButton key={r.value} surface="cutoffRow" aria-pressed={r.value===selected.value}
          aria-label={["Cutoff "+r.value,label(r),n+" correct",cost+" spend",r.unknown+" unknown"].filter(Boolean).join(", ")}
          onClick={()=>choose(r.value)}>
          <span><strong>{r.value}</strong><small>{label(r)}</small></span>
          <span className="cut-correct"><Range lower={r.correct} upper={r.possible} total={cases} reference={current.correct}/><span>{n}</span></span>
          <span className="cut-cost"><Range lower={r.costMicros} upper={r.upperMicros} total={max} reference={current.costMicros}/>
            <span title={cost}>{money(r.costMicros)}{r.unknown?"+":""}</span></span>
          <span>{r.unknown}</span>
        </SurfaceButton>;
      })}
    </div>
    <div className="cut-key"><span>│ Current result</span><span><i className="cut-open"/> Unobserved range</span></div>
    <div className="cut-detail" aria-live="polite">
      <div className="iteration-title">
        <strong><code>{aim}</code> · {correct} / {cases} correct</strong>
        {guide && (target ? <Jump href={"/systems?version="+target.id}>Open version</Jump> :
          edit && <Action primary onClick={draft} disabled={!!busy}>{busy?"Simulating…":"Draft and simulate"}</Action>)}
      </div>
      <div className="cut-detail-body">
        <div className="cut-numbers">
          <span><small>Gained / lost</small>{selected.gains} / {selected.losses}</span>
          <span><small>Wrong / held</small>{selected.wrong} / {selected.withheld}</span>
          <span><small>Rounds</small>{selected.rounds}{selected.unknown?"+":""}</span>
          <span><small>Spend</small>{spend}</span>
        </div>
        {selected.unknown ? <p>{selected.unknown} of {study.attempts} trials would need another round that never ran.
          Counts reflect known outcomes. The upper spend uses the full budget for each unknown trial.</p> :
          <p>{guide || !origin ? reason : same ? "The current rule reproduces the recorded results." :
            "This setting was not selected. Compare correctness, wrong releases and cost with the current rule."}</p>}
        {!same && <Differences point={selected} value={value}/>}
        <Notice>{error}</Notice>
        <details className="iteration-counts"><summary>How this replay works</summary>
          <p>Each trial keeps the recorded answers, reviews and charges up to its first qualifying review. The team may behave differently on a new run.
            Each case needs all repetitions correct. Gains and losses compare cases with the current rule. Wrong and held counts are per trial.</p>
          <p>A suggestion needs eight or more distinct inputs and complete observations. It must improve correctness without increasing cost, wrong releases or withheld answers.
            Ties favor fewer losses, fewer wrong releases, lower spend, then the closest cutoff. Test the draft on new inputs before rollout.</p>
        </details>
      </div>
    </div>
  </div>;
}
