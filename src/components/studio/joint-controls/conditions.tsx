"use client";
import { useRef, useState } from "react";
import { Action, Filter } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { separation } from "@/domain/studio/joint/study";
import { certificate } from "@/domain/studio/joint/record";
import type { Face } from "@/domain/studio/joint/model";
import type { Q } from "@/domain/studio/invariance/fraction";
import { saveFile, toggleList } from "../controls";
import { fraction, unit } from "../invariance/display";
import type { Ready } from "./worker";

const groups=["All","Failed","Binding"] as const;
const names={domain:"Control",initial:"Initial value",rate:"Rate",step:"Euler step",shared:"Shared",output:"Output",pin:"Pin"};
const title=(r:Face)=>r.kind==="shared"?r.name:r.path;
const subtitle=(r:Face)=>[names[r.kind],r.kind==="shared"?(r.path||"root"):r.side,unit(r.unit)].filter(Boolean).join(" · ");

export function Conditions({data,exact,proof,busy,replay}:{
  data:Ready; exact:boolean; proof:boolean; busy:boolean; replay:(id:string)=>void;
}){
  const s=data.result;
  const {problem:p,start,answer,best}=s;
  const fmt=(v:Q)=>fraction(v,exact);
  const [group,pick]=useState<typeof groups[number]>("All");
  const [selected,select]=useState<number>();
  const [query,filter]=useState("");
  const [count,more]=useState(50);
  const side=useRef<HTMLElement>(null);
  const list=useRef<HTMLElement>(null);
  const weights=new Map(answer.dual.map(t=>[t.row,t.multiplier]));
  const all=p.rows.map((_,k)=>k);
  const source=proof?[...weights.keys()]:group==="Failed"?start.failures:group==="Binding"?best?.binding??[]:all;
  const indices=source.filter(k=>!query||[p.rows[k].name,p.rows[k].id,subtitle(p.rows[k])].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const series=indices.slice(0,count);
  const current=selected!==undefined&&series.includes(selected)?selected:
    series.find(k=>start.margins[k].n<0n)??series.at(0);
  const row=current===undefined?undefined:p.rows[current];
  const conflict=current===undefined?undefined:separation(s,current);
  const single=conflict?.single;
  const weight=current===undefined?undefined:weights.get(current);
  const use=(i:number)=>{
    select(i);
    if(side.current&&list.current&&side.current.getBoundingClientRect().top>list.current.getBoundingClientRect().top+20){
      side.current.focus({preventScroll:true});
      side.current.scrollIntoView({block:"start"});
    }
  };
  const download=()=>{
    saveFile("certificate-"+data.file.expected.slice(4,12)+".json",JSON.stringify(certificate(s)));
  };
  return <>
    {proof&&<div className="jc-proof">
      <div>
        <h3>{best?"Certified minimum":"Incompatible requirements"}</h3>
        {answer.status==="optimal"?<p>The weighted rows give cost ≥ <strong>{fmt(answer.cost)}</strong>. A feasible allocation attains that cost.
          The proof uses {weights.size} of {all.length} inequalities.</p>:
          <>
            {single&&<p><strong>{single.path}</strong> must be {single.direction==="upper"?"at most":"at least"} <strong>{fmt(single.required)}</strong> under row #{current}.
              The other supporting rows require {single.direction==="upper"?"at least":"at most"} <strong>{fmt(single.opposing)}</strong>.</p>}
            <p>Multiplying each row by its weight and adding them gives <strong className="jc-contradiction">0 ≤ −{fmt(answer.gap)}</strong>. No allocation satisfies these requirements together.</p>
          </>}
        <details><summary>What this checks</summary>
          <p>Each positive weight multiplies the entire inequality. The control terms cancel against the cost coefficients for a minimum, or against one another for a conflict.
            Equalities can require two inequalities. An omitted row has weight zero.
            The certificate verifies the supplied matrix. Open the replay on the same model to rebuild it.</p>
          <p>{p.work.corners} local corners · {s.work.pivots} pivots · {p.euler?"Euler step "+fmt(p.step)+" "+p.timeUnit+" included":"Continuous limits only"}</p>
          <p>Run <code>python3 scripts/verify-joint.py &lt; certificate.json</code> in the Pipes checkout.</p>
        </details>
      </div>
      <Action onClick={download}>Export certificate</Action>
    </div>}
    <div className="iv-layout jc-conditions">
      <section ref={list} tabIndex={-1}>
        {!proof&&<div className="st-strip">
          {toggleList(groups,group,g=>{pick(g);more(50);},"Limit filter")}
          <Filter label="Find a limit" value={query} change={v=>{filter(v);more(50);}}/>
        </div>}
        <div className="iv-constraint jc-labels"><small>{proof?"Supporting row":"Requirement"} · {indices.length}</small>
          <small>{proof?"Weight":"Current slack"}</small><small>{proof?"Right side":"New slack"}</small></div>
        {series.map(k=>{
          const r=p.rows[k];
          return <SurfaceButton type="button" key={r.id} surface="studioOperatingRow"
            aria-pressed={k===current} data-bad={!proof&&start.margins[k].n<0n} onClick={()=>use(k)}>
            <span><strong>{title(r)}</strong><small>{subtitle(r)} · #{k}</small></span>
            <span>{fmt(proof?weights.get(k)!:start.margins[k])}</span>
            <span>{proof?fmt(r.b):best?fmt(best.margins[k]):"—"}</span>
          </SurfaceButton>;
        })}
        {!indices.length&&<p className="iv-note">{proof?"The objective is zero for every feasible allocation.":"No limits match this selection."}</p>}
        {series.length<indices.length&&<div className="iv-buttons"><Action onClick={()=>more(count+50)}>Show more</Action></div>}
        {!proof&&<p className="iv-note">Slack is the remaining margin after installation error. A negative value violates this limit.
          Rows with identical coefficients on the same face retain the tightest bound. Pins also count as requirements.</p>}
      </section>
      <aside className="iv-side" ref={side} tabIndex={-1}>
        {row&&current!==undefined&&<>
          <div className="st-strip"><h3>Condition #{current}</h3>
            <Action className="iv-return" onClick={()=>{list.current?.focus();list.current?.scrollIntoView({block:"start"});}}>Back to list</Action>
          </div>
          <section>
            <p className="iv-note"><strong>{title(row)}</strong><small>{subtitle(row)}</small></p>
            <div className="iv-cell"><span>Original bound</span><strong>≤ {fmt(row.b.plus(row.reserve))}</strong></div>
            <div className="iv-cell"><span>Reserved for error</span><strong>{fmt(row.reserve)}</strong></div>
            <div className="iv-cell"><span>Adjusted bound</span><strong>≤ {fmt(row.b)}</strong></div>
            {conflict&&<div className="iv-cell"><span>Minimum shortfall</span><strong>{fmt(conflict.shortfall)}</strong></div>}
            {weight&&<div className="iv-cell"><span>Weighted right side</span><strong>{fmt(row.b.times(weight))}</strong></div>}
            <div className="iv-cell" data-bad={start.margins[current].n<0n}><span>Current slack</span><strong>{fmt(start.margins[current])}</strong></div>
            {best&&<div className="iv-cell"><span>Proposed slack</span><strong>{fmt(best.margins[current])}</strong></div>}
            {row.kind==="rate"&&best&&<div className="iv-buttons"><Action disabled={busy} onClick={()=>replay(row.id)}>Compare at this limit</Action></div>}
          </section>
          <div className="st-strip"><h3>Coefficients</h3></div>
          <section>{row.a.map((v,k)=>v.n!==0n&&<div key={k} className="iv-cell"><span>{p.axes[k].path}</span><strong>{fmt(v)}</strong></div>)}
            {row.a.every(v=>!v.n)&&<p className="iv-note">This condition is independent of all controls.</p>}
          </section>
          {row.point&&Object.keys(row.point).length>0&&<>
            <div className="st-strip"><h3>Limiting inputs</h3></div>
            <section>{Object.entries(row.point).map(([k,v])=><div key={k} className="iv-cell"><span>{k}</span><strong>{fmt(v)}</strong></div>)}</section>
          </>}
        </>}
      </aside>
    </div>
  </>;
}
