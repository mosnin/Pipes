"use client";

import {useEffect,useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {Textarea} from "@/components/ui/input";
import {Menu,Segments,saveFile} from "../controls";
import {useStudio} from "../context";
import {bytes,count,read,type Model,type Plan,type Rule} from "@/domain/studio/choice/grid";
import {emptyTable} from "@/domain/studio/choice/template";
import {NumberField,problem,update} from "./fields";
import {ModelSetup} from "./model";
import {TableSetup} from "./table";

type Props={model?:Model;lock:(editing:boolean)=>void;plan:Plan;edit:(p:Plan,key?:string)=>void;preset:string;choices:{key:string;label:string;plan:Plan}[];
  choose:(p:Plan,key?:string)=>void};
type Tab="Prices"|"Inputs"|"JSON";
function Source({plan,edit,lock}:Pick<Props,"plan"|"edit"|"lock">){
  useEffect(()=>()=>lock(false),[lock]);
  const [text,set]=useState(()=>JSON.stringify(plan,null,2)),[error,note]=useState("");
  const file=useRef<HTMLInputElement>(null);
  function replace(raw:string){
    try{edit(read(JSON.parse(raw)));}
    catch(e){note(e instanceof SyntaxError?"Use a JSON policy plan.":e instanceof Error?e.message:"Check the plan.");}
  }
  return <div className="fp-box">
    <h3>Policy plan</h3>
    <small>Load edits before evaluating. Use Verify file for a saved review.</small>
    <Textarea rows={18} density="compact" spellCheck={false} value={text} aria-label="Policy JSON" onChange={e=>{set(e.target.value);note("");lock(true);}}/>
    {error&&<div role="alert">{error}</div>}
    <div className="fp-actions">
      <Action primary onClick={()=>replace(text)}>Load edits</Action>
      <Action onClick={()=>{set(JSON.stringify(plan,null,2));note("");lock(false);}}>Revert text</Action>
      <Action onClick={()=>file.current?.click()}>Open plan</Action>
      <input ref={file} hidden type="file" accept="application/json,.json" aria-label="Open policy plan" onChange={async e=>{
        const f=e.target.files?.[0];e.target.value="";
        if(!f)return;
        if(f.size>bytes){note("Use a policy plan up to 1 MiB.");return;}
        try{replace(await f.text());}catch{note("The file could not be read.");}
      }}/>
      <Action onClick={()=>saveFile("operating-plan.json",JSON.stringify(plan))}>Export plan</Action>
    </div>
  </div>;
}
function Prices({plan,edit}:Pick<Props,"plan"|"edit">){
  const p=problem(plan);
  const known=useRef(new Map<string,Rule>());
  function price(name:string,value:Rule){edit({...plan,probes:{...plan.probes,[name]:value}});}
  function toggle(i:number){
    const q=p.axes[i],probes={...plan.probes};
    const on=!probes[q.name];
    if(on)probes[q.name]=known.current.get(q.name)??{cost:1,delay:1};
    else{known.current.set(q.name,probes[q.name]);delete probes[q.name];}
    if(plan.kind==="grid")edit({...plan,probes,problem:{...plan.problem,
      axes:update(plan.problem.axes,i,{...q,observable:on})}});
    else edit({...plan,probes,axes:update(plan.axes,i,{...plan.axes[i],observable:on})});
  }
  return <>
    <div className="fp-box">
      <div className="fp-pair">
        <NumberField label="Maximum wait" min={0} value={plan.max_wait} update={max_wait=>edit({...plan,max_wait})}/>
        <NumberField label="Regret limit" min={0} value={p.regret} update={regret=>edit(plan.kind==="system"?{...plan,regret}:
          {...plan,problem:{...plan.problem,regret}})}/>
      </div>
      <small>One step of waiting costs one unit. Regret includes reading fees and delay, measured in {p.unit}.</small>
    </div>
    {p.axes.map((q,i)=>{
      const r=plan.probes[q.name];
      return <div className="fp-box" key={q.name}>
        <div className="fp-line">
          <div><h3>{q.name}</h3><small>{q.levels.join(" / ")}</small></div>
          <Action aria-label={(r?"Hide ":"Allow ")+q.name} onClick={()=>toggle(i)}>{r?"Hide":"Allow"}</Action>
        </div>
        {r?<div className="fp-pair">
          <NumberField label={q.name+" fee"} min={0} value={r.cost} update={cost=>price(q.name,{...r,cost})}/>
          <NumberField label={q.name+" delay"} min={0} value={r.delay} update={delay=>price(q.name,{...r,delay})}/>
        </div>:<small>Hidden · every level still counts.</small>}
      </div>;
    })}
  </>;
}
export function Setup({model,lock,plan,edit,preset,choices,choose}:Props){
  const {change}=useStudio();
  const [mode,tab]=useState<Tab>("Prices");
  const p=problem(plan),options=choices.map(c=>({value:c.key,label:c.label}));
  if(!preset)options.unshift({value:"custom",label:"Custom plan"});
  options.push({value:"empty",label:"New decision table"});
  if(model)options.push({value:"model",label:"New from current system"});
  return <>
    <div className="fp-box">
      <Menu label="Study" value={preset||"custom"} options={options} choose={key=>{
        if(key==="custom")return;
        if(key==="empty"||key==="model"){edit(key==="model"&&model?model:emptyTable());tab("Inputs");return;}
        const pick=choices.find(c=>c.key===key);
        if(pick){tab("Prices");choose(pick.plan,pick.key);}
      }}/>
      <small>{plan.kind==="system"?"Continuous model":preset?"Example table":"Decision table"} · {count(p.axes)} conditions · {p.alternatives.length} choices</small>
    </div>
    <Segments label="Policy setup" values={["Prices","Inputs","JSON"]} value={mode} onChange={tab}/>
    {mode==="JSON"?<Source plan={plan} lock={lock} edit={p=>{edit(p);tab("Prices");}}/>:mode==="Prices"?
      <Prices plan={plan} edit={edit}/>:plan.kind==="system"?<ModelSetup plan={plan} edit={edit}/>:<TableSetup plan={plan} edit={edit}/>}
    <div className="fp-box">
      <small>Start with a continuous check to test settings on the current system. A decision table uses its own data.</small>
      <div><Action onClick={()=>change("Continuous")}>Continuous limits</Action></div>
    </div>
  </>;
}
