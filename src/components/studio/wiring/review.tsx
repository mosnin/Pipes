import { SurfaceButton } from "@/components/ui/button";
import {useMemo} from "react";
import {Action} from "@/components/cloud/ui";
import type {Proof} from "@/domain/studio/wiring/record";
import type {Candidate,Check} from "@/domain/studio/wiring/study";
import {explain} from "@/domain/studio/wiring/explain";
import type {Book} from "@/domain/studio/format";
import {Menu} from "../controls";
import {reading} from "../context";
import {count,label,load,pins,rank,score,tone,type Modify} from "./format";

type Choice={p:Proof;c:Candidate;select:(row:Candidate)=>void};
export function Candidates({p,c,select,modify}:Choice&{modify?:Modify}){
  const {next,passes,sampled}=p.summary;
  return <aside className="fw-rail" aria-label="Layout ranking">
    <div className="fw-narrow">
      <Menu label="Tested layout" options={p.candidates.map(r=>({
        value:String(r.rank),label:[rank(r),label[r.status],r.objective===undefined?"":score(r)].filter(Boolean).join(" · ")}))}
        value={String(c.rank)} choose={v=>select(p.candidates.find(r=>r.rank===Number(v))!)}/>
    </div>
    <div className="fw-wide">
      <div className="pg-line"><h3>Layouts</h3><small>{passes} of {sampled} pass</small></div>
      <div className="fw-list">
        {p.candidates.map(r=><SurfaceButton key={r.rank} data-rank={r.rank} type="button" title={r.issue??label[r.status]}
          aria-pressed={r.rank===c.rank} aria-label={"Layout "+r.rank} onClick={()=>select(r)}>
          <span>{rank(r)}</span><span data-pg={tone(r.status)}>{label[r.status]}</span>
          <span>{r.objective===undefined?r.misses+" flags":score(r)}</span>
        </SurfaceButton>)}
      </div>
    </div>
    {p.original&&<div className="fw-reference">
      <small>Before wiring</small>
      <div className="pg-line"><b data-pg={tone(p.original.status)}>{label[p.original.status]}</b>
        <span>{score(p.original)}</span></div></div>}
    {next!==null&&modify&&<Action onClick={()=>modify({...p.request,start:next})}>Next from #{count(next)}</Action>}
  </aside>;
}

function Result({r}:{r:Check}){
  return <span className="fw-value" data-pg={r.pass?r.tests?"good":undefined:"warn"}>
    <span>{r.value===undefined?r.tests-r.misses+" / "+r.tests:reading(r.value,r.unit)}</span>
    <small>{r.pass?r.tests?"Pass":"No checks":"Miss"}</small>
  </span>;
}
export function Loads({p,c,book}:{p:Proof;c:Candidate;book:Book}){
  const {dt,unit}=book.time;
  return <div className="st-block">
    <div className="pg-line"><h3>Stress tests</h3><small>Steps of {dt} and {dt/2} {unit}</small></div>
    <div className="fw-trials">
      <div><small>Case</small><small>Step</small><small>Half step</small></div>
      {c.runs.map(({load:i,normal,fine})=><div key={i} data-case={i}>
        <span>{load(p.request,i)}{c.worst===i&&<small>Worst score</small>}</span>
        <Result r={normal}/><Result r={fine}/>
        <details>
          <summary>{normal.issue||fine.issue||"Inspect checks"}</summary>
          {!!i&&<p>{Object.entries(p.request.loads[i-1]).map(([key,value])=>key+" = "+value).join(", ")}</p>}
          {[normal,fine].map((v,j)=><div key={j}>
            <b>{j===0?"Step":"Half step"}</b>
            {v.value!==undefined&&<p>{v.value} {v.unit}{v.time===undefined?"":" at "+v.time+" "+unit}</p>}
            <small>{v.tests-v.misses} / {v.tests} checks · {v.negative} negative stocks · {v.capacity} resource gaps · {v.warnings} warnings</small>
            {v.issue&&<p>{v.issue}</p>}
          </div>)}
        </details>
      </div>)}
    </div>
    {!c.runs.length&&<p>{c.issue||"Simulation stopped before completing the first case."}</p>}
    {p.original&&<details className="fw-before"><summary>Before wiring · {label[p.original.status]} · {score(p.original)}</summary>
      {p.original.runs.map(({load:i,normal,fine})=><p key={i}>{load(p.request,i)} · {reading(normal.value,normal.unit)} / {reading(fine.value,fine.unit)} · {normal.issue||fine.issue||(normal.tests?"Pass":"No checks")}</p>)}
      {p.original.issue&&<p>{p.original.issue}</p>}</details>}
    <p>Each load runs twice. Both runs must clear the measurements, timing, resource limits and numerical checks.</p>
  </div>;
}

export function Explain({p,c,select,modify,readOnly}:Choice&{modify?:Modify;readOnly?:boolean}){
  const {fix,evidence,observed,nearest,excludeMisses}=useMemo(()=>explain(p,c.rank),[p,c]);
  const next=p.candidates.find(v=>v.rank===nearest?.rank);
  const link=(i:number)=>p.sources[c.assignment[i]].path+" → "+p.targets[i].path;
  const s=fix.pick.length;
  return <>
    <div className="st-block st-list">
      <div className="pg-line"><h3>{s?"Force this layout":"Already forced"}</h3><b>{s} new {s===1?"lock":"locks"}</b></div>
      <p>{s?"A smallest set that leaves exactly one legal layout across all "+count(p.summary.total)+" possibilities.":"The existing rules leave one legal layout."}</p>
      {fix.pick.map(i=><div key={i} className="pg-line"><span>{link(i)}</span>{fix.required.includes(i)&&<small>In every minimum</small>}</div>)}
      {s>0&&<div className="pg-line"><small>{count(fix.count)} minimum {fix.count===1?"set":"sets"}</small>
        {modify&&<Action onClick={()=>modify(pins(p.request,c,fix.pick))}>Test with these locks</Action>}</div>}
      {excludeMisses&&excludeMisses.pick.length<s&&<small>{excludeMisses.pick.length} locks suffice to exclude the tested misses alone.</small>}
    </div>
    {nearest&&next&&<div className="st-block st-list">
      <div className="pg-line"><h3>Closest tested {c.status==="pass"?"miss":"pass"}</h3>
        {readOnly?<span>{rank(next)}</span>:<Action onClick={()=>select(next)}>Inspect {rank(next)}</Action>}</div>
      <p>{nearest.changes.length} input changes · {score(next)} {next.issue?"· "+next.issue:""}</p>
      {nearest.changes.map(i=><div key={i} className="pg-line"><span>{p.targets[i].path}</span>
        <span>{p.sources[c.assignment[i]].path} → {p.sources[next.assignment[i]].path}</span></div>)}
    </div>}
    <div className="st-block st-list">
      <div className="pg-line"><h3>Regression tests</h3><small>{observed} observed misses</small></div>
      {!observed?<p>No observed misses to distinguish.</p>:<>
        <p>A smallest set of loads that detected every tested miss. Run these first to catch repeat failures.</p>
        {evidence.pick.map(j=><b key={j}>{load(p.request,j)}</b>)}
        <small>Excludes invalid and unchecked layouts. Keep all cases when testing a new design.</small>
      </>}
    </div>
    <details className="st-block"><summary>Scope and reproducibility</summary>
      <p>Each legal assignment sends exactly one output to each chosen input. Matching units alone cannot rule out equation loops or unmet requirements.</p>
      <p>Results cover the sampled times, inputs and settings in this study. Two step sizes help detect numerical sensitivity. They cannot establish continuous safety or authorize external operations.</p>
      <p>Source · {p.source}</p><p>Report · {p.expected}</p>
    </details>
  </>;
}
