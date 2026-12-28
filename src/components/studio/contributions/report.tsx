"use client";

import { useMemo, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Download } from "@/components/ui/icon";
import { applySettings } from "@/domain/studio/composition";
import type { Explained } from "@/domain/studio/contributions/model";
import { orderPlan } from "@/domain/studio/contributions/orders";
import { prettyUnit } from "@/domain/studio/evaluate";
import { saveFile } from "../controls";
import { readings, useStudio } from "../context";
import { Cases } from "./cases";
import { Division } from "./division";
import { History } from "./history";
import { format, signed, title } from "./display";

export const tabs=["Parts","Interactions","Over time","Cases","Settings"] as const;
export type Tab=typeof tabs[number];
export type TabProps={page:Tab;visit:(page:Tab)=>void};

export function Summary({r,visit}:{r:Explained;visit:(page:Tab)=>void}) {
  const {a}=useStudio();
  const {result:x,quote:q,unit}=r;
  return <div className="cc-summary">
    <div className="cc-target">
      <small>{readings[q.spec.reading]} · {prettyUnit(unit)||"unitless"}</small>
      <strong>{title(a,q.spec.target)}</strong>
      <code>{q.spec.target}{q.spec.exercise&&" · "+q.spec.exercise}</code>
    </div>
    <div><small>Baseline</small><strong>{format(x.baseline)}</strong></div>
    <div><small>Proposal</small><strong>{format(x.changed)}</strong></div>
    <div><small>Change</small><strong>{signed(x.delta)}</strong></div>
    <SurfaceButton className="cc-count" onClick={()=>visit("Cases")} aria-label="Review simulated cases">
      <span>{q.cases} cases · {q.calls} runs</span>
      <span className={r.missed?"cc-warning":""}>{r.missed?r.missed+" with misses":"No misses recorded"}</span>
    </SurfaceButton>
  </div>;
}

export function Breakdown({r,page,visit}:{r:Explained}&TabProps) {
  const {a,update,plot,rehearse}=useStudio();
  const [parent,go]=useState("");
  const [focus,select]=useState("");
  const [index,open]=useState(0);
  const [back,returnTo]=useState<Tab>();
  const [review,confirm]=useState(false);
  const plan=useMemo(()=>orderPlan(r.quote.changes.map(c=>c.path),r.quote.spec.hierarchy),[r]);
  const route=parent?parent.split(".").map((_,i)=>parent.split(".").slice(0,i+1).join(".")):[];
  const enter=(path:string)=>{go(path);select("");};
  const inspect=(at:number)=>{open(at);returnTo(page);visit("Cases");};
  const s=r.stability;
  const spec=r.quote.spec;
  const apply=()=>{
    if (update(()=>applySettings(a,spec.changes),"Applied settings to the draft","Behavior","")){
      plot(spec.target);
      rehearse(spec.exercise??"");
    }
  };
  return <>
    {page!=="Cases"&&<div className="cc-folder">
      <nav aria-label="Changed systems">
        {["",...route].map((p,i)=><span key={p}>{i>0&&<span> / </span>}
          <SurfaceButton aria-current={p===parent?"location":undefined} title={p||a.root.name} onClick={()=>enter(p)}>
            {title(a,p)}
          </SurfaceButton></span>)}
      </nav>
      <small>{BigInt(r.quote.orders).toLocaleString("en-US")} {spec.hierarchy==="flat"?"unrestricted":"nested"} sequences · {r.quote.changes.length} settings</small>
    </div>}
    {page==="Parts"||page==="Interactions"?<Division key={page+":"+parent} r={r} parent={parent} focus={focus}
      select={select} plan={plan} enter={enter} open={inspect} joint={page==="Interactions"}/>:
      page==="Over time"?<History r={r} parent={parent} focus={focus} select={select}/>:
      <Cases r={r} index={index} open={open} back={back?()=>visit(back):undefined}/>}
    <div className="cc-flex cc-footer">
      <details>
        <summary>Check precision</summary>
        <dl>
          <dt>Largest drift on the clock or statistic</dt><dd>{format(100*s.maxDrift)}%</dd>
          <dt>Share drift</dt><dd>{format(100*s.maxShareDrift)}%</dd>
          <dt>Interaction drift</dt><dd>{format(100*s.maxPairDrift)}%</dd>
          <dt>Drift limit</dt><dd>{format(100*spec.tolerance)}%</dd>
          <dt>Largest reconciliation error</dt><dd>{format(r.result.error)} {prettyUnit(r.unit)}</dd>
        </dl>
        <p>Halving the time step checks numerical sensitivity. The result depends on the selected model and settings.</p>
      </details>
      <Action onClick={()=>saveFile("proposed-system.json",JSON.stringify(applySettings(a,spec.changes),null,2))}>
        <Download/>Export proposal</Action>
      <Action onClick={()=>confirm(!review)}>{review?"Cancel":"Review draft"}</Action>
    </div>
    {review&&<div className="cc-notes cc-review">
      <h3>Apply {r.quote.changes.length} settings to the open draft?</h3>
      <p>{r.cases[1].flags.criteria||r.cases[1].flags.missed?"The proposal missed checks. Review the case before proceeding.":"The proposal has no recorded misses."} You can undo this edit. Saving and publishing are separate steps.</p>
      <div className="cc-flex">
        <Action onClick={()=>{confirm(false);open(1);visit("Cases");}}>Inspect proposal</Action>
        <Action primary onClick={apply}>Apply to draft</Action>
      </div>
    </div>}
  </>;
}
