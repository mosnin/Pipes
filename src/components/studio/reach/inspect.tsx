"use client";
import type {Proof} from "@/domain/studio/reach/record";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {num} from "../propagation/format";
import {at,explain,format,status,tone,verdict,type Grid} from "./format";
import {ReplayChart,BoundChart,Schedule} from "./chart";

export function Inspect({p,exact,envelope,choose,busy}:{p:Proof;exact:boolean;envelope:boolean;
    choose?:(v:Partial<Grid>)=>void;busy:boolean}){
  const {target,stop}=p.grid;
  const c=p.coordinates[target];
  const v=p.states[target];
  const result=p.path.final[target];
  const horizon=at(p,p.grid.count)+" "+p.unit;
  return <div className="pg-layout">
    <div className="pg-states" role="group" aria-label="Target coordinate">
      <div className="pg-line"><h3>Target</h3><small>Peak / limit</small></div>
      {p.states.map(r=>{
        const max=num(r.peak??r.upper),limit=r.limit?num(r.limit):0;
        const scale=Math.max(max,limit);
        const size=(value:number)=>Number.isFinite(scale)&&scale?100*value/scale+"%":"0%";
        return <SurfaceButton key={r.i} onClick={()=>choose?.({target:r.i})} disabled={!choose||busy}
            aria-label={"Replay "+p.coordinates[r.i].path} aria-pressed={target===r.i}>
          <div className="pg-line"><b>{p.coordinates[r.i].path}</b><span>{format(r.peak??r.upper)} / {format(r.limit)}</span></div>
          <div className="pg-level" data-pg={tone(r.status)}>
            <span style={{width:size(max)}}/>{r.limit&&<i style={{left:size(limit)}}/>}
          </div>
          <small data-pg={tone(r.status)}>{verdict(r)}</small>
        </SurfaceButton>;
      })}
      <p>Upper bounds {p.tail?"over all time":"through "+horizon}. Each replay targets one coordinate.</p>
    </div>
    <div className="pg-panel">
      <div className="st-block">
        <div className="pg-line">
          <h3>{c.path} · {c.unit}</h3>
          {!envelope&&v.hitBy&&choose&&<Action disabled={busy}
            onClick={()=>choose({stop:stop==="first"?"peak":"first"})}>
            {stop==="first"?"Replay to horizon":"First breach"}</Action>}
          {envelope&&<small>{horizon}</small>}
        </div>
        <p>{explain(p)}</p>
        {envelope?<div className="pg-stats">
          <div><small>Varying lower</small><b>{format(v.lower,exact)}</b></div>
          <div><small>Varying upper</small><b>{format(v.upper,exact)}</b></div>
          <div><small>Constant lower</small><b>{format(v.constant,exact)}</b></div>
          <div><small>Constant upper</small><b>{format(v.fixedBound,exact)}</b></div>
        </div>:<div className="pg-stats">
          <div><small>Replay time · {p.unit}</small><b>{at(p,p.path.stop)}</b></div>
          <div><small>Lower bound</small><b>{format(result.low,exact)}</b></div>
          <div><small>Limit</small><b>{format(v.limit,exact)}</b></div>
          <div><small>Input changes</small><b>{p.path.steps.length-1}</b></div>
        </div>}
        {envelope?<BoundChart p={p} exact={exact}/>:<ReplayChart p={p} exact={exact}/>}
      </div>
      {!envelope&&<Schedule p={p} exact={exact}/>}
      <div className="st-block">
        <h3>Peak deviation · {p.tail?"all time":horizon}</h3>
        <div className="lh-dual">
          <div>
            <small>Held constant</small><b>{format(v.constant,exact)} – {format(v.fixedPeak??v.fixedBound,exact)}</b>
            <span data-pg={tone(v.fixedStatus)}>{status[v.fixedStatus]}</span>
          </div>
          <div>
            <small>Free to change</small><b>{format(v.lower,exact)} – {format(v.peak??v.upper,exact)}</b>
            <span data-pg={tone(v.status)}>{status[v.status]}</span>
          </div>
        </div>
        {!exact&&<small>Rounded for display. Choose Fractions for exact comparisons.</small>}
        {v.after&&<p>After {horizon}, the remaining contribution is at most {format(v.after,exact)} {c.unit}.</p>}
      </div>
    </div>
  </div>;
}
