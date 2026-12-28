"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {Textarea} from "@/components/ui/input";
import {repairSchema,type RepairModel} from "@/domain/studio/repairs/model";
import {Field,saveFile,toggleList} from "../controls";
import {message} from "../context";

const sections=["Hourly rates","Priorities","JSON"] as const;
const read=(v:FormDataEntryValue|null)=>v===null||v===""?Number.NaN:Number(v);
export function Editor({model,apply,cancel}:{model:RepairModel;apply:(s:RepairModel)=>void;cancel?:()=>void}){
  const [section,show]=useState<typeof sections[number]>("Hourly rates");
  const [list,set]=useState(model.policies);
  const [error,warn]=useState("");
  const [raw,draft]=useState("");
  const [dirty,mark]=useState(false);
  function current(form:HTMLFormElement){
    if(raw)return JSON.parse(raw);
    const fd=new FormData(form);
    return {hours:read(fd.get("hours")),reviews:read(fd.get("reviews")),crews:read(fd.get("crews")),
      limitMinutes:fd.get("limit")?read(fd.get("limit")):undefined,
      groups:model.groups.map((g,i)=>({...g,failPerHour:read(fd.get("f"+i)),repairPerHour:read(fd.get("r"+i)),failed:read(fd.get("d"+i))})),
      policies:list};
  }
  function move(i:number,j:number,step:number){
    const priority=list[i].priority.slice();
    [priority[j],priority[j+step]]=[priority[j+step],priority[j]];
    set(list.map((p,k)=>k===i?{...p,priority}:p));
    mark(true);
  }
  const locked=!!raw;
  return <form className="frr-editor" noValidate onChange={()=>mark(true)}
    onSubmit={e=>{
      e.preventDefault();warn("");
      try{
        const req=repairSchema.safeParse(current(e.currentTarget));
        if(!req.success)return warn("Check "+(req.error.issues[0]?.path.join(".")||"the specification")+". "+req.error.issues[0]?.message);
        apply(req.data);
      }catch(e){warn(e instanceof SyntaxError?"Correct the JSON before running the study.":message(e));}
    }}>
    <div className="frr-padded frr-line">
      <h3>Study assumptions</h3>
      <div className="st-actions">
        {cancel&&<Action type="button" onClick={cancel}>{dirty?"Discard edits":"Back to results"}</Action>}
        <Action type="button" onClick={e=>{
          try{saveFile("repair-input.json",JSON.stringify(current(e.currentTarget.form!),null,2));}
          catch{warn("Correct the JSON before saving the inputs.");}
        }}>Save inputs</Action>
        <Action primary type="submit">Run study</Action>
      </div>
    </div>
    {error&&<p className="frr-padded frr-alert" role="alert">{error}</p>}
    <fieldset disabled={locked} className="frr-filters frr-padded">
      <Field name="hours" type="number" label="Horizon (h)" min={1/60} max={8760} defaultValue={model.hours}/>
      <Field name="reviews" type="number" label="Reviews" min={1} max={48} step={1} defaultValue={model.reviews}/>
      <Field name="crews" type="number" label="Crews" min={1} max={192} step={1} defaultValue={model.crews}/>
      <Field name="limit" type="number" label="Limit (min)" min={0} max={525600} defaultValue={model.limitMinutes} placeholder="Optional"/>
    </fieldset>
    {toggleList(sections,section,show,"Study settings")}
    {locked&&<div className="frr-padded frr-line">
      <p>JSON edits take precedence over the fields. Run to apply them.</p>
      <Action type="button" onClick={()=>draft("")}>Clear JSON edits</Action>
    </div>}
    <fieldset disabled={locked} hidden={section!=="Hourly rates"}>
      <div className="frr-padded">
        <p>Enter rates per working part and per assigned crew. Each time to failure or repair is exponential. The initial counts describe a single starting state.</p>
      </div>
      {model.groups.map((g,i)=><div key={g.id} className="frr-group frr-padded">
        <div><strong>{g.name}</strong><details><summary>{g.causes.length} {g.causes.length===1?"cause":"causes"}</summary>
          {g.causes.map(k=><div key={k}>{k}</div>)}</details></div>
        <Field label="Fail / h" aria-label={g.name+" failure rate"} name={"f"+i} type="number" min={0} defaultValue={g.failPerHour}/>
        <Field label="Repair / h" aria-label={g.name+" repair rate"} name={"r"+i} type="number" min={1e-8} defaultValue={g.repairPerHour}/>
        <Field label="Failed" aria-label={g.name+" initially failed"} name={"d"+i} type="number" step={1} min={0} max={g.causes.length} defaultValue={g.failed}/>
      </div>)}
    </fieldset>
    {section==="Priorities"&&<div className="frr-padded frr-rules">
      <p>Move groups within each rule. The next available crew always goes to the highest priority outstanding fault. Use JSON to add or remove rules.</p>
      {list.map((p,i)=><div key={p.id}>
        <h3>{p.name}</h3>
        {p.priority.map((k,j)=>{
          const name=model.groups.find(g=>g.id===k)?.name??k;
          return <div className="frr-line" key={k}><span>{j+1}. {name}</span>
            <div className="st-actions">
              <Action type="button" disabled={locked||j===0} aria-label={"Raise "+name+" in "+p.name} onClick={()=>move(i,j,-1)}>Up</Action>
              <Action type="button" disabled={locked||j===p.priority.length-1} aria-label={"Lower "+name+" in "+p.name} onClick={()=>move(i,j,1)}>Down</Action>
            </div>
          </div>;
        })}
      </div>)}
    </div>}
    {section==="JSON"&&<div className="frr-padded frr-text">
      <div className="frr-line"><p>One entry for each distinct cause. Combine interchangeable parts into a group with a common pair of rates.</p>
        {!raw&&<Action type="button" onClick={e=>draft(JSON.stringify(current(e.currentTarget.form!),null,2))}>Copy fields into editor</Action>}</div>
      <Textarea aria-label="Repair specification" rows={18} spellCheck={false} maxLength={512*1024} value={raw} onChange={e=>draft(e.target.value)} placeholder="Paste a study specification or copy the current fields."/>
    </div>}
    <p className="frr-padded">The first review is at hour zero. Later reviews are equally spaced. Use measured clocks for your system. Neither failure-tree probabilities nor temporary evidence set these rates.</p>
  </form>;
}
