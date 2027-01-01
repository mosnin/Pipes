"use client";

import {useState} from "react";
import {Action,CloudLink,Jump,State} from "../ui";
import {SurfaceButton} from "@/components/ui/button";
import type {Trace} from "@/domain/cloud/lineage/trace";
import {description,fmt,status,type Selection} from "./layout";
import {dependencies} from "@/domain/cloud/lineage/trace";
import {Input} from "@/components/ui/input";

export function Inspector({t,target,pick,selected,move,previous,toggle}:{
  t:Trace;target:number;pick:(id:number)=>void;selected:Selection;move:(rank:bigint)=>void;
  previous:(show:boolean)=>void;toggle:(id:number)=>void;
}){
  const [typed,edit]=useState("");
  const {nodes,root}=t.frame;
  const {path,count,chosen,before}=selected;
  const v=nodes[target];
  const result=t.rows.find(r=>r.id===target);
  const gone=t.after.distance[target]<0;
  const losses=dependencies(t,target);
  const start="/map?view=trace&focus="+encodeURIComponent(v.key);
  const countMust=path.filter(o=>o.required&&o.id!==root&&o.id!==target).length;
  const go=(n:bigint)=>{move(n);edit("");};
  const valid=/^[1-9][0-9]{0,609}$/.test(typed)&&BigInt(typed)<=count;
  return <aside className="wt-inspect" aria-label="Route inspector">
    <div className="wt-heading">
      <div><small>{description(v)}</small><h2>{v.title}</h2></div>
      {v.state&&<State value={v.state}/>}
    </div>
    <div className="lineage-tools">
      <Jump href={v.href}>Open {v.kind}</Jump>
      <Jump href={start+(t.frame.direction==="impact"?"&direction=origins":"")}>Trace {t.frame.direction==="impact"?"origins":"impact"}</Jump>
    </div>
    {result&&t.exclude.length>0&&<p className="wt-delta" data-outcome={result.status}>
      {status[result.status]} · {result.was} → {gone?"–":result.now} hops · {fmt(result.previous)} → {fmt(result.shortest)} paths
    </p>}
    <div className="wt-pathbar">
      <h3>{before?"Original route":"Shortest route"}</h3>
      {t.exclude.length>0&&!gone&&<Action onClick={()=>{previous(!before);edit("");}}>{before?"Show current":"Show original"}</Action>}
      <small>{countMust} required {countMust===1?"record":"records"} between endpoints</small>
    </div>
    {count>1n&&<form className="wt-rank" onSubmit={e=>{e.preventDefault();if(valid)go(BigInt(typed));}}>
      <span title={String(count)+" shortest routes"}>{fmt(chosen)} / {fmt(count)}</span>
      <Action disabled={chosen===1n} onClick={()=>go(chosen-1n)}>Previous</Action>
      <Action disabled={chosen===count} onClick={()=>go(chosen+1n)}>Next</Action>
      {count>3n&&<>
        <Input density="compact" aria-label="Route number" value={typed} inputMode="numeric" maxLength={610}
          onChange={e=>edit(e.target.value)} placeholder="Rank"/>
        <Action type="submit" disabled={!valid}>Go</Action>
      </>}
    </form>}
    <ol className="wt-route">
      {path.map(({id,links,required},j)=>{
        const n=nodes[id],hidden=t.exclude.includes(id),inner=id!==root&&id!==target;
        return <li key={n.key} data-required={required} data-off={t.after.distance[id]<0}>
          <span>{j}</span>
          <div>
            {j>0&&<small>{links.map(m=>(m.reversed?"← ":"→ ")+m.relation).join(" · ")}</small>}
            <SurfaceButton type="button" surface="lineageAnchor" title={n.key} onClick={()=>pick(id)}>{n.title}</SurfaceButton>
            <small>{n.kind}{inner?(required?" · Every route":" · Alternative exists"):""}</small>
          </div>
          {id!==root&&<Action disabled={!hidden&&t.exclude.length>=16} onClick={()=>toggle(id)}
            aria-label={(hidden?"Restore from route ":"Hide from route ")+description(n)}>{hidden?"Restore":"Hide"}</Action>}
        </li>;
      })}
    </ol>
    <p className="wt-note">→ follows the stored link. ← reverses it. A required record lies on every route, even a longer one.</p>
    {losses.length>0&&<details className="wt-loss">
      <summary>Hiding this record disconnects {losses.length} {losses.length===1?"other record":"others"}</summary>
      {losses.map(id=><SurfaceButton surface="lineageAnchor" type="button" key={id} onClick={()=>pick(id)}>
        {nodes[id].title}<small>{description(nodes[id])}</small>
      </SurfaceButton>)}
    </details>}
    <div className="lineage-tools"><CloudLink className="ref" href={"/map?focus="+encodeURIComponent(v.key)}>Direct links and evidence</CloudLink></div>
  </aside>;
}
