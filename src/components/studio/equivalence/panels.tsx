"use client";
import { SurfaceButton } from "@/components/ui/button";
import {useState} from "react";
import type {Ready} from "./types";
import {Plot,Schedule} from "./chart";
import {Action} from "@/components/cloud/ui";

type Stock=Ready["sources"][number];
const label=(s:Stock)=>s.left.path===s.right.path?s.left.path:s.left.path+" → "+s.right.path;
function name(s:Stock){
  const parts=s.left.path.split(".");
  if(parts.length>1&&parts.at(-1)==="offset")parts.pop();
  return <span title={label(s)}>{parts.join(" / ")}{s.left.path!==s.right.path&&<small>→ {s.right.path}</small>}</span>;
}
const pad=(n:number)=>String(n+1).padStart(2,"0");
export function Matrix({data:r,busy,pick}:{data:Ready;busy:boolean;pick:(i:number,j:number)=>void}){
  const {report,plan}=r.file;
  return <aside>
    <h3>Disturbance test <small>{report.total} pairs</small></h3>
    <div className="eq-addresses">
      {r.sources.map((s,i)=><div key={i}><strong>{pad(i)}</strong>{name(s)}<small>+1 {s.left.unit}</small></div>)}
    </div>
    <div className="eq-grid" tabIndex={0} role="region" aria-label="Response comparisons">
      <table>
        <thead><tr><th scope="col">Reading</th>{r.sources.map((s,i)=><th scope="col" title={label(s)} key={i}>{pad(i)}</th>)}</tr></thead>
        <tbody>{r.readings.map((sensor,j)=><tr key={j}>
          <th scope="row">{name(sensor)}<small>{sensor.left.unit}</small></th>
          {r.sources.map((source,i)=>{
            const cell=report.results[i*r.readings.length+j];
            const value=cell.changes===null?"Same":cell.changes===0?"Fixed":cell.changes===1?"1 shift":cell.changes+" shifts";
            return <td key={i}><SurfaceButton type="button" aria-pressed={i===r.input&&j===r.reading}
              surface={cell.changes===null?"matchEqual":cell.changes?"matchShift":"matchLocal"}
              disabled={busy} aria-label={label(source)+" to "+label(sensor)+" · "+value}
              onClick={()=>pick(i,j)}>{value}</SurfaceButton></td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <p>Same covers every allowed history. Fixed differs in a single regime. A shift counts one handoff.</p>
    <h3>Candidate <small>{r.left} → {r.right} states</small></h3>
    <div className="eq-addresses">
      {[...Object.entries(plan.install),...Object.entries(plan.settings)].map(([k,v])=>
        <div key={k}><span>{k}</span><strong>{v}</strong></div>)}
      {!Object.keys(plan.settings).length&&!Object.keys(plan.install).length&&<div>Unchanged settings and components</div>}
    </div>
  </aside>;
}

export function Proof({data:r}:{data:Ready}){
  const [page,move]=useState(0);
  const hits=new Set<number>();
  let p=r.cause?.id??-1;
  while(p!==-1){hits.add(p);p=r.columns[p].parent;}
  const through=Math.min(page+12,r.columns.length);
  return <section className="eq-proof">
    <h3>Independent responses <small>{r.columns.length} columns</small></h3>
    <p>The checker rebuilt each column and verified every permitted derivative and handoff. Highlighted rows lead to the selected difference.</p>
    <div className="eq-grid" role="region" aria-label="Response derivations" tabIndex={0}><table>
      <thead><tr>{["ID","Regime","From","Operation","Shifts","Order","Gap"].map(s=><th key={s} scope="col">{s}</th>)}</tr></thead>
      <tbody>{r.columns.slice(page,through).map((c,j)=>
        <tr key={j} data-hit={hits.has(page+j)}>
          <th scope="row">{page+j}</th><td>{r.modes[c.mode].name}</td><td>{c.parent<0?"–":c.parent}</td>
          <td>{c.parent<0?"Impulse":r.columns[c.parent].mode===c.mode?"Derivative":"Handoff"}</td>
          <td>{c.changes}</td><td>{c.order}</td><td>{c.gap}</td>
        </tr>)}</tbody>
    </table></div>
    <div className="eq-foot">
      <Action disabled={!page} onClick={()=>move(page-12)}>Previous</Action>
      <span>{page+1}–{through} of {r.columns.length}</span>
      <Action disabled={through===r.columns.length} onClick={()=>move(page+12)}>Next</Action>
    </div>
    <h3>Review reference</h3>
    <p>{r.file.expected}</p>
    <p>Use the same source and settings to verify the downloaded file. The reference checks consistency. It carries no authority.</p>
  </section>;
}
export function Detail({data:r,proof,busy,run}:{data:Ready;proof:boolean;busy:boolean;run:(durations:number[])=>void}){
  const {input:i,reading:j,cause,timed:{trace,issue}}=r;
  const cell=r.file.report.results[i*r.readings.length+j];
  return <div className="eq-detail">
    <h3>Input {pad(i)} → {name(r.readings[j])} <small>{r.readings[j].left.unit}</small></h3>
    {proof?<Proof data={r}/>:<>
      <div className="eq-path">
        <strong>{!cause?"Same response":!cause.changes?"Fixed difference":cause.changes===1?"First difference after one handoff":
          "First difference after "+cause.changes+" handoffs"}</strong>
        {cause&&<ol aria-label="Distinguishing history">{cause.visits.map(({mode},i)=>
          <li key={i}>{r.modes.find(m=>m.id===mode)?.name}</li>)}</ol>}
      </div>
      {trace&&<>
        <Plot data={r} trace={trace}/>
        <p>{!cause?"The plot illustrates one fixed regime. The proof covers every allowed path.":
          trace.separated?"The final intervals are disjoint. The gap is candidate minus original.":
          "This timing does not separate the final intervals. Other durations can still expose the difference."}</p>
        <Schedule data={r} trace={trace} busy={busy} run={run}/>
      </>}
      {issue&&<p>{issue}</p>}
      <h3>Each regime on its own</h3>
      <div className="eq-addresses">{r.modes.map((m,k)=>
        <div key={k}><span>{m.name}</span><small>Rank {r.file.report.ranks[i][k]}</small>
          <strong className={cell.fixed[k]?"eq-equal":"eq-local"}>{cell.fixed[k]?"Same":"Different"}</strong></div>)}</div>
      {cause&&<details><summary>Exact difference · order {cause.order}</summary>
        <p>Derivative orders by visit {cause.visits.map(v=>v.power).join(" → ")}. The original gives {cause.left}, the candidate {cause.right}. Their difference is {cause.gap}. These are derivatives at zero duration. The timed check uses actual holds.</p>
      </details>}
    </>}
    <p>Only changes from each design’s own baseline are compared. Switching times must match and states must carry across handoffs. Check stability, limits and nominal output separately.</p>
  </div>;
}
