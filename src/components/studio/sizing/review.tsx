"use client";
import {SurfaceButton} from "@/components/ui/button";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Study} from "@/domain/studio/study";
import type {Summary} from "@/domain/studio/sizing/solve";
import type {Witness} from "@/domain/studio/sizing/inspect";
import {useStudio} from "../context";
import {Field} from "../controls";
import {count,type Setup} from "./config";

export function Cases({current,study,setup,verify,allowed,pinned,canSelect,busy}:{
  current:Witness;study?:Study;setup:Setup;verify:(only:boolean)=>void;
  allowed:boolean;pinned:boolean;canSelect:boolean;busy:boolean;
}){
  const {a,change,save}=useStudio();
  const {design,validation}=setup.cases;
  const match=study?.spec.sizing?.rank===current.rank?study:undefined;
  const selected=match?.candidates[match.selected].architecture?.rank===current.rank;
  const checked=!!match?.spec.validation.length;
  return <div className="st-list sz-pane">
    {match&&<>
      <div className="st-strip">
        <h3 data-result={matchedStatus(match,selected)}>{matchedStatus(match,selected)}</h3>
        <Action onClick={()=>change("Architecture")}>Open experiment</Action>
        <Action onClick={()=>change("Evidence")}>Evidence</Action>
      </div>
      <small>{match.trials.length} simulations · {selected?"Selected rank "+current.rank:"The original was preferred"}</small>
      <div className="sz-comparison">
        <div className="sz-case"><small>Condition</small><small>Installed</small><small>Selected rank</small></div>
        {[...match.spec.design,...match.spec.validation].map((c,i)=>{
          const held=i>=match.spec.design.length;
          const rows=match.trials.filter(r=>r.phase==="finer"&&r.scenario===i);
          return <div className="sz-case" key={i}><span>{held?"Reserved":"Design"} {1+i-(held?match.spec.design.length:0)}
            <small>{describe(c)}</small></span>
            {[0,1].map(id=>{
              const row=rows.find(r=>r.candidate===id),value=row?.observations[match.spec.objective?.reading??0];
              return <span key={id} data-fail={!row?.pair?.ok}>{Number.isFinite(value)?Number(value!.toPrecision(4)):"—"}
                <small>{row?(row.pair?.ok?"Pass":"Review"):"No reading"}</small></span>;
            })}</div>;
        })}
      </div>
      <p>{a.goals[match.spec.objective?.reading??0]?.name??"First measurement"} at the finer step. Pass includes both simulation clocks and all applicable limits.</p>
    </>}
    {!checked&&<>
      <h3>{match?"Reserved cases":"Compare against the original"}</h3>
      <p>Compare both configurations at the original and half step. Keep reserved cases separate from design.</p>
      {!match&&<div className="sz-designs">{design.map((c,i)=>
        <div key={i} className="st-result"><small>Design {i+1}</small><span>{describe(c)}</span></div>)}</div>}
      <div className="st-result"><span>Reserved conditions</span><span>{validation.length}</span></div>
      {!canSelect?<p>Choose a nonzero rank from Cost trade-offs to compare.</p>:!allowed?<p>A design grant is required to run the comparison.</p>:
        !pinned?<Action primary onClick={()=>save("")}>Save version</Action>:
          <div className="st-strip">
            {!match&&<Action disabled={busy} onClick={()=>verify(true)}>Screen only ({4*design.length})</Action>}
            {validation.length>0&&<Action primary disabled={busy} onClick={()=>verify(false)}>Verify rank ({4*(design.length+validation.length)})</Action>}
          </div>}
      {!validation.length&&<small>Add independent validation conditions in Rules to confirm a comparison.</small>}
    </>}
  </div>;
}
function matchedStatus(study:Study,selected:boolean){
  if(!study.spec.validation.length)return "Screening complete";
  return selected&&study.confirmed?"Confirmed":"Unconfirmed";
}
function describe(c:Record<string,number>){
  return Object.entries(c).map(([key,v])=>key+" "+v).join(", ")||"Original conditions";
}
export function Inspector({summary,current,setup,choose,busy,inspect}:{
  summary:Summary;current:Witness;setup:Setup;choose:(rank:string)=>void;busy:boolean;inspect:(path:string)=>void
}){
  const [rank,edit]=useState("");
  const issues=current.rows.filter(r=>!r.local);
  const root=current.rows[0];
  const best=summary.best?.rank===current.rank;
  const header=best?"Least cost":current.rank==="0"?"Installed":"Selected allocation";
  const blockers=summary.blocking;
  return <aside className="sz-summary st-list">
    <div className="st-strip"><h3>{header}</h3><span data-fail={!current.feasible} data-success={current.feasible}>
      {current.feasible?"Feasible":"Out of bounds"}</span></div>
    <div className="st-result"><span>Cost</span><strong data-stat="cost">{count(current.cost)}</strong></div>
    <div className="st-result"><span>Changes</span><span>{current.changes} of {summary.positions}</span></div>
    {setup.policy.fields.map((f,i)=>{
      const rule=setup.policy.rules.find(r=>r.path===""&&r.field===f.id);
      const isAxis=f.id===setup.policy.axis?.field;
      if(!rule&&!isAxis)return null;
      const value=root.values[i],cap=rule?.max;
      const name=setup.policy.rules.some(r=>r.field===f.id&&r.export==="surplus")?"Reserve":f.id;
      return <div className="sz-reading" key={f.id}>
        <div className="st-result"><span>{name}</span><span data-stat={f.id}>{count(value)} {cap!==undefined?" / "+count(cap):""} {f.unit}</span></div>
        {cap!==undefined&&cap>0&&<>
          <div className="sz-meter"><i data-fail={value>cap} style={{width:Math.min(100,Math.max(0,value/cap*100))+"%"}}/></div>
          <small>{count(Math.abs(cap-value))} {f.unit} {cap>=value?"available":"over limit"}</small>
        </>}
      </div>;
    })}
    {issues.length>0&&<div className="sz-issues">
      <h3>{issues.length} failed {issues.length===1?"boundary":"boundaries"}</h3>
      {issues.slice(0,8).map(row=><SurfaceButton key={row.path} onClick={()=>inspect(row.path)}>{row.path||"Whole system"}</SurfaceButton>)}
    </div>}
    {blockers.length>0&&<p>No configuration passes. Inspect {blockers.slice(0,5).map(v=>v||"the shared limits").join(", ")}.</p>}
    <div className="sz-rank">
      <small>Configuration rank</small><code>{current.rank}</code>
      <form onSubmit={e=>{e.preventDefault();if(!busy&&rank){choose(rank);edit("");}}}>
        <Field label="Inspect rank" placeholder="Decimal rank" inputMode="numeric" pattern="0|[1-9][0-9]*" maxLength={72}
          value={rank} onChange={e=>edit(e.target.value)}/>
        <Action disabled={!rank||busy} type="submit">Find</Action>
      </form>
    </div>
    {best&&<p>{count(summary.optimal)} configurations tie for minimum cost.</p>}
    <small>{count(summary.work.joins)} summary combinations · {count(summary.work.states)} stored states</small>
  </aside>;
}
