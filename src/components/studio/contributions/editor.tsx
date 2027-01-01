"use client";

import { useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import type { Assembly } from "@/domain/studio/assemble";
import { prettyUnit, unitOf } from "@/domain/studio/evaluate";
import { BOUNDS, READINGS } from "@/domain/studio/format";
import { installedDifferences } from "@/domain/studio/contributions/alternative";
import { changeSpec, prepare, type Quote, type Spec } from "@/domain/studio/contributions/model";
import { Field, Menu, saveFile } from "../controls";
import { message, number, readings, useStudio } from "../context";

export type Draft=Omit<Spec,"changes"|"tolerance">&{changes:Record<string,string>;tolerance:string};

export function draft(spec:Spec):Draft {
  return {...spec,tolerance:String(spec.tolerance*100),
    changes:Object.fromEntries(Object.entries(spec.changes).map(([k,v])=>[k,String(v)]))};
}
export function price(a:Assembly,data:Draft):{quote?:Quote;error?:string} {
  try {
    if (!data.tolerance.trim()) return {error:"Enter a tolerance from 0 to 5%."};
    const changes=Object.fromEntries(Object.entries(data.changes).map(([k,v])=>[k,v.trim()?Number(v):NaN]));
    const spec={...data,tolerance:Number(data.tolerance)/100,changes};
    return {quote:prepare(a,spec).quote};
  } catch(e) {return {error:message(e)};}
}

export function Editor({data,set,quote,error,compare,reset,transition=false}:{
  data:Draft;set:(d:Draft)=>void;quote?:Quote;error?:string;compare:()=>void;reset?:()=>void;transition?:boolean;
}) {
  const {a,study}=useStudio();
  const [next,pick]=useState("");
  const [candidate,load]=useState("");
  const [issue,warn]=useState("");
  const [notice,note]=useState("");
  const file=useRef<HTMLInputElement>(null);
  const edit=(patch:Partial<Draft>)=>{warn("");note("");set({...data,...patch});};
  const change=(key:string,value?:string)=>{
    const changes={...data.changes};
    if(value===undefined)delete changes[key];else changes[key]=value;
    edit({changes});
  };
  const option=(p:string)=>({value:p,label:a.variables.get(p)?.part.name+" · "+p});
  const settings=[...a.controls.keys()].sort().filter(p=>!Object.hasOwn(data.changes,p));
  const selected=settings.includes(next)?next:settings[0];
  const options=[...a.variables].filter(([,v])=>v.part.kind!=="cloud").map(([p])=>option(p));
  const trials=study?.candidates.filter(c=>!c.architecture&&!c.response&&!c.schedule&&Object.keys(c.settings).length)??[];
  const trial=trials.find(t=>String(t.id)===candidate)??trials.find(t=>t.id===study?.selected)??trials[0];
  const keys=Object.keys(data.changes);
  const add=()=>{
    if (!selected)return;
    change(selected,"");
    pick("");
  };
  const read=async(file:File)=>{
    warn("");note("");
    if(file.size>BOUNDS.bytes)return warn("Use a system or request up to 240 KiB.");
    try {
      const raw:unknown=JSON.parse(await file.text());
      const parsed=changeSpec.safeParse(raw);
      if(parsed.success){
        const {quote}=prepare(a,parsed.data);
        set(draft(quote.spec));
        note("Loaded a comparison request. Check the settings against this draft.");
      }else{
        const delta=installedDifferences(a,raw);
        edit({changes:Object.fromEntries(Object.entries(delta).map(([k,v])=>[k,String(v)]))});
        note("Loaded installed differences from the second system. The open draft is the baseline.");
      }
    }catch(e){warn(e instanceof SyntaxError?"Choose a valid JSON file.":message(e).slice(0,340));}
  };
  return <div className="cc-layout">
    <div>
      <div className="cc-controls">
        <Menu label="Measurement" value={data.target} options={options} choose={target=>edit({target})}/>
        <Menu label="Statistic" value={data.reading}
          options={READINGS.map(v=>({value:v,label:readings[v]}))} choose={v=>edit({reading:v as Spec["reading"]})}/>
        <Menu label="Order of changes" value={data.hierarchy} choose={v=>edit({hierarchy:v as Spec["hierarchy"]})}
          options={[{value:"nested",label:"Keep systems together"},{value:"flat",label:"Allow any order"}]}/>
        <Field label="Drift limit (%)" type="number" min={0} max={5} value={data.tolerance}
          onChange={e=>edit({tolerance:e.target.value})}/>
        {!!a.book.scenarios?.length&&<Menu label="Scenario" value={data.exercise??""}
          options={[{value:"",label:"No commands"},...a.book.scenarios.map(x=>({value:x.id,label:x.name}))]}
          choose={v=>edit({exercise:v||undefined})}/>}
      </div>
      <div className="cc-flex cc-bordered">
        <input hidden type="file" accept=".json" aria-label="System or request file" ref={file}
          onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void read(f);}}/>
        <Action onClick={()=>file.current?.click()}>Load system or request</Action>
        <Action disabled={!quote} onClick={()=>quote&&saveFile("change-request.json",JSON.stringify(quote.spec,null,2))}>Export request</Action>
        {reset&&<Action onClick={reset}>Reset example</Action>}
        <Action disabled={!keys.length} onClick={()=>edit({changes:{}})}>Clear changes</Action>
      </div>
      {issue&&<p className="cc-issue" role="alert">{issue}</p>}
      {notice&&<p className="cc-issue" role="status">{notice}</p>}
      {trial&&<div className="cc-add">
        <Menu label="From the current experiment" value={String(trial.id)} choose={load}
          options={trials.map(t=>({label:"Candidate "+t.id,value:String(t.id)}))}/>
        <Action onClick={()=>{
          edit({changes:Object.fromEntries(Object.entries(trial.settings).filter(([k,v])=>a.controls.get(k)!==v)
            .map(([k,v])=>[k,String(v)])),exercise:study?.spec.exercise});
          note("Loaded this candidate’s settings. This comparison uses the base conditions and the selected scenario.");
        }}>Use settings</Action>
      </div>}
      <div className="cc-add">
        <Menu label="Installed setting" value={selected??""} choose={pick} placeholder="All settings added" options={settings.map(option)}/>
        <Action disabled={!selected||keys.length>=64} onClick={add}>Add change</Action>
      </div>
      {keys.map(key=><div key={key} className="cc-edit">
        <div><strong>{a.variables.get(key)?.part.name}</strong><code>{key}</code>
          <small>Currently {number(a.controls.get(key))} {prettyUnit(unitOf(a,key))}</small></div>
        <Field label={"Proposed "+key} type="number" value={data.changes[key]} onChange={e=>change(key,e.target.value)}/>
        <Action aria-label={"Remove "+key} onClick={()=>change(key)}>Remove</Action>
      </div>)}
    </div>
    <aside className="cc-notes">
      <h3>Calculation</h3>
      <p>{transition?(data.hierarchy==="nested"?"Finish changes in each system before moving to a sibling. Every order within a round must respect that rule.":"Settings in different systems may change at the same time. Every partial completion must pass."):data.hierarchy==="nested"?"Change each installed system as one block, then divide its effect among its parts.":"Allow settings from different systems to interleave. This can change each share."}</p>
      {quote&&<dl>
        <dt>Settings</dt><dd>{quote.changes.length}</dd>
        <dt>Change sequences</dt><dd>{BigInt(quote.orders).toLocaleString("en-US")}</dd>
        <dt>Distinct cases</dt><dd>{quote.cases}</dd>
        <dt>Simulations</dt><dd>{quote.calls}</dd>
        <dt>Work budget</dt><dd>{number(100*quote.work/quote.limit)}%</dd>
      </dl>}
      {error&&<p role="status">{keys.length?error:"Add at least one value that differs from the current setting."}</p>}
      {quote&&!quote.runnable&&<p role="status">Reduce the number of settings or shorten the clock.</p>}
      <Action primary disabled={!quote?.runnable} onClick={compare}>{transition?"Set round rules":"Compare settings"}</Action>
      <p>Each case runs twice with the same seed. The second run halves the time step. {transition?"A drift above the limit leaves that case unresolved.":"A drift above the limit holds the result."}</p>
      <p>Only the open system supplies equations. Loading a compatible system copies the differences in its settings.</p>
    </aside>
  </div>;
}
