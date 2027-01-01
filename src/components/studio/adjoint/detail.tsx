"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {ChevronRight} from "@/components/ui/icon";
import {range,useStudio} from "../context";
import type {Report} from "@/domain/studio/adjoint/review";
import type {Caution} from "@/domain/studio/adjoint/tape";
import {metrics} from "@/domain/studio/adjoint/metrics";
import {prettyUnit} from "@/domain/studio/evaluate";
import {Field,saveFile} from "../controls";
import type {Cursor} from "./cases";
import {TimeChart} from "./charts";
import {n,qty,signed,span} from "./numbers";

const meanings:Record<Caution,string>={
  corner:"At a corner of the equation",
  tie:"Tied branches",
  gate:"The slope depends on the active branch",
  domain:"At a domain boundary",
  table:"On a table breakpoint",
  timing:"Depends on a sampled time gate",
  discrete:"Uses discrete decisions",
  settling:"Initial delays still moving after the last pass"
};
const verdict={
  matched:"Both directions agree",disagreement:"Directions or peak times disagree",flat:"Flat at both sides",
  precision:"Below numerical resolution",discrete:"Whole steps only",budget:"No room for probes",refused:"Probe incomplete"
};

function Evidence({r}:{r:Report}){
  const {check,original:o,refined:f,selected:s}=r;
  const drift=!!f&&Math.abs(f.difference)>.01*Math.max(1e-12,Math.abs(s.slope),Math.abs(f.slope));
  const moved=f&&o.at!==f.at;
  const caution=!!o.ties||!!o.notices.length||!f||!!f.ties||!!f.notices.length||moved||drift||
    !["matched","flat"].includes(check.status);
  const flags=Array.from(new Set([...o.notices,...(f?.notices??[])].map(v=>meanings[v.kind])));
  return <div className="sv-evidence">
    <div className="sv-summary">
      <div><small>Local slope</small><strong>{signed(s.slope)}</strong></div>
      <div><small>Half step</small><strong>{f?signed(f.slope):"Unavailable"}</strong></div>
      <div data-caution={!(["matched","flat"].includes(check.status))}><small>Finite changes</small><strong>{verdict[check.status]}</strong></div>
    </div>
    {caution&&<p className="sv-warn">
      {!!o.ties&&<span>{o.ties+1} samples share this value. The slope uses the first. </span>}
      {!!f?.ties&&<span>{f.ties+1} tied at half step. </span>}
      {drift&&<span>The slope shifts by over 1% at half step. </span>}
      {moved&&<span>The reading moves from {qty(o.at,r.clock)} to {qty(f?.at,r.clock)}. </span>}
      {flags.map(flag=><span key={flag}>{flag}. </span>)}
      {check.reason??r.skipped} Test a finite change before drawing conclusions.
    </p>}
    <details><summary>Check the estimate</summary>
      <p>Local change in {prettyUnit(r.unit)||"the reading"} per unit of {prettyUnit(s.unit)||s.name}.
        The model holds other settings fixed and reuses the same seed. Branch choices can change.</p>
      {check.pairs.length>0&&<table><thead><tr><th>Step</th><th>Left slope</th><th>Right slope</th><th>Peak moved</th></tr></thead>
        <tbody>{check.pairs.map(p=><tr key={p.delta}>
          <td>{n(p.delta)}</td><td>{signed(p.left)}</td><td>{signed(p.right)}</td><td>{p.moved?"Yes":"No"}</td>
        </tr>)}</tbody></table>}
      <p>{o.audit.replayed.toLocaleString("en-US")} values replayed · Largest relative gap {n(o.audit.maxDifference)} ·
        Time sum gap {n(r.steps.gap)} · {n(o.dt)} {r.clock} intervals</p>
      <div className="st-actions">
        <Action onClick={()=>saveFile("fabric1-sensitivity.json",JSON.stringify(r,null,2))}>Export review</Action>
        <Action onClick={()=>saveFile("fabric1-sensitivity-metrics.json",JSON.stringify(metrics(r),null,2))}>Metrics JSON</Action>
      </div>
    </details>
  </div>;
}

type TrialProps=Cursor&{r:Report;run:(change:number)=>void;apply?:()=>void;trace:(goal:number)=>void};
function Findings({r,trace,at}:{r:Report;trace:TrialProps["trace"];at:number}){
  const {a}=useStudio();
  const s=r.trial!.cases[at];
  const [page,set]=useState(0);
  const count=5,start=page*count,rows=s.findings.slice(start,start+count);
  return <div className="sv-findings">
    <div className="sv-line"><h3>{s.name} · {s.fine?"Half step":"Original step"}</h3>
      <small>{s.previous} → {s.passed} of {s.tested} met</small></div>
    {s.issue&&!s.issue.startsWith("Missed ")&&<p>{s.issue}</p>}
    {rows.map(x=>{
      const g=a.goals[x.goal];
      return <SurfaceButton key={x.goal} surface="studioCheckChange" data-status={x.status}
        title="Trace this base measurement with the same setting"
        aria-label={"Trace "+g.name+" on the base system"} onClick={()=>trace(x.goal)}>
        <span>{g.name}<small>{x.status==="lost"?"New miss":x.status==="met"?"Restored":"Still missed"} · {range(g,x.unit)}</small></span>
        <span>{n(x.before)} → {qty(x.after,x.unit)}<ChevronRight/></span>
      </SurfaceButton>;
    })}
    {s.findings.length>count&&<div className="sv-pages">
      <Action disabled={!start} onClick={()=>set(page-1)}>Previous</Action>
      <small>{start+1}–{start+rows.length} of {s.findings.length}</small>
      <Action disabled={start+count>=s.findings.length} onClick={()=>set(page+1)}>Next</Action>
    </div>}
    {rows.length>0&&<p>Select a reading to trace it on the base system.</p>}
  </div>;
}

function Trial({r,run,apply,trace,index,chooseCase,modified}:TrialProps){
  const s=r.selected,t=r.trial;
  const [raw,edit]=useState(String(t?.change??""));
  const delta=Number(raw);
  const enabled=Number.isFinite(delta)&&delta!==0&&(!s.integer||Number.isInteger(delta));
  const current=t&&delta===t.change;
  const first=t?.cases[0];
  return <section className="sv-trial">
    <form onSubmit={e=>{e.preventDefault();if(enabled)run(delta);}}>
      <Field label={s.copies>1?"Change per copy":"Add to setting"} type="number" placeholder={s.integer?"Whole number":"Signed amount"}
        value={raw} onChange={e=>{edit(e.target.value);modified(Number(e.target.value)!==t?.change);}} step={s.integer?1:"any"}/>
      <Action primary type="submit" disabled={!enabled}>Test change</Action>
    </form>
    <p>{enabled?<>New {s.copies>1?"settings":"setting"} <strong>{span(s.low+delta,s.high+delta,s.unit)}</strong>
      {" · "}Linear estimate {qty(r.reading+s.slope*delta,r.unit)}</>:
      "Replay all measurements and saved scenarios on both time steps."}</p>
    {current&&<div className="sv-review" data-state={t.blocked?"blocked":"clear"}>
      <div className="sv-line"><h3>{t.blocked?"Change blocked":"Checks clear"}</h3>
        {first&&<strong>Simulated {qty(first.after,r.unit)}</strong>}</div>
      {t.blocked&&<p role="status">{t.blocked}</p>}
      {t.cases[index]&&<Findings r={r} at={index} trace={trace} key={index}/>}
      {t.cases.length>0&&<table><thead><tr><th>Case</th><th>Step</th><th>Before</th><th>After</th><th>Met</th></tr></thead>
        <tbody>{t.cases.map((c,i)=><tr key={i} data-caution={!!c.issue} data-selected={i===index}>
          <td><SurfaceButton surface="studioReplayName" aria-pressed={i===index}
            aria-label={"Review "+c.name+(c.fine?" half step":" original step")} onClick={()=>chooseCase(i)}>{c.name}</SurfaceButton></td>
          <td>{n(c.fine?r.original.dt/2:r.original.dt)}</td>
          <td>{n(c.before)}</td><td>{n(c.after)}</td><td>{c.passed}/{c.tested}</td>
        </tr>)}</tbody></table>}
      {apply&&<div className="sv-line"><small>Edits the open draft only. Undo is available.</small>
        <Action primary onClick={apply}>Apply to draft</Action></div>}
    </div>}
  </section>;
}

export function Detail({r,run,apply,trace,...cursor}:TrialProps){
  const s=r.selected;
  return <section className="sv-detail" aria-label="Setting details">
    <div className="st-block">
      <div className="sv-line"><h2>{s.name}</h2><strong>{span(s.low,s.high,s.unit)}</strong></div>
      <small>{s.copies>1?s.key+" · "+s.copies+" installed copies":s.path}</small>
      {s.copies>1&&<details className="sv-members"><summary>Contributions by copy</summary>
        <table><thead><tr><th>Installed setting</th><th>Value</th><th>Slope</th></tr></thead>
          <tbody>{r.members.map(x=><tr key={x.path}><td>{x.path}</td><td>{n(x.value)}</td><td>{signed(x.slope)}</td></tr>)}</tbody></table>
      </details>}
      <Evidence r={r}/>
      <TimeChart r={r}/>
    </div>
    <Trial {...cursor} r={r} run={run} apply={apply} trace={trace}/>
  </section>;
}
