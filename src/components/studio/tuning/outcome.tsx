"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {designNames,type Tuning} from "@/domain/studio/tuning/search";
import {Passes} from "./passes";
import {worst} from "@/domain/studio/tuning/bounds";
import {prettyUnit,unitOf} from "@/domain/studio/evaluate";
import {useStudio} from "../context";
import {saveFile,toggleList} from "../controls";
import {exportReview} from "@/domain/studio/tuning/replay";
import {metrics} from "@/domain/studio/tuning/metrics";
import {n,qty,signed} from "../adjoint/numbers";

export const severity=(x:number)=>x<=0?"Met":x<.00001?"<0.001%":Number((100*x).toPrecision(4))+"%";
function limit(min?:number,max?:number){
  if(min!==undefined&&max!==undefined)return n(min)+" – "+n(max);
  return min===undefined?"≤ "+n(max):"≥ "+n(min);
}

export function Before(){
  const {a,report,exercise}=useStudio();
  const goals=a.goals.map((g,i)=>({g,i})).filter(({g})=>g.max!==undefined||g.min!==undefined);
  return <section className="st-block tu-findings">
    <div className="tu-line"><h3>Original requirements</h3><small>{goals.length} measured</small></div>
    {goals.length?<table>
      <thead><tr><th>Measurement</th><th>Limit</th><th>Original</th></tr></thead>
      <tbody>{goals.map(({g,i})=>{
        const v=!exercise?report?.readings[i]:undefined;
        return <tr key={i}><td>{g.name}<small>{g.variable}</small></td><td>{limit(g.min,g.max)}</td>
          <td data-alert={v?.pass===false}>{v?qty(v.value,v.unit):"—"}{!v&&<small>{unitOf(a,g.variable)}</small>}</td></tr>;
      })}</tbody>
    </table>:<p>Choose a saved measurement in Targets to give the search a requirement.</p>}
    <p>Each round tries to reduce the largest relative miss. Every proposed setting stays inside its allowed range.</p>
    <p>The final replay checks all measurements, protected stocks, timing, resource coverage and event sequences. The selected settings never change during that replay.</p>
    {exercise&&<small>The search starts from the base model. Saved scenarios are checked during the final replay.</small>}
  </section>;
}

function Findings({r,index}:{r:Tuning;index:number}){
  const c=r.validation.cases[index];
  const rows=r.validation.findings.filter(v=>v.case===index);
  return <div className="st-block tu-findings">
    <div className="tu-line"><h3>{c.name} · {c.fine?"Half":"Original"} step</h3>
      <small>{c.passed===undefined?"Incomplete":c.before+" → "+c.passed+" of "+r.checks.length+" met"}</small>
    </div>
    {c.issue&&<p data-alert>{c.issue}</p>}
    {!!rows.length&&<table className="tu-tests">
      <thead><tr><th>Measurement</th><th>Limit</th><th>Before</th><th>After</th></tr></thead>
      <tbody>{rows.map((x,i)=>{
        const g=r.checks[i];
        return <tr key={x.goal}><td>{g.name}{g.custom?" *":""}<small>{g.path}</small></td>
          <td>{limit(g.min,g.max)}<small>{prettyUnit(g.unit)}</small></td>
          <td>{n(x.before)}</td><td data-alert={x.status==="lost"||x.status==="miss"} data-ok={x.status==="met"}>
            {n(x.after)}<small>{{kept:"Kept",lost:"New miss",miss:"Missed",met:"Restored"}[x.status]}</small>
          </td></tr>;
      })}</tbody>
    </table>}
    {r.checks.some(x=>x.custom)&&<small>* Additional study limit. The saved measurement stays unchanged.</small>}
  </div>;
}

function Cases({r,revise}:{r:Tuning;revise:(index:number)=>void}){
  const cases=r.validation.cases;
  const [index,select]=useState(()=>Math.max(0,cases.findIndex(x=>x.issue)));
  const c=cases[index];
  const distinct=cases.filter(x=>!x.fine);
  const reserved=c.kind==="reserved"?r.request.reserved.findIndex(x=>x.name===c.name):-1;
  return <>
    <div className="st-block tu-matrix">
      <div className="tu-grid"><small>Case</small><small>Original step</small><small>Half step</small></div>
      {distinct.map((caseRow,i)=><div className="tu-grid" key={i}>
        <span>{caseRow.name}<small>{{base:"Original",design:"Design",grid:"Grid",reserved:"Reserved",scenario:"Scenario"}[caseRow.kind]}</small></span>
        {[i*2,i*2+1].map(j=>{
          const x=cases[j];
          return <SurfaceButton key={j} surface="studioTuneCell" aria-pressed={j===index} data-alert={!!x.issue}
            aria-label={"Inspect "+x.name+(x.fine?" half step":" original step")} title={x.issue} onClick={()=>select(j)}>
            <span>{x.passed===undefined?"Incomplete":x.passed+" / "+r.checks.length}</span>
            <small>{x.issue?"Held":"Clear"}</small>
          </SurfaceButton>;
        })}
      </div>)}
    </div>
    <Findings r={r} index={index}/>
    {reserved>=0&&c.issue&&r.request.design.length<4&&<div className="st-block tu-form tu-revise">
      <h3>Design for {c.name}</h3>
      <p>Move this failure into the next search. Once a case guides the design, choose different inputs for a reserved test.</p>
      <div><Action onClick={()=>revise(reserved)}>Use for design</Action></div>
    </div>}
  </>;
}

function Rounds({r}:{r:Tuning}){
  const [index,select]=useState(0);
  const h=r.history[index];
  if(!h)return <p className="st-block">The original readings met every requested limit. No change was proposed.</p>;
  const q=h.proof;
  const attempts=r.attempts.map((v,i)=>({...v,i})).filter(v=>v.round===h.round);
  const ceiling=Math.max(1e-8,...r.history.map(v=>v.before));
  const width=(x:number)=>(100*Math.log1p(100*Math.max(0,x))/Math.log1p(100*ceiling))+"%";
  return <>
    <div className="st-block tu-rounds">
      <div className="tu-line"><h3>Largest miss</h3><small>Log scale · select a round</small></div>
      {r.exchange&&<p>Pass {r.exchange.passes.length} · {designNames(r).join(" · ")}</p>}
      {r.history.map((v,i)=><SurfaceButton key={i} surface="studioTuneRound" aria-label={"Review round "+v.round}
        aria-pressed={i===index} onClick={()=>select(i)}>
        <span>{v.round}</span>
        <span className="tu-track"><i style={{width:width(v.before)}}/><i style={{width:width(v.after)}}/></span>
        <span>{severity(v.before)}</span><span data-ok={v.after<=0}>{severity(v.after)}</span>
      </SurfaceButton>)}
      <div className="tu-line"><small>Before and after each accepted change</small><small>{r.stop==="met"?"Requirements met":
        r.stop==="budget"?"Budget reached":r.stop==="radius"?"Range exhausted":"Round limit"}</small></div>
    </div>
    <div className="st-block tu-findings">
      <div className="tu-line"><h3>Round {h.round}</h3><small>{h.attempts} tested · {n(h.radius*100)}% of range</small></div>
      <p>Largest initial miss · {r.checks.find(c=>c.goal===h.goal)?.name} · {designNames(r)[h.condition]}</p>
      {h.skipped&&<p data-alert>{h.skipped}</p>}
      {h.predicted!==undefined&&<p>Local estimate {severity(h.predicted)} · Simulated {severity(h.after)}</p>}
      {attempts.map(t=><details className="tu-attempt" key={t.i}>
        <summary>{{model:"Local estimate",probe:"Single setting",joint:"Joint test"}[t.kind]} · {t.kept?"Selected":t.issue?"Blocked":"Skipped"}
          {t.score!==undefined?" · "+severity(t.score):""}</summary>
        {t.issue&&<p data-alert>{t.issue}</p>}
        {t.deltas.map((d,i)=><div key={i} className="tu-line"><small>{r.axes[i].path}</small><span>{signed(d)}</span></div>)}
      </details>)}
      {q&&<details className="tu-proof"><summary>Local model · {q.settled?"Within tolerance":"Iteration limit"}</summary>
        <p>Lower {n(q.lower)} · Upper {n(q.upper)} · Gap {n(q.gap)} · {q.iterations} iterations · {q.pivots} pivots</p>
        <p>Weights describe the competing limits in this round. The bounds cover only the local approximation with its movement penalty.</p>
        {q.pressures.map(v=><div className="tu-line" key={[v.goal,v.side,v.condition].join("-")}>
          <span>{r.checks.find(x=>x.goal===v.goal)?.name} · {v.side} · {designNames(r)[v.condition]}</span>
          <strong>{n(v.weight*100)}%</strong></div>)}
        {q.interior>0&&<div className="tu-line"><span>Interior target</span><strong>{n(q.interior*100)}%</strong></div>}
        <p>{h.branched.length} conditional readings · {h.tied.length} tied extrema</p>
      </details>}
    </div>
  </>;
}

function Changes({r}:{r:Tuning}){
  const changes=r.axes.flatMap((x,i)=>r.deltas[i]===0?[]:x.members.map(m=>({...m,delta:r.deltas[i]})));
  if(!changes.length)return null;
  return <details className="tu-changes">
    <summary>Review {changes.length} proposed {changes.length===1?"change":"changes"}</summary>
    {changes.map(d=><div key={d.path} className="tu-line">
      <span>{d.path}</span>
      <span title={d.value+" → "+(d.value+d.delta)}>{n(d.value)} → {qty(d.value+d.delta,d.unit)}</span>
    </div>)}
    <p>Only these settings change in the draft. Test inputs, targets and saved requirements stay separate.</p>
  </details>;
}

function FeedbackResult({r,requireDecay}:{r:Tuning;requireDecay:()=>void}){
  const data=r.stability;
  if(!data)return null;
  const trouble=data.cases.filter(c=>c.issue);
  const count=trouble.length;
  const label=data.mode==="required"?"Decay required":"Advisory";
  const display=(v:typeof data.cases[number]["before"])=>{
    if(!v.counts)return "Unchecked";
    const {growing,axis,decaying}=v.counts;
    return [growing&&growing+" growing",axis&&axis+" persistent",decaying&&decaying+" decaying"].filter(Boolean).join(" · ");
  };
  return <div className="tu-feedback">
    <div className="tu-line">
      <strong data-alert={!!count} data-ok={!count}>{count?"Decay unconfirmed in "+count+" of "+data.cases.length:
        "Decay verified in all "+data.cases.length+" conditions"}</strong>
      <small>{label}</small>
    </div>
    {count>0&&<p>{trouble[0].name} · {trouble[0].issue} Review long-term behavior separately from time-window results.</p>}
    <details className="tu-findings">
      <summary>Feedback modes</summary>
      <p>Exact sign checks on the coupled affine rates at each fixed input. Time-varying inputs and switches require separate tests.</p>
      <table><thead><tr><th>Condition</th><th>Original</th><th>Proposed</th></tr></thead>
        <tbody>{data.cases.map(c=><tr key={c.name}><td>{c.name}</td><td>{display(c.before)}</td>
          <td data-alert={!!c.issue} title={c.issue}>{display(c.after)}</td></tr>)}</tbody>
      </table>
      <small>{data.checked} configurations · {data.blocks} distinct blocks · {data.reused} reused checks</small>
    </details>
    {data.mode==="observe"&&count>0&&<Action onClick={requireDecay}>Require decay and rerun</Action>}
  </div>;
}

export function Outcome({r,apply,revise,requireDecay}:{r:Tuning;apply?:()=>void;revise:(i:number)=>void;requireDecay:()=>void}){
  const [tab,set]=useState<"Verification"|"Rounds"|"Passes">(r.exchange?"Passes":"Verification");
  const missed=r.validation.cases.filter(x=>x.issue).length;
  return <section className="tu-outcome" aria-label="Search result" data-status={r.status}>
    <div className="st-block tu-form">
      <div className="tu-line"><h3 data-alert={r.status==="held"} data-ok={r.status==="eligible"}>
        {{held:"Change blocked",eligible:r.stability?.cases.some(c=>c.issue)?"Time-window targets met":"Ready for draft",unchanged:"No change needed"}[r.status]}</h3>
        <small>{r.exchange?r.exchange.passes.length+" passes · "+r.exchange.points.length+" conditions":
          r.history.length+" rounds · "+r.attempts.length+" proposals"}</small></div>
      {r.blocked&&<p>{r.blocked}</p>}
      <div className="tu-summary">
        <div><small>{r.exchange?"Last pass":"Design miss"}</small><strong>{severity(worst(r.initial).score)} → {severity(worst(r.final).score)}</strong></div>
        <div><small>Replays clear</small><strong>{r.validation.cases.length-missed} / {r.validation.cases.length}</strong></div>
        <div><small>Budget used</small><strong>{r.used+r.reserved} / {r.budget}</strong></div>
      </div>
      <FeedbackResult r={r} requireDecay={requireDecay}/>
      <Changes r={r}/>
      <div className="st-actions">
        {apply&&<Action primary onClick={apply}>Apply to draft</Action>}
        <Action onClick={()=>saveFile("fabric1-design-tuning.json",exportReview(r))}>Export review</Action>
        <Action onClick={()=>saveFile("fabric1-tuning-metrics.json",JSON.stringify(metrics(r),null,2))}>Metrics JSON</Action>
      </div>
    </div>
    {toggleList(r.exchange?["Passes","Verification","Rounds"] as const:["Verification","Rounds"] as const,tab,set,"Search result")}
    {tab==="Passes"?<Passes r={r}/>:tab==="Verification"?<Cases r={r} revise={revise}/>:<Rounds r={r}/>}
  </section>;
}
