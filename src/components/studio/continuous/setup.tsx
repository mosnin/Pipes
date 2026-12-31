"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {Dismiss} from "@/components/ui/icon";
import {Field,Menu,Segments} from "../controls";
import {useStudio} from "../context";
import {unitOf} from "@/domain/studio/evaluate";
import {paths,type Preset} from "@/domain/studio/continuous/examples";
import type {Plan} from "@/domain/studio/continuous/model";

type Props={plan:Plan;edit:(p:Plan)=>void;preset:string;choices:Preset[];choose:(p:Preset)=>void};
type Section="Limits"|"Held"|"Starts"|"Rates"|"Fixed";
const groups:Record<Exclude<Section,"Fixed">,"targets"|"inputs"|"starts"|"rates">={
  Limits:"targets",Held:"inputs",Starts:"starts",Rates:"rates"
};
const hints:Record<Section,string>={
  Limits:"Check each selected output for the entire horizon. Leave one side blank for a single limit.",
  Held:"Pick each constant once. All its connections use that same value for the whole run.",
  Starts:"Add an error to a stock after computing all initial values.",
  Rates:"Each rate is multiplied by a signal between −1 and 1. Give rates the same channel to couple them. Blank channels are independent per stock.",
  Fixed:"Override an installed setting for this check only. Remove it here before using a range."
};
const replace=<T,>(list:T[],index:number,patch:Partial<T>)=>list.map((x,i)=>i===index?{...x,...patch}:x);
function NumberBox({label,value,set,optional}:{label:string;value?:number;set:(value:number)=>void;optional?:boolean}){
  return <Field label={label} type="number" value={Number.isFinite(value)?value:""} placeholder={optional?"No limit":""}
    onChange={event=>set(event.currentTarget.valueAsNumber)}/>;
}
function Remove({label,remove}:{label:string;remove:()=>void}){
  return <SurfaceButton surface="icon" type="button" title={"Remove "+label} aria-label={"Remove "+label} onClick={remove}><Dismiss/></SurfaceButton>;
}
const grids=[4,8,16,32,64,128,256,512,1024,2048,4096];
export function Setup({plan:p,edit,preset,choices,choose}:Props){
  const {a}=useStudio(),{states,constants,outputs}=paths(a);
  const [tab,change]=useState<Section>("Limits");
  const {settings,rates,inputs,targets,starts}=p;
  const fixed=Object.keys(settings);
  const key=tab==="Fixed"?undefined:groups[tab];
  const list=key?p[key]:fixed;
  const candidates=tab==="Limits"?outputs:tab==="Held"||tab==="Fixed"?constants:states;
  const available=(current?:string)=>candidates.filter(x=>current===x||(tab==="Rates"||
    (tab==="Limits"?!targets.some(v=>v.path===x):tab==="Starts"?!starts.some(v=>v.path===x):
    !fixed.includes(x)&&!inputs.some(v=>v.path===x))));
  const options=(current?:string)=>available(current).map(path=>{
    const u=unitOf(a,path);
    return {value:path,label:path+(u?" · "+u:"")};
  });
  const next=tab==="Rates"?states.find(x=>!rates.some(v=>v.state===x))??states[0]:available()[0];
  const caps={Limits:8,Fixed:128,Held:16,Starts:16,Rates:32};
  function add(){
    if(!next)return;
    const base=a.controls.get(next)??0;
    const spread=Math.max(.1,Math.abs(base)*.1);
    if(tab==="Limits")edit({...p,targets:[...targets,{path:next,hi:1}]});
    if(tab==="Fixed")edit({...p,settings:{...settings,[next]:base}});
    if(tab==="Starts")edit({...p,starts:[...starts,{path:next,lo:-.1,hi:.1}]});
    if(tab==="Held")edit({...p,inputs:[...inputs,{path:next,lo:base-spread,hi:base+spread}]});
    if(tab==="Rates")edit({...p,rates:[...rates,{state:next,rate:1}]});
  }
  return <div className="ct-setup">
    <div className="st-block ct-flow">
      <Menu label="Case" options={[...choices.map(x=>({label:x.label,value:x.key})),
        ...(!preset?[{label:"Custom",value:"custom",disabled:true}]:[])]} value={preset||"custom"} choose={k=>{
          const c=choices.find(x=>x.key===k);
          if(c){change("Limits");choose(c);}
        }}/>
      <div className="ct-pair">
        <NumberBox label={"Horizon ("+a.book.time.unit+")"} value={p.duration} set={duration=>edit({...p,duration})}/>
        <Menu label="Intervals" options={grids.map(String)} value={String(p.intervals)} choose={v=>edit({...p,intervals:Number(v)})}/>
      </div>
      <small>{inputs.length} held ranges · {starts.length} starts · {rates.length} rates · {fixed.length} fixed</small>
    </div>
    <Segments label="Conditions" values={["Limits","Held","Starts","Rates","Fixed"]} value={tab} onChange={change}/>
    <div className="ct-hint">{hints[tab]}</div>
    {tab==="Fixed"&&fixed.map((path,i)=><div key={path} className="ct-edit">
      <div className="ct-remove">
        <Menu label={"Setting "+(i+1)} options={options(path)} value={path} choose={v=>
          edit({...p,settings:Object.fromEntries(fixed.map(k=>k===path?[v,a.controls.get(v)??0]:[k,settings[k]]))})}/>
        <Remove label={path} remove={()=>edit({...p,settings:Object.fromEntries(Object.entries(settings).filter(([k])=>k!==path))})}/>
      </div>
      <NumberBox label="Value" value={settings[path]} set={v=>edit({...p,settings:{...settings,[path]:v}})}/>
    </div>)}
    {tab==="Rates"&&rates.map(({state,rate,channel},i)=><div className="ct-edit" key={i}>
      <div className="ct-remove">
        <Menu label={"Stock "+(i+1)} options={options(state)} value={state} choose={v=>edit({...p,rates:replace(rates,i,{state:v})})}/>
        <Remove label={state} remove={()=>edit({...p,rates:rates.filter((_,j)=>j!==i)})}/>
      </div>
      <div className="ct-pair">
        <NumberBox label="Signed rate" value={rate} set={v=>edit({...p,rates:replace(rates,i,{rate:v})})}/>
        <Field label="Channel" placeholder="Independent" maxLength={48} value={channel??""} onChange={e=>
          edit({...p,rates:replace(rates,i,{channel:e.target.value||undefined})})}/>
      </div>
      <small>{unitOf(a,state)||"State units"} per {a.book.time.unit}</small>
    </div>)}
    {key&&key!=="rates"&&p[key].map(({path,lo,hi},i)=>{
      const range=key!=="targets";
      const patch=(v:{path?:string;lo?:number;hi?:number})=>{
        if(key==="targets")edit({...p,targets:replace(targets,i,v)});
        else edit({...p,[key]:replace(p[key],i,v)});
      };
      return <div className="ct-edit" key={i}>
        <div className="ct-remove">
          <Menu label={(range?"Range ":"Output ")+(i+1)} options={options(path)} value={path} choose={path=>patch({path})}/>
          <Remove label={path} remove={()=>edit({...p,[key]:p[key].filter((_,j)=>j!==i)})}/>
        </div>
        <div className="ct-pair">
          <NumberBox label={range?"From":"Lower limit"} value={lo} set={v=>patch({lo:range||Number.isFinite(v)?v:undefined})} optional={!range}/>
          <NumberBox label={range?"To":"Upper limit"} value={hi} set={v=>patch({hi:range||Number.isFinite(v)?v:undefined})} optional={!range}/>
        </div>
      </div>;
    })}
    <div className="st-block ct-line">
      <Action disabled={!next||list.length>=caps[tab]} onClick={add}>
        {{Limits:"Add limit",Held:"Add range",Starts:"Add start",Rates:"Add rate",Fixed:"Add setting"}[tab]}
      </Action>
      <small>{list.length} of {caps[tab]}</small>
    </div>
  </div>;
}
