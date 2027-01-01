"use client";

import {Action} from "@/components/cloud/ui";
import {type Assembly} from "@/domain/studio/assemble";
import {within} from "@/domain/studio/format";
import {number} from "../context";
import {Field,Menu,useChoices} from "../controls";
import type {Condition} from "../conditions";

export type Tuning={path:string;text:string};
export function parseAxes(tuning:Tuning[]){
  return tuning.map(({path,text})=>{
    const values=text.trim().split(/[\s,]+/);
    if(!values.length||values.length>64||values.some(x=>!x||!Number.isFinite(Number(x))))
      throw Error("Enter up to 64 numbers separated by commas for "+path+".");
    return {path,values:values.map(Number)};
  });
}

export function AxisEditor({a,operating,tuning,set}:{
  a:Assembly;operating:Condition[][];tuning:Tuning[];set:(items:Tuning[])=>void;
}){
  const held=new Set(operating.flat().map(c=>c.path));
  const choices=useChoices().controls.filter(c=>!held.has(c.value)&&
    !a.book.family?.slots.some(s=>within(c.value,s.path)));
  const available=choices.find(c=>!tuning.some(axis=>c.value===axis.path));
  const update=(index:number,next:Tuning)=>set(tuning.map((v,i)=>i===index?next:v));
  return <div className="jd-axes st-list">
    <div className="st-strip">
      <h3>Adjustable settings</h3>
      <Action type="button" disabled={!available||tuning.length>=6} onClick={()=>{
        if(available)set([...tuning,{path:available.value,text:""}]);
      }}>Add setting</Action>
    </div>
    {tuning.map(({path,text},i)=><div key={i} className="st-axis">
      <div className="st-strip">
        <small>Installed · {number(a.controls.get(path))}</small>
        <Action type="button" aria-label={"Remove setting "+(i+1)} onClick={()=>set(tuning.filter((_,k)=>i!==k))}>Remove</Action>
      </div>
      <Menu label={"Setting "+(i+1)} value={path} choose={key=>update(i,{path:key,text:""})}
        options={choices.map(c=>({...c,disabled:c.value!==path&&tuning.some(other=>other.path===c.value)}))}/>
      <Field label={"Alternatives "+(i+1)} value={text} placeholder="Separate values with commas"
        onChange={e=>update(i,{path,text:e.target.value})}/>
    </div>)}
    <small>{tuning.length?"The installed value stays available for each setting. Only replacements carry installation cost.":
      "Vary shared settings alongside the replacements. Keep operating conditions separate."}</small>
  </div>;
}
