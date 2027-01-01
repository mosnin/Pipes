"use client";

import { useState } from "react";
import { Action, InputGroup } from "@/components/cloud/ui";
import { Add, Dismiss } from "@/components/ui/icon";
import { Textarea } from "@/components/ui/input";
import { unitOf, type Settings } from "@/domain/studio/evaluate";
import { measurementBytes } from "@/domain/studio/decision/record";
import { fromFit, type DecisionInput } from "@/domain/studio/decision/simulate";
import { describe } from "@/domain/studio/projection";
import { Field, Menu, toggleList, useChoices } from "./controls";
import { Tool, message, number, useStudio } from "./context";

const sections=["Models","Actions","Tests","JSON"] as const;
const display=(value?:number)=>Number.isFinite(value)?value:"";
type Test=DecisionInput["tests"][number];
type Signal=Pick<Test,"path"|"unit"|"at">;

function Overrides({entry,assign,exclude=[],id}:{entry:Settings;assign:(row:Settings)=>void;exclude?:string[];id:string}) {
  const {a}=useStudio();
  const available=useChoices().controls.filter(x=>!exclude.includes(x.value));
  const first=available.find(x=>!(x.value in entry));
  return <>
    {Object.entries(entry).map(([path,value],i)=><div className="dm-field" key={i}>
      <Menu label={id+" parameter "+(i+1)} options={available.map(o=>({...o,disabled:o.value in entry && o.value!==path}))}
        value={path} choose={next=>assign(Object.fromEntries(Object.entries(entry).map(([k,v])=>k===path?[next,a.controls.get(next)!]:[k,v])))}/>
      <Field label={id+" value "+(i+1)} type="number" value={display(value)}
        onChange={e=>assign({...entry,[path]:e.target.valueAsNumber})}/>
      <Tool title={"Clear "+path+" in "+id} onClick={()=>assign(Object.fromEntries(Object.entries(entry).filter(([k])=>k!==path)))}>
        <Dismiss/></Tool>
    </div>)}
    {!Object.keys(entry).length && <small>Installed values</small>}
    <Action disabled={!first || Object.keys(entry).length>=16} onClick={()=>first && assign({...entry,[first.value]:a.controls.get(first.value)!})}>
      <Add/>Parameter</Action>
  </>;
}

function Source({value,label,change}:{value:Signal;label:string;change:(s:Signal)=>void}) {
  const {a}=useStudio();
  const links=[...a.variables.values()].filter(v=>v.part.kind!=="constant"&&v.part.kind!=="cloud")
    .map(v=>({value:v.path,label:describe(a,v.path)+" · "+v.path}));
  return <div className="dm-sensor">
    <Menu label={label+" signal"} value={value.path} options={links}
      choose={path=>change({...value,path,unit:unitOf(a,path)})}/>
    <Field label={label+" time · "+a.book.time.unit} type="number" value={display(value.at)}
      onChange={e=>change({...value,at:e.target.valueAsNumber})}/>
  </div>;
}

export function DecisionSetup({seed,run,busy}:{seed:DecisionInput;run:(input:unknown)=>void;busy:boolean}) {
  const {a,study,notify}=useStudio();
  const [spec,replace]=useState(seed);
  const [section,select]=useState<typeof sections[number]>("Models");
  const [json,type]=useState("");
  const {target,worlds,actions,tests}=spec;
  const uncertain=[...new Set(worlds.flatMap(v=>Object.keys(v)))];
  const controlled=[...new Set([...actions,...tests.map(t=>t.settings??{})].flatMap(v=>Object.keys(v)))];
  const simulations=2*worlds.length*(actions.length+tests.length);
  const merge=(patch:Partial<DecisionInput>)=>replace({...spec,...patch});
  function toggle(s:typeof section) {
    if(s==="JSON" && section!=="JSON")type(JSON.stringify(spec,null,2));
    if(section==="JSON" && s!=="JSON")type("");
    select(s);
  }
  const model=section==="Models",set=model?worlds:actions;
  const group=(rows:Settings[])=>merge(model?{worlds:rows}:{actions:rows});
  return <form id="dm-plan" className="st-two dm-setup" onSubmit={e=>{
    e.preventDefault();
    try{run(section==="JSON"?JSON.parse(json):spec);}catch(e){notify(message(e),true);}
  }}>
    <div>
      {toggleList(sections,section,toggle,"Decision inputs")}
      {section==="JSON"?<div className="st-block st-list">
        <InputGroup label="Complete decision specification">
          <Textarea aria-label="Decision JSON" rows={24} density="compact" spellCheck={false} value={json} maxLength={measurementBytes} onChange={e=>type(e.target.value)}/>
        </InputGroup>
        <p>Run to use this specification. Switching input tabs discards these JSON edits.</p>
      </div>:section==="Tests"?<>
        <div className="st-block st-list">
          <p>Each measurement uses a separate trial that starts at the original clock. Cost is in whole credits. Tolerance bounds the absolute error in the signal unit.</p>
          <Action disabled={tests.length>=12 || !target.path} onClick={()=>merge({tests:[...tests,{path:target.path,at:target.at,unit:target.unit,tolerance:1,cost:1,settings:{}}]})}><Add/>Test</Action>
        </div>
        {tests.map((t,i)=>{
          const set=(patch:Partial<Test>)=>merge({tests:tests.map((x,j)=>i===j?{...x,...patch}:x)});
          const label="Test "+(i+1);
          return <div key={i} className="st-block st-list">
            <div className="st-strip"><h3>{label}</h3><Tool title={"Remove "+label} onClick={()=>merge({tests:tests.filter((_,k)=>k!==i)})}><Dismiss/></Tool></div>
            <Source value={t} label={label} change={set}/>
            <div className="dm-pair">
              <Field label={label+" tolerance · "+(t.unit||"unitless")} type="number" value={display(t.tolerance)} onChange={e=>set({tolerance:e.target.valueAsNumber})}/>
              <Field label={label+" credits"} type="number" step={1} value={display(t.cost)} onChange={e=>set({cost:e.target.valueAsNumber})}/>
            </div>
            <Overrides id={label} entry={t.settings??{}} assign={settings=>set({settings})} exclude={uncertain}/>
          </div>;
        })}
      </>:<>
        <div className="st-block st-list">
          <p>{model?"Each model represents a possible set of uncertain constants. Every omitted control keeps its installed value.":
            "Each action is a proposed configuration. It must pass the system checks and reach the target band at both time steps."}</p>
          <div className="st-actions">
            <Action disabled={set.length>=12} onClick={()=>group([...set,{}])}><Add/>{model?"Model":"Action"}</Action>
            {model && study?.fit && <Action onClick={()=>{
              try {merge({worlds:fromFit(study)});notify("Included every set that passed the calibration design conditions.");}
              catch(e){notify(message(e),true);}
            }}>Use {study.fit.admissible.length} calibrated sets</Action>}
          </div>
        </div>
        {set.map((entry,i)=>{
          const id=(model?"M":"A")+(i+1);
          return <div className="st-block st-list" key={i}>
            <div className="st-strip"><h3>{id}</h3>
              <Tool title={"Remove "+id} disabled={set.length<=1} onClick={()=>group(set.filter((_,k)=>k!==i))}><Dismiss/></Tool>
            </div>
            <Overrides id={id} entry={entry} assign={row=>group(set.map((old,j)=>i===j?row:old))} exclude={model?controlled:uncertain}/>
          </div>;
        })}
      </>}
    </div>
    <aside className="st-block st-list">
      {section!=="JSON" && <>
        <h3>Decision target</h3>
        <Source value={target} label="Target" change={x=>merge({target:{...target,...x}})}/>
        <div className="dm-pair">
          <Field label={"Minimum · "+(target.unit||"unitless")} type="number" value={display(target.min)} onChange={e=>merge({target:{...target,min:e.target.valueAsNumber}})}/>
          <Field label={"Maximum · "+(target.unit||"unitless")} type="number" value={display(target.max)} onChange={e=>merge({target:{...target,max:e.target.valueAsNumber}})}/>
        </div>
        <p>Samples must land on the {a.book.time.unit} clock from {number(a.book.time.start)} to {number(a.book.time.stop)} in steps of {number(a.book.time.dt)}.</p>
        <Field label="Test budget in credits" type="number" step={1} min={0} value={display(spec.budget)} onChange={e=>merge({budget:e.target.valueAsNumber})}/>
        <Field label="Maximum step drift (%)" type="number" min={0} value={display(100*(spec.maxDrift??.01))} onChange={e=>merge({maxDrift:e.target.valueAsNumber/100})}/>
        {!!a.book.scenarios?.length && <Menu label="Scenario" value={spec.exercise??""} options={[{value:"",label:"No scenario"},...a.book.scenarios.map(s=>({value:s.id,label:s.name}))]}
          choose={id=>merge({exercise:id||undefined,maxEventShift:undefined})}/>}
        {spec.exercise && <Field label="Maximum event shift" type="number" min={0} value={display(spec.maxEventShift??a.book.time.dt)} onChange={e=>merge({maxEventShift:e.target.valueAsNumber})}/>}
        <h3>Simulation budget</h3>
        <div className="st-result"><span>{worlds.length} models · {actions.length} actions · {tests.length} tests</span><span data-state={simulations>128?"hold":""}>{simulations} / 128</span></div>
      </>}
      <Action primary type="submit" disabled={busy}>Calculate plan</Action>
    </aside>
  </form>;
}
