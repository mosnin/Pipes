"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import type {Stable} from "@/domain/studio/propagation/record";
import {Pages} from "../merge/shared";
import {human,initial,num,position,show} from "./format";

export function Comparison({p,exact,values}:{p:Stable;exact:boolean;values:string[]}){
  return <Pages rows={p.env.states} unit="forecasts" show={rows=>rows.map(({index,high,limit})=>{
    const next=values[index];
    return <div className="pg-forecast" key={index}>
      <b>{position(p,index)}</b><div><small>Current</small>{show(high,exact)}</div>
      <div><small>Forecast</small>{show(next,exact)}</div><div><small>Limit</small>{show(limit,exact)}</div>
    </div>;
  })}/>;
}
export function Changes({p,exact,test,edit}:{p:Stable;exact:boolean;test?:(n:number)=>void;edit?:()=>void}){
  const [id,set]=useState(()=>initial(p));
  const v=p.options[id];
  if(!v)return <div className="st-block">
    <h3>No settings to test</h3>
    <p>Add a setting and an endpoint to the load plan. Each test adjusts one equation and checks every monitored state.</p>
    {edit&&<Action onClick={edit}>Edit settings</Action>}
  </div>;
  const rows=v.forecast??v.end;
  return <div className="pg-layout">
    <section className="pg-states" aria-label="Setting options">
      <div className="pg-line"><h3>Setting</h3><small>Change</small></div>
      {p.options.map((x,i)=><SurfaceButton key={x.path} aria-pressed={id===i} onClick={()=>set(i)} aria-label={"Test "+x.path}>
        <div className="pg-line"><b>{x.path}</b>
          <span>{x.step?exact?x.step:human(100*num(x.step),4)+"%":"—"}</span></div>
        <small>{x.from??"Missing"} → {x.to}</small>
      </SurfaceButton>)}
      <p>Change is the fraction of the move from the current setting to its endpoint. It does not measure cost.</p>
    </section>
    <div className="pg-panel">
      <div className="st-block">
        <div className="pg-line"><h3>{v.path}</h3>
          {test&&v.forecast&&!v.reason&&<Action primary onClick={()=>test(id)}>Preview setting</Action>}</div>
        <div className="pg-stats">
          <div><small>Current</small><b>{v.from??"—"}</b></div>
          <div><small>Endpoint</small><b>{v.to}</b></div>
          <div><small>Threshold</small><b>{show(v.required,true)}</b></div>
          <div><small>Stored value</small><b>{v.value??"—"}</b></div>
        </div>
        {v.row!==undefined&&<p>Changes the rate at {position(p,v.row)}.</p>}
        {v.binding&&<p>Binding limits · {v.binding.map(i=>position(p,i)).join(", ")}.</p>}
        {v.reason?<p data-pg="warn">{v.reason}</p>:<p>The stored value satisfies every declared limit. Preview rebuilds the model and checks the full forecast.</p>}
      </div>
      {rows&&<div className="st-block"><h3>{v.forecast?"At the stored value":"At the endpoint"}</h3>
        <Comparison p={p} exact={exact} values={rows}/>
      </div>}
    </div>
  </div>;
}
