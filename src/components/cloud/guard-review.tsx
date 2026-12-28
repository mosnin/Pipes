"use client";

import {useState} from "react";
import {type Reading,MIN_CALLS,WIDTH} from "@/domain/cloud/metrics";
import {labels,stages,exceeded,eligible,type Totals} from "@/domain/cloud/providers/guard-metrics";
import type {Stage} from "@/domain/cloud/providers/check";
import {Action,percent,State} from "./ui";
import {download} from "./pool/chart";
import "./guard-monitor.css";

function notes(row:Totals|undefined,stage:Stage){
  if(!row)return "No new guarded commands reached this stage in this interval.";
  if(row.unverified>row.missing)return "Access was uncertain. Check the installation and catalog before changing grants.";
  if(row.missing>0)return "A tool was unavailable. Review the required slugs and grants in Connections.";
  if(row.unverified>0)return "Recheck workspace access. The service could not verify all required tools.";
  if(stage==="begin")return "Every checked start had access. A start does not prove delivery.";
  if(stage==="renew")return "Every checked renewal passed. Workers must still respect the lease expiry.";
  return "All guarded claims had access at the check. External work requires a fresh start check.";
}

export function GuardReview({row,limit,current=false,sharing=false,sample=false}:{
  row:Reading;limit:number;current?:boolean;sharing?:boolean;sample?:boolean;
}){
  const [selected,choose]=useState<Stage>();
  const first=stages.find(k=>row.guards?.[k]?.stopped)??stages.find(k=>row.guards?.[k]?.diverted)??stages.find(k=>row.guards?.[k]);
  const focus=selected??first??"claim";
  const info=row.guards?.[focus];
  const shared=!current&&!row.partial&&sharing?eligible(row.guards,MIN_CALLS):undefined;
  const save=()=>download("guarded-dispatch",{
    schema:"fabric1.guarded-dispatch.v1",basis:sample?"sample":"workspace",start:row.start,windowMs:WIDTH,
    partial:row.partial,current,guardPercent:limit,counts:eligible(row.guards,1)??{},external_action_authorized:false
  });
  return <section className="gd-review" aria-label="Guarded dispatch">
    <div className="gd-top">
      <h3>Guarded dispatch</h3>
      <div className="cloud-actions">
        <span>{limit}% stop threshold</span>
        <Action disabled={!first} onClick={save}>Export counts</Action>
      </div>
    </div>
    <div className="gd-rows" role="group" aria-label="Dispatch stage">
      <div className="gd-grid gd-columns" aria-hidden><span>Stage</span><span>Commands</span><span>Stopped</span><span>Stop rate</span><span>Threshold</span></div>
      {stages.map(k=>{
        const t=row.guards?.[k];
        const total=t?.commands??0,stopped=t?.stopped??0;
        const rate=total?stopped/total:0;
        const state=!total?"No data":current?"Open":row.partial?"Partial":total<MIN_CALLS?"Small sample":exceeded(t!,limit)?"Reached":"Below";
        return <Action key={k} className="gd-grid gd-stage" aria-label={"Inspect "+labels[k]} aria-pressed={focus===k}
          onClick={()=>choose(k)}>
          <strong>{labels[k]}</strong>
          <span>{total}</span><span>{stopped}</span>
          <span className="gd-rate"><span>{total?percent(rate):"–"}</span>
            <i aria-hidden data-alert={state==="Reached"}><b style={{width:rate*100+"%"}}/><em style={{left:limit+"%"}}/></i>
          </span>
          <State value={state==="Reached"?"hold":state==="Below"?"passed":"pending"} label={state}/>
        </Action>;
      })}
    </div>
    <div className="gd-inspect" aria-live="polite">
      <div className="gd-top">
        <h3>{labels[focus]} checks</h3>
        <span>{sample?"Sample data":current?"Open interval":shared?.[focus]?"Eligible to share":"Local only"}</span>
      </div>
      {info&&<dl>
        <div><dt>Passed</dt><dd>{info.granted}</dd></div>
        <div><dt>Unavailable</dt><dd>{info.missing}</dd></div>
        <div><dt>Unverified</dt><dd>{info.unverified}</dd></div>
        {focus==="claim"&&<div><dt>Rerouted</dt><dd>{info.diverted}</dd></div>}
      </dl>}
      <p>{notes(info,focus)}</p>
      {focus==="claim"&&<p>One claim may check several tasks. Rerouted means the worker found another eligible task in the same claim.</p>}
    </div>
  </section>;
}
