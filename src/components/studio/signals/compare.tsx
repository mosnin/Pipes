"use client";

import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { information, type Search, type Trial } from "@/domain/studio/recourse/search";
import type { Q } from "@/domain/studio/invariance/fraction";
import { fraction } from "../invariance/display";

export type Panel={s:Search;exact:boolean};
export function label(s:Search,t:Trial){
  return t.paths.length?s.channels.filter(c=>t.paths.includes(c.path)).map(c=>c.name).join(" + "):"Fixed controls";
}
function Usage({s,exact}:Panel){
  const info=information(s);
  const fmt=(v:Q)=>fraction(v,exact);
  return s.winner&&info.length>0?<section className="sig-value">
    <div className="st-strip"><h3>Cost of losing a signal</h3><small>Best replacement for each</small></div>
    <div className="sig-compare sig-labels"><span>Signal</span><span>Without</span><span>Increase</span><span>Fee limit</span></div>
    {info.map((v,i)=><div className="sig-compare" key={v.path}>
      <span><strong>{s.channels[i].name}</strong><small>{v.used?"In best set":"Unused"}</small></span>
      <span>{v.without?fmt(v.without):"No plan"}</span>
      <span>{v.loss?fmt(v.loss):"—"}</span>
      <span>{v.boundary?fmt(v.boundary):v.used?"Unbounded":"—"}</span>
    </div>)}
    <p className="iv-note">Each row removes one signal and finds the cheapest remaining plan. The fee limit is where the best set would tie another plan or exhaust its budget. These increases do not add up.</p>
  </section>:null;
}

export function Compare({s,exact,busy,inspect,rules,proof}:{busy:boolean;inspect:(k:string)=>void;rules:()=>void;proof:()=>void}&Panel){
  const {trial:t}=s;
  const fmt=(v:Q)=>fraction(v,exact);
  const amounts=s.trials.flatMap(q=>q.status==="optimal"?[q.total.approx()]:[]);
  const high=Math.max(0,...amounts),low=Math.min(0,...amounts);
  const range=high-low||1;
  const used=s.channels.filter(c=>t.paths.includes(c.path));
  return <div className="iv-layout">
    <div>
      <div className="st-strip"><h3>Signal sets</h3>
        <small>{s.plan.budget===undefined?"No fee ceiling":"Fee ceiling "+s.plan.budget} · Per decision</small>
      </div>
      <div className="sig-set sig-labels"><span>Signals</span><span>Worst cost</span><span>Fees</span><span>Total</span></div>
      {s.trials.map(q=>{
        const active=q.key===t.key, best=q.key===s.winner?.key, ok=q.status==="optimal";
        const name=label(s,q);
        const x=ok?q.total.approx():0;
        return <SurfaceButton surface="studioSignalSet" aria-label={"Inspect "+name} key={q.key}
          disabled={busy||q.status==="over-budget"} aria-pressed={active} data-best={best} onClick={()=>inspect(q.key)}>
          <span><strong>{name}</strong>
            <small>{best&&<em>Best · </em>}{q.status==="over-budget"?"Over budget":q.reports+" "+(q.reports===1?"report":"reports")}</small></span>
          <span>{ok?fmt(q.worst):"—"}</span><span>{fmt(q.fee)}</span>
          <span><strong>{ok?fmt(q.total):q.status==="over-budget"?"—":"Conflict"}</strong>
            {ok&&<i aria-hidden="true"><b style={{left:(Math.min(0,x)-low)/range*100+"%",width:Math.abs(x)/range*100+"%"}}/></i>}</span>
        </SurfaceButton>;
      })}
      <p className="iv-note">The worst cost covers every report, measurement error and drift allowance.
        Fees apply once per decision, even if several teams share a signal.</p>
      <Usage s={s} exact={exact}/>
    </div>
    <aside className="iv-side sig-detail">
      <div className="st-strip"><h3>Selected set</h3><small>{t.key}</small></div>
      <div className="iv-cell"><strong>{label(s,t)}</strong><span>{t.status==="optimal"?fmt(t.total):"Conflict"}</span></div>
      {t.status==="optimal"&&<div className="iv-cell"><span>Mean cost before fees</span><strong>{fmt(t.mean)}</strong></div>}
      <div className="iv-cell"><span>Distinct commands</span><strong>{t.commands}</strong></div>
      <div className="iv-cell"><span>Report combinations</span><strong>{t.reports}</strong></div>
      <div className="st-strip"><h3>Who sees what</h3><small>{s.controls.length} controls</small></div>
      {s.controls.map(q=>{
        const visible=used.filter(c=>c.seenBy.includes(q.path));
        return <div className="iv-cell" key={q.path}>
          <span>{q.path}</span><strong>{visible.length?visible.map(c=>c.name).join(", "):"Fixed"}</strong>
        </div>;
      })}
      <div className="st-strip">{t.status==="optimal"&&<Action primary onClick={rules}>Try readings</Action>}
        <Action onClick={proof}>{t.status==="optimal"?"Inspect proof":"Inspect conflict"}</Action></div>
      <p className="iv-note">The same local observation must produce the same command, even if other teams receive different information. Fixed controls commit in advance.</p>
    </aside>
  </div>;
}
