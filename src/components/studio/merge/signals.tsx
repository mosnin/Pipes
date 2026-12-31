"use client";
import {useState} from "react";
import {Action,Filter} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {fmt,Matrix,Pages,type Results} from "./shared";
import type {Grid,SignalRow} from "@/domain/studio/merge/samples";

const reason={
  unexpected:"Neither draft changed this value. The combination did.",
  dropped:"The combined value differs from the change made in the drafts.",
  disagreement:"The drafts require different values at the same time."
};

function Targets({grid}: {grid:Grid}){
  if(!grid.measures.length)return <p className="st-block">The base version has no measurement targets.</p>;
  return <>
    <p className="st-block">The original measurement paths, limits and time windows stay fixed. A dash marks an unavailable reading. A failed limit stays visible even if a draft removed it.</p>
    <Pages rows={grid.measures} unit="targets" show={(items,first)=><Matrix title="Original target" rows={items.map((m,i)=>({
      key:String(i+first),label:m.name,note:[m.path,m.reading,m.from!==undefined?"from "+fmt(m.from):"",m.until!==undefined?"until "+fmt(m.until):"",m.min!==undefined?"≥ "+fmt(m.min):"",
        m.max!==undefined?"≤ "+fmt(m.max):"",m.unit].filter(Boolean).join(" · "),
      flag:!["same","preserved"].includes(m.relation),
      cells:m.values.map((v,j)=><span key={j} data-flag={m.passes[j]===false||!m.retained[j]||undefined}
        title={v===null?"Unavailable":String(v)}>{fmt(v)}{m.passes[j]!==null&&<small className="rv-source">{m.passes[j]?"Pass":"Fail"}</small>}{!m.retained[j]&&<small className="rv-source">Definition changed</small>}</span>)
    }))}/>}/>
  </>;
}
function Detail({row,unit}:{row:SignalRow;unit:string}){
  const {first,bands}=row;
  return <>
    <div className="rv-row"><h3>{row.path}</h3><span>{row.unit}</span></div>
    {first&&bands?<><p className="st-block">{reason[first.reason]}</p>
      <div className="rv-row"><h3>First difference</h3><span>{fmt(first.at)} {unit}</span></div>
      <Matrix title="Sample" rows={[{label:"Value",cells:first.values.map(v=>fmt(v)),key:"value",flag:true}]}/>
      <div className="st-block st-list">
        <h3>Differences over time</h3>
        <div className="rv-bands" role="img" aria-label={row.differences+" differing samples of "+row.samples}>
          {bands.map((n,i)=>{
            const begin=Math.ceil(i*row.samples/bands.length);
            const end=Math.ceil((i+1)*row.samples/bands.length);
            return <span key={i} title={n+" of "+(end-begin)+" samples"}>
              {n>0&&<i style={{height:100*n/(end-begin)+"%"}}/>}</span>;
          })}
        </div>
        <small>{row.differences} of {row.samples} samples differ. Each bar shows the fraction in its interval.</small>
        <p>Largest departure from a required value · {fmt(row.gap??null)} {row.gap===null?"":row.unit}</p>
        <details><summary>Exact sample values</summary><pre>{JSON.stringify({time:first.at,values:first.values},null,2)}</pre></details>
      </div>
    </>:<p className="st-block">{row.status==="incompatible"?"The signal type or unit changed. Match them to compare values.":row.edits+" changed samples preserved across "+row.samples+" comparisons."}</p>}
  </>;
}
function Signals({grid,unit}:{grid:Grid;unit:string}){
  const [key,pick]=useState(""),[find,filter]=useState("");
  const [all,show]=useState(!grid.changed&&!grid.incompatible);
  const rows=grid.signals.filter(r=>(all||r.status==="incompatible"||r.differences)&&r.path.toLowerCase().includes(find.trim().toLowerCase()));
  const active=rows.find(x=>x.path===key)??rows[0];
  return <div className="rv-dual">
    <section>
      <div className="rv-row rv-filter">
        <Filter label="Filter signals" value={find} change={filter}/>
        <Action aria-pressed={all} onClick={()=>show(!all)}>All · {grid.signals.length}</Action>
      </div>
      <Pages key={find+all} rows={rows} unit="signals" show={items=>items.map(s=>
        <SurfaceButton surface="revisionLine" key={s.path} onClick={()=>pick(s.path)} aria-pressed={active===s}>
          <span className="rv-item"><strong>{s.path}</strong><small>{s.status==="incompatible"?"Check units and type":s.differences+" of "+s.samples+" differ"}</small></span>
          <span data-flag={s.differences>0||undefined}>{s.first?.reason??s.status}</span>
        </SurfaceButton>)}/>
      {!rows.length&&<p className="st-block">No matching signals.</p>}
    </section>
    <div className="rv-side">{active&&<Detail row={active} unit={unit}/>}</div>
  </div>;
}

export function Replay({result,targets}:{result:Results;targets:boolean}){
  const {replay}=result;
  const [i,select]=useState(0);
  const g=replay.grids[i]??replay.grids[0];
  return <>
    {replay.reason&&<p className="st-block" role="status">{replay.reason}</p>}
    {g&&<>
      <div className="rv-row rv-wrap">
        <div className="st-actions">
          {replay.grids.map((s,k)=><Action key={s.dt} aria-pressed={g===s} onClick={()=>select(k)}>
            {k?"Half step":"Model step"} · {fmt(s.dt)} {replay.timeUnit}</Action>)}
        </div>
        <span>{g.ticks} instants · {g.samples} signal comparisons · {g.differences} differences</span>
      </div>
      {targets?<Targets grid={g}/>:<Signals key={g.dt} grid={g} unit={replay.timeUnit}/>}
      <p className="st-block">Exact equality at sampled instants can expose rounding effects. Other initial conditions, events and times between samples remain untested.</p>
    </>}
    {!g&&!replay.reason&&<p className="st-block">No numerical signals in this model.</p>}
  </>;
}
