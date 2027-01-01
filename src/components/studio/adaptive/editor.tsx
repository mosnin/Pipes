"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {adaptiveSchema,type Adaptive} from "@/domain/studio/format";
import type {Range} from "@/domain/studio/invariance/model";
import {Field,Menu} from "../controls";

const initial=(design:Adaptive)=>({
  depth:String(design.depth),horizon:String(design.horizon),tolerance:String(design.tolerance),
  sensors:design.sensors.map(s=>({path:s.path,cuts:s.cuts.join(", "),cost:String(s.cost),drift:String(s.drift),error:String(s.error)}))
});
type Plan=ReturnType<typeof initial>;
export function PlanEditor({design,inputs,timeUnit,busy,submit}:{design:Adaptive;inputs:Range[];timeUnit:string;busy:boolean;submit:(d:Adaptive)=>void}){
  const [plan,set]=useState<Plan>(()=>initial(design));
  const [warning,warn]=useState("");
  const sensors=plan.sensors;
  const available=inputs.filter(s=>s.lo<s.hi&&!sensors.some(t=>t.path===s.path));
  const edit=(i:number,change:Partial<Plan["sensors"][number]>)=>{
    set({...plan,sensors:sensors.map((s,j)=>i===j?{...s,...change}:s)});
  };
  const check=()=>{
    const numeric=(s:string)=>s.trim()?Number(s):NaN;
    const data=adaptiveSchema.safeParse({depth:numeric(plan.depth),horizon:numeric(plan.horizon),tolerance:numeric(plan.tolerance),
      sensors:sensors.map(s=>({...s,cuts:s.cuts.split(",").map(numeric),cost:numeric(s.cost),drift:numeric(s.drift),error:numeric(s.error)}))});
    if(!data.success)return warn(data.error.issues.slice(0,2).map(i=>i.path.join(".")+" "+i.message).join(" · "));
    warn("");
    submit(data.data);
  };
  return <form onSubmit={e=>{e.preventDefault();check();}} className="ac-editor">
    <div className="st-strip"><h3>Measurement plan</h3><Action primary type="submit" disabled={busy}>Find policy</Action></div>
    <div className="ac-settings">
      <Field type="number" label="Maximum depth" min={0} max={6} step={1} required value={plan.depth} onChange={e=>set({...plan,depth:e.target.value})}/>
      <Field type="number" label={"Refresh within ("+timeUnit+")"} min={0} required value={plan.horizon} onChange={e=>set({...plan,horizon:e.target.value})}/>
      <Field type="number" label="Actuator tolerance" min={0} required value={plan.tolerance} onChange={e=>set({...plan,tolerance:e.target.value})}/>
    </div>
    <div className="st-strip"><h3>Measured inputs</h3><Action disabled={sensors.length>=8||!available.length} onClick={()=>{
      const {path,lo,hi}=available[0];
      set({...plan,sensors:[...sensors,{path,cuts:String(Number((lo/2+hi/2).toPrecision(12))),cost:"1",drift:"0",error:"0"}]});
    }}>Add sensor</Action></div>
    {sensors.map((s,i)=>{
      const range=inputs.find(t=>t.path===s.path);
      const options=range?[range,...available]:[{path:s.path},...available];
      return <fieldset className="ac-sensor" key={s.path} aria-label={"Sensor "+(i+1)}>
        <div className="ac-settings ac-path">
          <Menu label="Input" value={s.path} options={options.map(t=>t.path)} choose={path=>edit(i,{path})}/>
          <div><small>True range</small>{range?range.lo+" – "+range.hi:"Input missing"}</div>
          <Action aria-label={"Remove "+s.path} onClick={()=>set({...plan,sensors:sensors.filter(t=>t!==s)})}>Remove</Action>
        </div>
        <div className="ac-settings ac-inputs">
          <Field label="Thresholds" maxLength={320} required value={s.cuts} onChange={e=>edit(i,{cuts:e.target.value})}/>
          <Field label="Error" type="number" min={0} required value={s.error} onChange={e=>edit(i,{error:e.target.value})}/>
          <Field label={"Drift / "+timeUnit} type="number" min={0} required value={s.drift} onChange={e=>edit(i,{drift:e.target.value})}/>
          <Field label="Read cost" type="number" min={1} step={1} max={100000} required value={s.cost} onChange={e=>edit(i,{cost:e.target.value})}/>
        </div>
      </fieldset>;
    })}
    {warning&&<p className="iv-warning" role="alert">{warning}</p>}
    <p className="iv-note">List up to ten thresholds in increasing order, separated by commas. Use absolute error, drift per time unit and an integer read cost. Zero values assume immediate refresh or perfect precision. A single reading can serve several tests.</p>
  </form>;
}
