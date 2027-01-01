"use client";
import { useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Action } from "@/components/cloud/ui";
import type { Channel } from "@/domain/studio/recourse/channels";
import { broadcast } from "@/domain/studio/recourse/decide";
import { decimal } from "@/domain/studio/invariance/fraction";
import { Field } from "../controls";
import { fraction, unit } from "../invariance/display";
import type { Panel } from "./compare";

function rule(c:Channel,i:number,exact:boolean) {
  const fmt=(x:typeof c.fee)=>fraction(x,exact);
  if(i===0)return "≤ "+fmt(c.cuts[0]);
  if(i===c.cuts.length)return "> "+fmt(c.cuts[i-1]);
  return "("+fmt(c.cuts[i-1])+", "+fmt(c.cuts[i])+"]";
}
function sample(c:Channel,i:number){
  const low=c.cuts[i-1]??c.lo, high=c.cuts[i]??c.hi;
  const middle=low.plus(high).over(decimal(2)).approx();
  if(Number.isFinite(middle) && decimal(middle).cmp(low)>0 && decimal(middle).cmp(high)<=0)return String(middle);
  return String(high.approx());
}

export function Reports({s,exact}:Panel){
  const {trial,solution:r}=s;
  const channels=s.channels.filter(c=>trial.paths.includes(c.path));
  const [v,set]=useState(()=>channels.map(c=>({value:sample(c,0),age:"0"})));
  const [hold,time]=useState("0");
  if(r.status!=="optimal")return <p className="iv-warning">This set has no policy. See Proof for conflicting conditions.</p>;
  const fmt=(x:typeof trial.fee)=>fraction(x,exact);
  const update=(k:number,p:"value"|"age",x:string)=>set(v.map((w,i)=>i===k?{...w,[p]:x}:w));
  const number=(x:string)=>x.trim()?Number(x):NaN;
  const readings=Object.fromEntries(channels.map((c,i)=>[c.path,{value:number(v[i].value),age:number(v[i].age)}]));
  let active:ReturnType<typeof broadcast>|undefined, issue="";
  try{active=broadcast(s,readings,number(hold));}
  catch(error){issue=error instanceof Error?error.message:"Check the readings.";}
  const chosen=r.cells.find(c=>c.key===active?.key);
  return <div className="iv-layout sig-reports">
    <div>
      <div className="st-strip"><h3>Shared readings</h3><small>One broadcast per signal</small></div>
      {channels.map((c,i)=><div key={c.path} className="sig-reading">
        <span><strong>{c.name}</strong>
          <small>{fmt(c.lo)} to {fmt(c.hi)} {unit(c.unit)} · error ±{fmt(c.error)}</small>
          <small>Drift ≤ {fmt(c.drift)} per {s.timeUnit}</small></span>
        <Field type="number" label={"Reading "+c.path} value={v[i].value} onChange={e=>update(i,"value",e.target.value)}/>
        <Field type="number" min={0} label={"Age "+c.path} value={v[i].age} onChange={e=>update(i,"age",e.target.value)}/>
      </div>)}
      {channels.length>0?<div className="sig-reading sig-hold">
        <span>Age and hold use {s.timeUnit} units.<small>Together they can span up to {s.plan.horizon} {s.timeUnit}.</small></span>
        <Field type="number" min={0} label="Hold" value={hold} onChange={e=>time(e.target.value)}/>
        <Action onClick={()=>{time("0");set(v.map(q=>({...q,age:"0"})));}}>Reset ages</Action>
      </div>:<p className="iv-note">This plan commits every control before receiving any reports.</p>}
      <div className="st-strip"><h3>Report combinations</h3><small>Select a row to load sample readings</small></div>
      {r.cells.map(cell=><SurfaceButton surface="studioSignalReport" key={cell.key} aria-label={"Load report "+cell.key}
        aria-pressed={active?.key===cell.key} onClick={()=>{
          set(channels.map((c,i)=>({value:sample(c,cell.bins[i].index),age:"0"})));
          time("0");
        }}>
        <span>{cell.key}</span>
        <span>{cell.bins.map((b,i)=><span key={b.path}>{channels[i].name} {rule(channels[i],b.index,exact)}</span>)}
          {!cell.bins.length&&"All inputs"}</span>
        <strong>{fmt(cell.cost.plus(trial.fee))}<small>with fees</small></strong>
      </SurfaceButton>)}
      <p className="iv-note">A reading at a cut belongs to the lower interval. Error and drift can make adjacent categories cover some of the same true values.</p>
    </div>
    <aside className="iv-side sig-decisions" aria-live="polite">
      <div className="st-strip"><h3>Local decisions</h3><small>{active?.key??"On hold"}</small></div>
      {issue&&<p role="alert" className="iv-warning">{issue}</p>}
      {active&&chosen&&<>
        <div className="iv-cell"><span>Total including fees</span><strong>{fmt(active.total)}</strong></div>
        {active.commands.map(cmd=><div className="iv-cell" key={cmd.control}>
          <span>{cmd.control}<small>{cmd.reports.length?cmd.reports.map(c=>c.path+" ["+c.index+"]").join(" · "):"Fixed"}</small></span>
          <strong>{fmt(cmd.exact)}<small>{unit(cmd.unit)}</small></strong>
        </div>)}
        {chosen.bins.length>0&&<>
          <div className="st-strip"><h3>Possible true inputs</h3><small>Through the horizon</small></div>
          {chosen.bins.map((b,i)=><div className="iv-cell" key={b.path}>
            <span>{b.path}</span><strong>{fmt(b.lo)} to {fmt(b.hi)}<small>{unit(channels[i].unit)}</small></strong>
          </div>)}
        </>}
        {s.decimal?<details>
          <summary>Checked decimal values</summary>
          {active.commands.map(v=><div key={v.control} className="iv-cell"><span>{v.control}</span><strong>{v.decimal}</strong></div>)}
          <p className="iv-note">Rechecked over every category. Extra worst cost after rounding is {fmt(s.decimal.extra)}.</p>
        </details>:<p className="iv-note">Exact solution only. No rounded set passed the recheck.</p>}
      </>}
      <p className="iv-note">These decisions apply to the model. Everyone sharing a signal must use the same report. No control has been sent.</p>
    </aside>
  </div>;
}
