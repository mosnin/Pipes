"use client";
import {SurfaceButton} from "@/components/ui/button";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Summary} from "@/domain/studio/sizing/solve";
import type {Policy} from "@/domain/studio/sizing/policy";
import {count} from "./config";

export function Tradeoffs({summary,policy,rank,choose,disabled}:{summary:Summary;policy:Policy;
  rank:string;choose:(rank:string)=>void;disabled:boolean}){
  const {frontier}=summary,axis=policy.axis;
  const [offset,move]=useState(()=>Math.max(0,Math.floor(frontier.findIndex(r=>r.rank===rank)/12)*12));
  const top=Math.max(1,...frontier.map(f=>f.cost));
  const visible=frontier.slice(offset,offset+12);
  const f=policy.fields.find(field=>field.id===axis?.field);
  const label=axis&&policy.rules.some(r=>r.field===axis.field&&r.export==="surplus")?"Reserve":f?.id;
  return <div className="st-list sz-pane">
    <h3>Cost trade-offs</h3>
    <p>{f?(axis?.direction==="max"?"Prefer more ":"Prefer less ")+(label??"")+" ("+f.unit+") at the same cost. ":"Minimize cost. "}
      Each row is a distinct trade-off. The last column counts equal-cost choices at that value.</p>
    {!frontier.length?<p>No feasible assignment. Inspect the blocking limits.</p>:
      <div className="sz-trade">
        <div className="sz-trade-row"><small>{label??"Option"}</small><small>Cost</small><small>Choices</small></div>
        {visible.map((row,i)=><SurfaceButton surface="studioTradeoff" type="button" key={row.rank} disabled={disabled}
          data-rank={row.rank} data-cost={row.cost} data-axis={row.value}
          aria-pressed={rank===row.rank} onClick={()=>choose(row.rank)}>
          <span>{f?count(row.value):offset+i+1}</span>
          <span className="sz-bar"><span aria-hidden="true"><i style={{width:(100*row.cost/top)+"%"}}/></span>
            <span>{count(row.cost)}</span></span>
          <span>{count(row.optimal)}</span>
        </SurfaceButton>)}
      </div>}
    {frontier.length>12&&<div className="st-strip"><Action disabled={!offset} onClick={()=>move(offset-12)}>Previous</Action>
      <small>{offset+1}–{offset+visible.length} of {frontier.length}</small>
      <Action disabled={offset+12>=frontier.length} onClick={()=>move(offset+12)}>Next</Action></div>}
  </div>;
}
