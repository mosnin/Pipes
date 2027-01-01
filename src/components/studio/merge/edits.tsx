"use client";
import {useState} from "react";
import {Action,Filter} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {SIDES,type EditRow,type Side} from "@/domain/studio/merge/reconcile";
import {Pages,TITLES} from "./shared";
import type {Sheet} from "./worker";
import type {Controller} from "./use-merge";

const names={left:"Left",right:"Right",same:"Both",combine:"Combined",conflict:"Choose"};
const details={
  "add/add":"Both drafts introduce the same ID with different definitions.",
  "delete/edit":"One draft removes an item that the other edits.",
  "order":"Keep the chosen order. Any extra retained IDs follow in identifier order.",
  identity:"Keep the whole object together when its type or referenced system changes.",
  list:"This list has no unique stable keys. Choose the complete list.",
  field:"Choose a value to override the automatic decision.",
  add:"The new item is included unless you select a version without it.",
  delete:"The item is removed unless you keep a version that contains it."
};
function label(path:string[]){
  return path[0]==="definitions"?path.slice(1):path;
}
function body(v:unknown){
  if(v===undefined)return "Absent";
  return typeof v==="string"?v:JSON.stringify(v,null,2);
}
export function Edits({sheet:s,controller:c}:{sheet:Sheet;controller:Controller}){
  const [only,filter]=useState(s.pending>0);
  const [find,search]=useState(""),[picked,choose]=useState("");
  const changed=s.rows.filter(x=>(!only||x.action==="conflict")&&
    (x.id+" "+x.path.join(" ")).toLowerCase().includes(find.trim().toLowerCase()));
  const active=changed.find(x=>x.id===picked)??changed.find(x=>x.unresolved)??changed[0];
  function decide(row:EditRow,value?:Side){
    const picks={...s.file.picks};
    if(value)picks[row.id]=value;else delete picks[row.id];
    choose(row.id);
    void c.run({books:s.file.books,picks,scenario:s.file.scenario});
  }
  return <div className="rv-dual">
    <section>
      <div className="rv-row rv-filter">
        <Filter label="Filter changes" value={find} change={search}/>
        <Action aria-pressed={only} disabled={!s.conflicts} onClick={()=>filter(!only)}>Conflicts · {s.conflicts}</Action>
      </div>
      {!changed.length&&<p className="st-block">No matching changes.</p>}
      <Pages rows={changed} key={find+only} unit="changes" show={rows=>rows.map(r=>{
        const place=label(r.path);
        return <SurfaceButton surface="revisionLine" aria-pressed={active?.id===r.id} key={r.id} onClick={()=>choose(r.id)}>
          <span className="rv-code">{r.id}</span>
          <span className="rv-item"><strong>{place.at(-1)==="@order"?"Order":place.at(-1)}</strong>
            <small>{place.slice(0,-1).join(" › ")} · {r.detail}</small></span>
          <span data-flag={r.unresolved||undefined}>
            {r.choice?"Kept "+r.choice:names[r.action]}
          </span>
        </SurfaceButton>;
      })}/>
    </section>
    {active&&<section className="rv-side" aria-label="Resolve a change">
      <div className="rv-row"><h3>{active.id} · {label(active.path).join(" › ")}</h3>
        <Action disabled={!active.choice||c.busy} onClick={()=>decide(active)}>Reset</Action></div>
      <p className="st-block">{active.detail==="field"&&active.action==="conflict"
        ?"Both drafts changed this field differently. Choose the value to keep.":details[active.detail]}</p>
      {SIDES.map((side,i)=><div className="rv-choice" key={side}>
        <div className="rv-row"><h3>{TITLES[i]}</h3>
          <Action aria-pressed={active.choice===side} onClick={()=>decide(active,side)}
            disabled={c.busy}>Keep {side}</Action></div>
        <pre>{body(active.values[i])}</pre>
      </div>)}
      <div className="rv-row"><h3>Combined</h3>
        <span data-flag={active.unresolved||undefined}>{active.unresolved?"Choice required":active.choice?"Manual":"Automatic"}</span>
      </div>
      {!active.unresolved&&<pre>{body(active.value)}</pre>}
      {s.pending>0&&s.rows.some(r=>r.unresolved&&r.id!==active.id)&&<div className="rv-row">
        <Action onClick={()=>choose(s.rows.find(r=>r.unresolved&&r.id!==active.id)!.id)}>Next conflict</Action></div>}
    </section>}
  </div>;
}
