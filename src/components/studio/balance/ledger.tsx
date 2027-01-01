"use client";

import { useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import type { Audit, Entry, Segment } from "@/domain/studio/boundary/audit";
import { useStudio } from "../context";
import { toggleList } from "../controls";
import { precise, signed } from "./diagram";

export type Target = {flow?:string;stage?:string;kind?:string};
const directions=["Boundary","All","Internal"] as const;
const stockTypes=["All","Stock","In transit"] as const;

export function Stores({b,target}:{b:Audit;target?:Target}){
  const {select}=useStudio();
  const [kind,choose]=useState<typeof stockTypes[number]>(()=>target?.kind==="transit"?"In transit":target?.kind==="stock"?"Stock":"All");
  const [key,pick]=useState("");
  const rows=b.entries.filter(e=>kind==="All"||e.kind===(kind==="Stock"?"stock":"transit"));
  const active=rows.find(e=>e.path===key)??rows[0];
  return <section className="sb-table">
    {toggleList(stockTypes,kind,choose,"Inventory type")}
    {active?<><div className="sb-table-scroll">
      <table aria-label="Inventory ledger"><thead><tr><th>Location</th><th>Start</th><th>In</th><th>Out</th><th>Direct</th><th>End</th><th>Change</th><th>Peak gap</th></tr></thead>
        <tbody>{rows.map(e=><tr key={e.path} data-chosen={active===e}>
          <th scope="row"><SurfaceButton aria-pressed={active===e} surface="balancePick" onClick={()=>pick(e.path)} title={e.path}>
            <b>{e.name}{e.kind==="transit"?" · Transit":""}</b><small>{e.path}</small></SurfaceButton></th>
          {[e.opening,e.received,e.sent,e.adjustment,e.closing,e.closing-e.opening,e.error].map((x,i)=>
            <td key={i} title={String(x)} data-alert={i===6&&!e.consistent}>{i===5?signed(x):precise(x)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <div className="sb-detail">
      <b>{active.path}</b>
      <span>Low {precise(active.low)} · High {precise(active.high)}</span>
      <span>Peak gap {precise(active.error)} at step {active.at}</span>
      <SurfaceButton surface="balanceLink" onClick={()=>select(active.path)}>Locate in model</SurfaceButton>
    </div></>:<p className="sb-none">No matching storage in this selection.</p>}
  </section>;
}

const code=(s:Segment)=>s.flow+":"+s.stage;
export function Transfers({b,target}:{b:Audit;target?:Target}){
  const {select}=useStudio();
  const [mode,choose]=useState<typeof directions[number]>(target?.kind==="more"?"All":"Boundary");
  const [key,pick]=useState((target?.flow??"")+":"+(target?.stage??""));
  const items=b.sections.filter(s=>mode==="All"||(mode==="Boundary")===(s.crossing!=="internal"));
  const active=items.find(s=>code(s)===key)??items[0];
  const rows=active&&items[0]!==active&&key===code(active)&&target?.flow===active.flow
    ?[active,...items.filter(s=>s!==active)]:items;
  return <section className="sb-table">
    {toggleList(directions,mode,choose,"Transfer locations")}
    {active?<><div className="sb-table-scroll">
      <table aria-label="Transfer ledger"><thead><tr><th>Transfer</th><th>Stage</th><th>Direction</th><th>Forward</th><th>Reverse</th><th>Net</th></tr></thead>
        <tbody>{rows.map(s=><tr key={code(s)} data-chosen={active===s}>
          <th scope="row"><SurfaceButton aria-pressed={active===s} surface="balancePick" onClick={()=>pick(code(s))} title={s.flow}>
            <b>{s.name}</b><small>{s.flow}</small></SurfaceButton></th>
          <td>{s.stage}</td><td>{s.crossing}</td>
          {[s.moved.forward,s.moved.reverse,s.moved.net].map((v,i)=><td key={i} title={String(v)}>{precise(v)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <div className="sb-detail">
      <div>{[active.from,active.to].map((p,i)=><span key={i}>{i?" → ":""}
        <SurfaceButton surface="balanceLink" onClick={()=>select(p.path)}>{p.path}{p.kind==="transit"?" (in transit)":""}</SurfaceButton>
      </span>)}</div>
      <span>Reverse counts steps with negative movement.</span>
    </div></>:<p className="sb-none">No transfers in this group. Check All to see every leg.</p>}
  </section>;
}

export function Discrepancy({b}:{b:Audit}){
  if(b.totals.consistent)return null;
  const faults=b.entries.filter(e=>!e.consistent).sort((a:Entry,c:Entry)=>c.error-a.error);
  const first=faults[0];
  return <p className="sb-issue" role="alert">
    {first&&<span>{faults.length} unresolved. Largest gap at {first.path}, step {first.at} ({precise(first.error)}). </span>}
    {b.totals.linkGap>0&&<span>Direct transfers differ by up to {precise(b.totals.linkGap)}. </span>}
    Review the ledger before interpreting the result.
  </p>;
}
