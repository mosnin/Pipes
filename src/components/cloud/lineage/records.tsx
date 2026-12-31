"use client";

import {useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Select} from "@/components/ui/select";
import {Action,Filter,Quiet} from "../ui";
import type {Trace} from "@/domain/cloud/lineage/trace";
import {fmt,status,description} from "./layout";

export function Records({t,target,pick,toggle}:{
  t:Trace;target:number;pick:(id:number)=>void;toggle:(id:number)=>void;
}){
  const [query,search]=useState("");
  const [view,filter]=useState("all");
  const [offset,move]=useState(0);
  const {nodes}=t.frame;
  const candidates=t.rows.filter(r=>{
    if(view==="must"&&!r.loss)return false;
    if(view==="changes"&&r.status==="same")return false;
    if(view==="gone"&&r.status!=="lost")return false;
    const v=nodes[r.id];
    return (v.title+" "+v.key).toLowerCase().includes(query.trim().toLowerCase());
  });
  const page=offset>=candidates.length?0:offset;
  const end=Math.min(candidates.length,page+20);
  return <section className="wt-ledger" aria-label="Traced records">
    <header className="wt-choices">
      <Filter label="Find a linked record" value={query} change={q=>{search(q);move(0);}}/>
      <Select size="sm" aria-label="Filter records" options={[
        {value:"all",label:"All records"},{value:"must",label:"Shared paths"},
        {value:"changes",label:"Changed"},{value:"gone",label:"Disconnected"}
      ]} value={view} onValueChange={v=>{filter(v);move(0);}}/>
    </header>
    <div className="lineage-row wt-labels" aria-hidden>
      <span>Record</span><span>Hops</span><span>Paths</span><span>Loss</span><span>Test</span>
    </div>
    {!candidates.length&&<Quiet>{!t.rows.length?"No linked records in this direction. Try the other direction or change the start.":
      "No records match the current filters."}</Quiet>}
    {candidates.slice(page,end).map(r=>{
      const v=nodes[r.id];
      return <div className="lineage-row" key={v.key} data-active={r.id===target} data-outcome={r.status}>
        <SurfaceButton type="button" surface="lineageInspect" aria-pressed={r.id===target} onClick={()=>pick(r.id)}
          aria-label={"Inspect "+v.title+" "+description(v)} title={v.key}>
          <strong>{v.title}</strong><small>{description(v)}{r.status!=="same"&&<em>{status[r.status]}</em>}</small>
        </SurfaceButton>
        <span title={"Original hops "+r.was}>{r.now<0?"–":r.now}</span>
        <span title={r.shortest+" shortest paths"}>{fmt(r.shortest)}</span>
        <span title="Additional records disconnected if hidden">{r.now<0?"–":r.loss}</span>
        <Action disabled={r.status!=="hidden"&&t.exclude.length>=16}
          aria-label={(r.status==="hidden"?"Restore ":"Hide ")+v.title+" "+description(v)}
          onClick={()=>toggle(r.id)}>{r.status==="hidden"?"Restore":"Hide"}</Action>
      </div>;
    })}
    {candidates.length>20&&<div className="wt-page">
      <Action disabled={page===0} onClick={()=>move(page-20)}>Previous</Action>
      <small>{page+1}–{end} of {candidates.length}</small>
      <Action disabled={end===candidates.length} onClick={()=>move(end)}>Next</Action>
    </div>}
    <p className="wt-note">Paths shows the number of shortest routes. Loss shows how many other records would disconnect if you hid this one.</p>
  </section>;
}
