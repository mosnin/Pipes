"use client";

import {useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import type {Tuning} from "@/domain/studio/tuning/search";
import type {Pass,Pressure,Trial} from "@/domain/studio/tuning/exchange";
import {toggleList} from "../controls";
import {useStudio} from "../context";
import {n,qty,signed} from "../adjoint/numbers";

function find(r:Tuning,p:Pass,i:number):Pressure{
  const fromRun=[...p.conditions,...p.response.rows].find(row=>row.slot===i);
  if(fromRun)return fromRun;
  // A final proposal is replayed on every point even when the budget or
  // revision limit precludes another screen. Only use its own replay.
  if(r.exchange?.passes.at(-1)!==p)return {slot:i};
  const name=r.exchange.points[i].name;
  const index=r.validation.cases.findIndex(x=>!x.fine&&x.name===name);
  const c=r.validation.cases[index];
  const y=r.validation.findings.find(x=>x.case===index&&x.goal===c?.worst);
  return {slot:i,goal:c?.worst,score:c?.score,issue:c?.issue,value:y?.after,
    misses:c?.passed===undefined?undefined:r.checks.length-c.passed};
}

const margin=(x:number|undefined)=>x===undefined?"—":Math.abs(x)<.000001&&x!==0?
  (x>0?"+ε":"−ε"):(x>0?"+":"")+Number((x*100).toPrecision(3))+"%";
const decisions={
  clear:"All remaining conditions passed the original step.",
  limit:"Revision limit reached. Check the full replay below.",
  budget:"Work reserved for verification. The full replay decides the outcome.",
  stalled:"The design search stopped before meeting its targets.",
  invalid:"One or more conditions could not run.",
  protected:"Review the protected behavior in verification.",
  complete:"Every grid condition now guides the design."
};

function Cell({r,p,slot,selected,pick}:{r:Tuning;p:Pass;slot:number;selected:number;pick:(i:number)=>void}){
  const {points}=r.exchange!;
  const label=points[slot]?.name??"Base",x=find(r,p,slot);
  const problem=!!x.misses||!!x.issue;
  const role=p.response.promote===slot?"Added":slot<0?"Base":p.training.includes(slot)?"Design":
    x.score===undefined?"Incomplete":problem?x.misses?"Miss":"Held":"Met";
  return <SurfaceButton surface="studioChallengeCell" data-alert={problem} data-ok={!problem&&x.score!==undefined}
    aria-pressed={selected===slot} onClick={()=>pick(slot)}
    aria-label={label+" · "+role+" · "+margin(x.score)}>
    <span>{margin(x.score)}</span><small>{role}</small>
  </SurfaceButton>;
}

function Levels({r,point}:{r:Tuning;point?:Trial}){
  const {a}=useStudio();
  return <div className="tu-levels">
    {r.request.challenge!.factors.map(f=><div className="tu-line" key={f.path}>
      <small>{f.path}</small><span>{n(point?.changes[f.path]??a.controls.get(f.path))}</span>
    </div>)}
  </div>;
}

function Diagram({r,p,slot,pick}:{r:Tuning;p:Pass;slot:number;pick:(i:number)=>void}){
  const {a}=useStudio(),{points}=r.exchange!;
  const factors=r.request.challenge!.factors;
  const cell=(i:number)=><Cell r={r} p={p} selected={slot} slot={i} pick={pick}/>;
  const [rows,cols]=factors;
  if(factors.length!==2||cols.values.length>4||rows.values.length>6)return <div className="tu-condition-list">
    {points.map(v=><div className="tu-condition" key={v.slot}>
      <div><strong>{v.name}</strong><Levels r={r} point={v}/></div>{cell(v.slot)}
    </div>)}
  </div>;
  const level=(t:Trial,path:string)=>t.changes[path]??a.controls.get(path);
  return <div className="tu-cross">
    <div className="tu-line"><small>↓ {rows.path}</small><small>→ {cols.path}</small></div>
    <table aria-label="Joint operating conditions"><thead><tr><th aria-label="Inputs"/>
      {cols.values.map((v,j)=><th key={j} scope="col">{n(v)}</th>)}
    </tr></thead><tbody>{rows.values.map((v,i)=><tr key={i}>
      <th scope="row">{n(v)}</th>{cols.values.map((w,j)=>{
        const k=points.findIndex(t=>level(t,rows.path)===v&&level(t,cols.path)===w);
        return <td key={j}>{cell(k)}</td>;
      })}
    </tr>)}</tbody></table>
  </div>;
}

function Trace({r,slot,ordinal}:{r:Tuning;slot:number;ordinal:number}){
  const {points,passes}=r.exchange!,point=points[slot];
  const selected=passes[ordinal-1],x=find(r,selected,slot),g=r.checks.find(c=>c.goal===x.goal);
  const label=point?.name??"Base";
  return <div className="tu-findings tu-progress">
    <div className="tu-line"><h3>{label} across passes</h3><small>Original step</small></div>
    <Levels r={r} point={point}/>
    <table className="tu-tests"><thead><tr><th>Pass</th><th>Limit under stress</th><th>Reading</th><th>Miss</th></tr></thead>
      <tbody>{passes.map(p=>{
        const row=find(r,p,slot),c=r.checks.find(v=>v.goal===row.goal);
        return <tr key={p.ordinal} data-current={p.ordinal===ordinal}>
          <td>{p.ordinal}<small>{p.response.promote===slot?"Added next":p.training.includes(slot)||slot<0?"Design":
            p.response.rows.length?"Screen":"Replay"}</small></td>
          <td>{c?.name??"—"}</td><td>{qty(row.value,c?.unit)}</td>
          <td data-alert={!!row.misses||!!row.issue}>{margin(row.score)}</td>
        </tr>;
      })}</tbody>
    </table>
    {g&&<p>Pass {ordinal} · {g.path} · {g.min!==undefined&&"min "+qty(g.min,g.unit)} {g.max!==undefined&&"max "+qty(g.max,g.unit)}</p>}
    {x.issue&&<p data-alert>{x.issue}</p>}
  </div>;
}

export function Passes({r}:{r:Tuning}){
  const e=r.exchange!,passes=e.passes;
  const [index,choose]=useState(0);
  const p=passes[index],promote=p.response.promote;
  const [slot,pick]=useState(p.response.promote??0);
  const labels=passes.map(q=>"Pass "+q.ordinal);
  return <section className="st-block tu-passes" aria-label="Design passes">
    {toggleList(labels,labels[index],label=>{
      const i=labels.indexOf(label);
      choose(i);
      pick(passes[i].response.promote??slot);
    },"Select pass")}
    <div className="tu-line">
      <h3>{promote!==undefined?e.points[promote].name+" joins the design":
        r.status==="eligible"?"Frozen design":"Last proposal"}</h3>
      <small>{p.used} search · {p.response.cost} screen</small>
    </div>
    <p>{promote!==undefined?"This was the largest miss. The next pass restarts with this condition and every previous one.":
      decisions[p.response.decision as keyof typeof decisions]}</p>
    <div className="tu-pass-settings">{p.deltas.map((v,i)=>
      <div key={i} className="tu-line"><small>{r.axes[i].path}{r.axes[i].together?" · all copies":""}</small>
        <span>{signed(v)} → {qty(r.axes[i].value+v,r.axes[i].unit)}</span></div>)}
    </div>
    <Diagram r={r} p={p} slot={slot} pick={pick}/>
    <small>Positive values exceed a limit. Negative values show room inside it. Choose a condition to compare all passes.</small>
    <Trace r={r} slot={slot} ordinal={p.ordinal}/>
    <p>{e.searched} search + {e.screened} screen + {r.reserved} verification = {r.used+r.reserved} of {r.budget} work units.</p>
    <small>Only the frozen proposal sees the reserved cases. Verification checks both time steps on the whole grid. No claim covers values between grid points.</small>
  </section>;
}
