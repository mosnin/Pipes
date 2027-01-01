"use client";

import { useState } from "react";
import { Action, InputGroup } from "@/components/cloud/ui";
import { Textarea } from "@/components/ui/input";
import { Add, Dismiss } from "@/components/ui/icon";
import { studySchema, type StudySpec } from "@/domain/studio/study";
import type { SchedulePolicy, ScheduleSpec } from "@/domain/studio/schedules/family";
import { timedStreams } from "@/domain/studio/schedules/seed";
import { Field, Menu, toggleList } from "./controls";
import { message, useStudio } from "./context";
import { CycleEditor } from "./service-order";
import { ChooseScenarios } from "./required-scenarios";

export const symbol=(i:number)=>String.fromCharCode(65+i);
export const policyLabel=(p?:SchedulePolicy)=>!p?"Original system":
  [p.preference==="direct"?"Short returns":"Preserve choices",
    p.counter ? p.counter.definition?"per "+p.counter.definition:"shared count" : null].filter(Boolean).join(" · ");

type Props={spec:StudySpec;change:(v:StudySpec)=>void};
type Edit={s:ScheduleSpec;edit:(v:Partial<ScheduleSpec>)=>void};

function Streams({spec,change,s,edit}:Props & Edit) {
  const {a}=useStudio();
  const all=timedStreams(a);
  const options=all.map(t=>({value:t.id,label:t.name+" · "+t.commands.length}));
  const next=all.find(t=>s.lanes.every(l=>l.source!==t.id));
  const set=(i:number,row:Partial<ScheduleSpec["lanes"][number]>)=>
    edit({lanes:s.lanes.map((l,j)=>i===j?{...l,...row}:l)});
  return <>
    <div className="st-strip"><h3>Command streams</h3>
      {next && s.lanes.length<4 && <Action onClick={()=>edit({lanes:[...s.lanes,{source:next.id,batch:1}]})}><Add/>Stream</Action>}
    </div>
    {s.lanes.map(({source,batch},i)=><div className="sg-stream" key={i}>
      <Menu label={"Stream "+symbol(i)} options={options} value={source} choose={v=>set(i,{source:v})}/>
      <Field label={"Batch "+symbol(i)} type="number" min={1} max={64} step={1} value={batch||""} onChange={e=>set(i,{batch:Number(e.target.value)})}/>
      {s.lanes.length>2 && <Action aria-label={"Remove "+symbol(i)} onClick={()=>edit({lanes:s.lanes.filter((_,j)=>j!==i),prefix:[]})}><Dismiss/></Action>}
    </div>)}
    <p>Batch size counts commands. Each turn takes the next batch from one stream. Internal timing and command order stay fixed.</p>
    <div className="sg-fields">
      <Field label="Turns" type="number" min={1} max={12} step={1} value={s.slots||""}
        onChange={e=>edit({slots:Number(e.target.value),prefix:s.prefix.slice(0,Number(e.target.value))})}/>
      <Field label={"Spacing · "+a.book.time.unit} type="number" value={s.cadence||""} onChange={e=>edit({cadence:Number(e.target.value)})}/>
    </div>
    <div className="st-strip"><h3>Fixed start</h3><div className="st-actions">
      {s.lanes.map((l,i)=><Action key={i} disabled={s.prefix.length>=s.slots}
        aria-label={"Append "+symbol(i)} onClick={()=>edit({prefix:[...s.prefix,i]})}>+ {symbol(i)}</Action>)}
      <Action disabled={!s.prefix.length} onClick={()=>edit({prefix:s.prefix.slice(0,-1)})}>Undo turn</Action>
    </div></div>
    <div className="sg-prefix" aria-label="Fixed and free turns">
      {Array.from({length:Math.max(0,Math.min(s.slots,12))},(_,i)=><span key={i} data-fixed={s.prefix[i]!==undefined}>
        {s.prefix[i]===undefined?"·":symbol(s.prefix[i])}
      </span>)}
    </div>
    <p>Fix leading turns to test part of a large family. Leave a dot for each free choice.</p>
    <Menu label="Simulation step" value={spec.finer?"both":"one"}
      options={[{value:"one",label:"Original step"},{value:"both",label:"Original and half-step"}]}
      choose={v=>change({...spec,finer:v==="both",maxEventShift:v==="both"?spec.maxEventShift:undefined})}/>
    <details>
      <summary>Background and tolerances</summary>
      <div className="st-list">
        <Menu label="Background scenario" value={s.ambient??"-"} choose={v=>edit({ambient:v==="-"?undefined:v})}
          options={[{value:"-",label:"None"},...(a.book.scenarios??[]).map(t=>({value:t.id,label:t.name}))]}/>
        <p>Keep a separate script of sensors, triggers or shocks running through every order. Its commands go first on a tie.</p>
        {spec.finer && <div className="sg-fields">
          <Field type="number" label="Relative drift" value={spec.maxDrift} onChange={e=>change({...spec,maxDrift:Number(e.target.value)})}/>
          <Field type="number" label="Event shift" value={spec.maxEventShift??a.book.time.dt} onChange={e=>change({...spec,maxEventShift:Number(e.target.value)})}/>
        </div>}
      </div>
    </details>
  </>;
}

function Policies({s,edit}:Edit) {
  const {a,change}=useStudio();
  const choices=a.network?.rules.filter(r=>r.kind!=="forbid" && !r.derived)??[];
  const goals=choices.slice(0,16).map(r=>r.id);
  const policy:SchedulePolicy={rule:goals[0],preference:"preserve"};
  const value=s.reference?"two":s.candidate?"one":"none";
  return <>
    <Menu label="Designs" value={value} options={[
      {value:"none",label:"Original system only"},
      {value:"one",label:"Candidate against original",disabled:!goals.length},
      {value:"two",label:"Two fixed policies",disabled:!goals.length}
    ]} choose={v=>{
      const candidate=s.candidate??policy;
      edit(v==="none"?{candidate:undefined,reference:undefined,required:undefined}:
        {candidate,reference:v==="two"?{...candidate,preference:candidate.preference==="direct"?"preserve":"direct"}:undefined});
    }}/>
    {s.candidate && <Menu label="Service objective" value={s.candidate.cycle?"cycle:":s.candidate.rule!}
      options={[...choices.map(r=>({value:r.id,label:r.id})),...(goals.length>1 && !a.root.definition.protocol?.rotation ?
        [{value:"cycle:",label:"Service cycle"}]:[])]}
      choose={v=>{
        const objective=v==="cycle:"?{rule:undefined,cycle:goals}:{rule:v,cycle:undefined};
        edit({candidate:{...s.candidate!,...objective},reference:s.reference?{...s.reference,...objective}:undefined});
      }}/>}
    {(["reference","candidate"] as const).map(k=>{
      const p=s[k],name=k==="candidate"?"Candidate":"Reference";
      if(!p) return null;
      const patch=(v:Partial<SchedulePolicy>)=>edit({[k]:{...p,...v}});
      return <div className="sg-policy st-list" key={k}>
        <Menu label={name+" policy"} value={p.preference} choose={v=>patch({preference:v==="direct"?"direct":"preserve"})}
          options={[{value:"direct",label:"Prioritize short returns"},{value:"preserve",label:"Preserve choices"}]}/>
        {p.counter && <div className="sg-counter">
          <span>{p.counter.definition?"Per "+p.counter.definition:"Shared"} · {p.counter.mode==="wrap"?"Repeat every "+p.counter.values:"Stop at "+(p.counter.values-1)}</span>
          <small>{[p.counter.event,...p.counter.also??[]].join(" + ")}</small>
        </div>}
        {p.cycle && <details><summary>{name} order · {p.cycle.length} goals</summary>
          <CycleEditor choices={choices} order={p.cycle} change={cycle=>patch({cycle})}/>
        </details>}
      </div>;
    })}
    {s.reference && <Action onClick={()=>edit({reference:s.candidate,candidate:s.reference})}>Swap designs</Action>}
    {!!s.candidate && <ChooseScenarios options={a.book.scenarios??[]} required={s.required??[]}
      set={ids=>edit({required:ids.length?ids:undefined})}/>}
    <p>Keep the same goals and design requirements. Set custom counters in JSON or bring a proposal from States.</p>
    <Action onClick={()=>change("States")}>Open state machines</Action>
  </>;
}

function JsonPlan({spec,change}:Props) {
  const {notify}=useStudio();
  const [text,write]=useState(()=>JSON.stringify({schedules:spec.schedules,finer:spec.finer,maxDrift:spec.maxDrift,maxEventShift:spec.maxEventShift},null,2));
  function apply() {
    try {
      const result=studySchema.safeParse(JSON.parse(text));
      if(!result.success) throw Error(result.error.issues.slice(0,2).map(x=>x.path.join(".")+" "+x.message).join(" · "));
      if(!result.data.schedules) throw Error("Choose a schedule specification.");
      change(result.data);
      notify("Plan loaded. Check the estimated work before running.");
    } catch(error) {notify(message(error),true);}
  }
  return <>
    <InputGroup label="Experiment JSON"><Textarea density="compact" aria-label="Schedule JSON" rows={19}
      value={text} onChange={e=>write(e.target.value)}/></InputGroup>
    <Action onClick={apply}>Load plan</Action>
  </>;
}

export function ScheduleSetup({spec,change}:Props) {
  const [tab,view]=useState<"Streams"|"Policies"|"JSON">("Streams");
  const s=spec.schedules!;
  const edit=(v:Partial<ScheduleSpec>)=>change({...spec,schedules:{...s,...v}});
  return <aside className="sg-settings pr">
    {toggleList(["Streams","Policies","JSON"],tab,view,"Schedule settings")}
    <div className="st-block st-list">
      {tab==="Streams"?<Streams {...{spec,change,s,edit}}/>:
        tab==="Policies"?<Policies {...{s,edit}}/>:<JsonPlan {...{spec,change}}/>}
    </div>
  </aside>;
}
