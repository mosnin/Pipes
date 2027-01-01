"use client";
import {Fragment} from "react";
import {type Results,fmt,Matrix,Pages} from "./shared";

export function Resources({result:r}:{result:Results}){
  return <>
    <div className="rv-row"><h3>Shared limits</h3><span>Peak demand / limit</span></div>
    {!r.pools.length&&<p className="st-block">No shared pools declared.</p>}
    {!!r.pools.length&&<Matrix title="Resource pool" rows={r.pools.map(p=>({
      label:p.name,key:p.id,note:p.jointOverrun?"Each draft fits separately. The combination exceeds its limit.":p.comparable?p.unit:"Pool or units changed",
      cells:p.entries.map((e,i)=>e?<span key={i} data-flag={e.margin<0||undefined}>{fmt(e.peak)} / {fmt(e.limit)}</span>:"—")
    }))}/>}
    <div className="rv-row"><h3>Installed settings</h3><span>{r.controls.length} affected</span></div>
    <p className="st-block">An instance setting overrides its shared default. Each column shows the value that actually reaches that copy.</p>
    {!r.controls.length&&<p className="st-block">No installed parameter changes.</p>}
    <Pages rows={r.controls} unit="settings" show={items=><Matrix title="Parameter" rows={items.map(c=>({
      key:c.path,label:c.path,note:c.changedDefault?"Shared default changed":"Instance setting changed",
      flag:!["preserved","same"].includes(c.relation),
      cells:c.entries.map((e,i)=>e?<Fragment key={i}>{fmt(e.value)}<small className="rv-source">{e.override?"Set at "+e.override:e.definition+" default"}</small></Fragment>:"—")
    }))}/>}/>
  </>;
}
