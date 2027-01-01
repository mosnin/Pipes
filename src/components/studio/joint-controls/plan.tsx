"use client";
import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { Input } from "@/components/ui/input";
import { jointSchema, type Joint } from "@/domain/studio/format";
import { collectLimits } from "@/domain/studio/invariance/declarations";
import { useStudio } from "../context";
import { Field, Menu } from "../controls";

type TextControl={path:string;cost:string;lo:string;hi:string;tolerance:string};
const fields=["lo","hi","cost","tolerance"] as const;
const titles={lo:"Low",hi:"High",cost:"Unit cost",tolerance:"Error ±"};
export function Plan({initial,busy,submit}:{initial?:Joint;busy:boolean;submit:(v:Joint)=>void}){
  const {a,change}=useStudio();
  const [controls,replace]=useState<TextControl[]>(()=>initial?.controls.map(c=>({
    path:c.path,lo:String(c.lo),hi:String(c.hi),cost:String(c.cost),tolerance:String(c.tolerance)
  }))??[]);
  const [limits,edit]=useState(()=>initial?.limits.map(l=>({name:l.name,max:String(l.max),
    factors:Object.fromEntries(Object.entries(l.factors).map(([path,v])=>[path,String(v)]))
  }))??[]);
  const [index,select]=useState(0);
  const [euler,set]=useState(initial?.euler??false);
  const [chosen,choose]=useState("");
  const [error,warn]=useState("");
  const reserved=new Set<string>(), installed=new Set<string>();
  try{
    const {tunes,spec}=collectLimits(a);
    for(const q of spec.inputs)reserved.add(q.path);
    for(const q of tunes)installed.add(q.path);
    for(const scope of a.scopes.values())if(scope.path)
      for(const q of scope.definition.joint?.controls??[])installed.add(scope.path+"."+q.path);
  }catch{/* Validated by the independent worker on submit. */}
  const options=[...a.controls.keys()].filter(k=>!reserved.has(k)&&!controls.some(c=>c.path===k));
  const path=options.includes(chosen)?chosen:options[0];
  const limit=limits[index];
  const update=(change:Partial<typeof limit>)=>edit(limits.map((l,i)=>i===index?{...l,...change}:l));
  const add=()=>{
    const value=a.controls.get(path)!,size=Math.max(1,Math.abs(value));
    replace([...controls,{path,lo:String(value-size),hi:String(value+size),cost:"1",tolerance:"0"}]);
    choose("");
  };
  const remove=(id:string)=>{
    replace(controls.filter(c=>c.path!==id));
    edit(limits.map(l=>({...l,factors:Object.fromEntries(Object.entries(l.factors).filter(([k])=>k!==id))})));
  };
  function check(){
    const number=(v:string)=>v.trim()?Number(v):NaN;
    const parsed=jointSchema.safeParse({
      controls:controls.map(c=>({path:c.path,cost:number(c.cost),lo:number(c.lo),hi:number(c.hi),tolerance:number(c.tolerance)})),
      limits:limits.map(l=>({name:l.name,max:number(l.max),
        factors:Object.fromEntries(Object.entries(l.factors).filter(([,v])=>v.trim()&&number(v)!==0).map(([k,v])=>[k,number(v)]))})),
      euler
    });
    if(!parsed.success)return warn(parsed.error.issues.slice(0,2).map(i=>i.path.join(".")+" · "+i.message).join(" / "));
    warn("");
    submit(parsed.data);
  }
  return <form className="jc-plan" onSubmit={e=>{e.preventDefault();check();}}>
    <div className="st-strip">
      <h3>Control plan</h3>
      <div className="st-actions">
        <Action disabled={busy} onClick={()=>change("Invariance")}>Edit operating limits</Action>
        <Action primary type="submit" disabled={busy||!controls.length}>Check plan</Action>
      </div>
    </div>
    <p className="iv-note">Set the usable range, cost per unit and maximum absolute error for each independent control.
      Installed ranges come from components. A new plan starts with no pins.</p>
    <div className="jc-edit-tools">
      {path&&<><Menu label="Available control" options={options} value={path} choose={choose}/>
        <Action disabled={busy||controls.length>=48} onClick={add}>Add control</Action></>}
      <Action aria-pressed={euler} disabled={busy} onClick={()=>set(!euler)}>Euler step {euler?"on":"off"}</Action>
    </div>
    <div className="jc-edit-line jc-captions">
      <span>Control</span>{fields.map(k=><span key={k}>{titles[k]}</span>)}<span/>
    </div>
    {controls.map((c,i)=><div className="jc-edit-line" key={c.path}>
      <span><strong>{c.path}</strong><small>Current {a.controls.get(c.path)??"missing"}</small></span>
      {fields.map(k=><label key={k}>
        <small>{titles[k]}</small>
        <Input density="compact" type="number" step="any" required aria-label={titles[k]+" "+c.path}
          min={k==="tolerance"?0:undefined} value={c[k]} disabled={busy||((k==="lo"||k==="hi")&&installed.has(c.path))}
          onChange={e=>replace(controls.map((q,j)=>i===j?{...q,[k]:e.target.value}:q))}/>
      </label>)}
      {installed.has(c.path)?<small>Installed</small>:<Action disabled={busy} onClick={()=>remove(c.path)}>Remove</Action>}
    </div>)}
    <div className="st-strip"><h3>Shared limits · {limits.length}</h3>
      <Action disabled={busy||limits.length>=128||!controls.length} onClick={()=>{
        select(limits.length);edit([...limits,{name:"Limit "+(limits.length+1),max:"1",factors:{}}]);
      }}>Add limit</Action>
    </div>
    <p className="iv-note">Select one limit to edit. Each coefficient multiplies an installed value. The sum, including adverse errors, must stay at or below the maximum.
      Empty coefficients count as zero. A minimum uses a negative coefficient and a negative maximum.</p>
    {limit&&<>
      <div className="jc-edit-tools">
        <Menu label="Shared limit" value={String(index)} options={limits.map((l,k)=>({value:String(k),label:l.name||"Limit "+(k+1)}))} choose={v=>select(Number(v))}/>
        <Field label="Limit name" value={limit.name} required maxLength={120} onChange={e=>update({name:e.target.value})}/>
        <Field label="Maximum" type="number" value={limit.max} required onChange={e=>update({max:e.target.value})}/>
        <Action disabled={busy} onClick={()=>{edit(limits.filter((_,k)=>k!==index));select(0);}}>Remove limit</Action>
      </div>
      <div className="jc-factors">
        {controls.map(c=><Field key={c.path} label={c.path} type="number" placeholder="0" value={limit.factors[c.path]??""}
          onChange={e=>update({factors:{...limit.factors,[c.path]:e.target.value}})}/>)}
      </div>
    </>}
    {error&&<div className="iv-warning" role="alert">{error}</div>}
    <div className="iv-buttons">
      <Action disabled={busy||!controls.length} primary type="submit">Analyze changes</Action>
    </div>
  </form>;
}
