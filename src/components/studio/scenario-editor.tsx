"use client";

import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { Add, ArrowDown, ArrowUp, ChevronRight } from "@/components/ui/icon";
import { SurfaceButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Scenario, Command } from "@/domain/studio/format";
import { unitOf } from "@/domain/studio/evaluate";
import { message, reading, Tool, useStudio } from "./context";
import { Field, Menu, useChoices, usePanelFocus } from "./controls";

type Props = {spec:Scenario;save:(next:Scenario)=>boolean;open:()=>void};
type Control = Scenario["couplings"][number];
type Editor = {section:"commands"|"couplings"|"name";index:number};
type ModelForm<T>={current?:T;submit:(value:T)=>void;cancel:()=>void;remove:()=>void};

function Buttons({exists,cancel,remove,disabled,label}:{exists:boolean;cancel:()=>void;remove:()=>void;disabled?:boolean;label:string}) {
  return <div className="st-actions">
    <Action primary type="submit" disabled={disabled}>Save {label}</Action>
    <Action onClick={cancel}>Cancel</Action>
    {exists && <Action danger onClick={remove}>Remove</Action>}
  </div>;
}
function ControlForm({current,submit,cancel,remove}:ModelForm<Control>) {
  const {a}=useStudio();
  const {controls}=useChoices();
  const regions=a.network!.regions.filter(r=>!r.rotation && !r.counter);
  const [parameter,choose]=useState(current?.parameter ?? controls[0]?.value ?? "");
  const [machine,select]=useState(current?.machine ?? regions[0].path);
  const region=regions.find((r) => r.path===machine)!;
  const [state,assign]=useState(current?.state ?? region.states[0].id);
  return <form className="st-list" onSubmit={(e) => {
    e.preventDefault();
    submit({parameter,machine,state,value:Number(new FormData(e.currentTarget).get("value"))});
  }}>
    <h3>Change a parameter in one state</h3>
    <Menu label="Machine" value={machine} choose={(v) => {
      select(v); assign(regions.find((s) => s.path===v)!.states[0].id);
    }} options={regions.map((s) => ({label:s.name + " · " + (s.path || "root"),value:s.path}))} />
    <Menu label="Active state" value={state} choose={assign} options={region.states.map((s) => ({label:s.name,value:s.id}))} />
    <Menu label="Parameter" value={parameter} choose={choose} options={controls} />
    {parameter ? <Field key={parameter} required label="Value in this state" type="number" name="value" defaultValue={current?.parameter===parameter ? current.value : a.controls.get(parameter)}
      help={"Default " + reading(a.controls.get(parameter),unitOf(a,parameter)) + ". This value returns in states with no override."} /> :
      <p>Add an adjustable parameter to the model first.</p>}
    <Buttons exists={!!current} cancel={cancel} remove={remove} label="setting" disabled={!parameter} />
  </form>;
}

function CommandForm({current,submit,cancel,remove,previous}:ModelForm<Command>&{previous:Command[]}) {
  const {a,notify}=useStudio();
  const clock=a.book.time;
  const {vars,controls}=useChoices();
  const actions=a.network!.actions;
  const [on,choose]=useState(current?.event ?? actions[0]?.id ?? "");
  const monitor=current && "when" in current ? current : undefined;
  const linked=current && "after" in current ? current.after : undefined;
  const earlier=[...new Set(previous.map((c) => c.event))];
  const [mode,change]=useState(monitor ? "sensor" : linked ? "relative" : "time");
  const [variable,watch]=useState(monitor?.when.path ?? vars[0]?.value ?? "");
  const [trigger,after]=useState(linked?.event ?? earlier[0] ?? "");
  const [op,compare]=useState(monitor?.when.op ?? "gte");
  const [parameter,threshold]=useState(typeof monitor?.when.threshold==="string" ? monitor.when.threshold : "");
  const [expect,requirement]=useState(current?.expect ?? "fire");
  const label=mode==="time" ? "Timed event" : mode==="relative" ? "Follow-up event" : "Sensor event";
  const external=actions.find((e) => e.id===on)?.external;
  return <form className="st-list" onSubmit={(e) => {
    e.preventDefault();
    const fields=new FormData(e.currentTarget);
    const n=(name:string)=>Number(fields.get(name));
    const optional=(name:string)=>fields.get(name) ? n(name) : undefined;
    const common={event:on,expect};
    try {
      if (mode==="time") submit({...common,at:n("at")});
      else if (mode==="relative") submit({...common,after:{event:trigger,delay:n("delay"),each:fields.get("each") ? true : undefined}});
      else submit({...common,when:{path:variable,op,threshold:parameter || n("threshold")},from:optional("from"),until:optional("until"),repeat:!!fields.get("repeat")});
    } catch(e) { notify(message(e),true); }
  }}>
    <h3>{label}</h3>
    <Menu label="Event" options={actions.map((v) => ({value:v.id,label:v.name+" · "+v.id}))} value={on}
      choose={(v) => { choose(v); if (expect==="block" && actions.find((e) => e.id===v)?.external) requirement("fire"); }} />
    {!actions.length && <p>Define transitions in Machines first.</p>}
    <Menu label="Trigger" options={[{label:"At a time",value:"time"},{label:"After an event",value:"relative",disabled:!earlier.length},
      {label:"On a measurement",value:"sensor",disabled:!vars.length}]} value={mode} choose={change} />
    {mode==="time" && <Field label={"Time ("+clock.unit+")"} required name="at" type="number" min={clock.start} max={clock.stop}
      defaultValue={current && "at" in current ? current.at : clock.start} help="Off-grid times use the next controller sample." />}
    {mode==="relative" && <>
      <Menu label="After event" value={trigger} options={earlier} choose={after} help="By default the delay starts with the first firing." />
      <label className="st-toggle"><Input type="checkbox" density="compact" name="each" defaultChecked={linked?.each} />Repeat after each firing by an earlier command</label>
      <small>At most one follow-up per controller sample. Delays beyond the run end are outside this test.</small>
      <Field label={"Delay ("+clock.unit+")"} type="number" name="delay" min={0} required defaultValue={linked?.delay ?? 0} />
    </>}
    {mode==="sensor" && <>
      <Menu label="Observe" options={vars} value={variable} choose={watch} />
      <Menu label="Comparison" value={op} choose={(v) => compare(v==="lte" ? "lte" : "gte")}
        options={[{label:"At least",value:"gte"},{label:"At most",value:"lte"}]} />
      <Menu label="Threshold source" options={[{label:"Fixed value",value:""},...controls]} value={parameter} choose={threshold} />
      {!parameter && <Field label="Threshold" type="number" required name="threshold" help={unitOf(a,variable)}
        defaultValue={typeof monitor?.when.threshold==="number" ? monitor.when.threshold : 0} />}
      <div className="st-halves">
        <Field label="From" name="from" type="number" defaultValue={monitor?.from} placeholder={String(clock.start)} />
        <Field label="Until" name="until" type="number" defaultValue={monitor?.until} placeholder={String(clock.stop)} />
      </div>
      <label className="st-toggle"><Input type="checkbox" density="compact" name="repeat" defaultChecked={monitor?.repeat} />Rearm when the condition clears</label>
    </>}
    <Menu label="Expected result" value={expect} choose={(v) => requirement(v as Command["expect"])}
      options={[{label:"Must fire",value:"fire"},{label:"Must be blocked",value:"block",disabled:external},{label:"Observe only",value:"observe"}]}
      help="A required event must be exercised and match on every attempt." />
    <Buttons exists={!!current} cancel={cancel} remove={remove} label="command" disabled={!on} />
  </form>;
}

export function ScenarioEditor({spec,save,open}:Props) {
  const {a}=useStudio();
  const panel=usePanelFocus<Editor>();
  const editing=panel.value, index=editing?.index ?? -1;
  function apply(next:Scenario) { if (save(next)) panel.choose(); }
  function reorder(i:number,j:number) {
    const next=structuredClone(spec);
    next.commands.splice(j,0,...next.commands.splice(i,1));
    apply(next);
  }
  function remove() {
    if (editing && editing.section!=="name") {
      const next=structuredClone(spec);
      next[editing.section].splice(index,1);apply(next);
    }
  }
  const cancel=() => panel.choose();
  const opts={cancel,remove};
  return <div className="st-two st-boundary" data-editing={!!editing}>
    <div>
      <div className="st-block">
        <div className="st-strip"><h3>{spec.name}</h3><SurfaceButton onClick={() => panel.choose({section:"name",index:-1})}>Edit details</SurfaceButton></div>
        {spec.note && <p>{spec.note}</p>}
      </div>
      <div className="st-block st-loop-list">
        <div className="st-strip"><h3>Commands · {spec.commands.length}</h3>
          <SurfaceButton onClick={() => panel.choose({section:"commands",index:-1})}><Add />Add command</SurfaceButton></div>
        {spec.commands.map((cmd,i) => <div key={i} className="st-command-line">
          <SurfaceButton surface="studioRow" aria-pressed={editing?.section==="commands" && i===index} onClick={() => panel.choose({section:"commands",index:i})}>
            <span className="st-clip">{i+1}. {cmd.event}
              <small>{"at" in cmd ? reading(cmd.at,a.book.time.unit) : "when" in cmd ?
                cmd.when.path + (cmd.when.op==="gte" ? " ≥ " : " ≤ ") + cmd.when.threshold + (cmd.repeat ? " · repeat" : "") :
                reading(cmd.after.delay,a.book.time.unit) + (cmd.after.each ? " after each " : " after ") + cmd.after.event}</small>
            </span>
            <span>{cmd.expect==="fire" ? "Must fire" : cmd.expect==="block" ? "Must block" : "Observe"}</span>
          </SurfaceButton>
          <Tool title={"Move command "+(i+1)+" up"} disabled={i===0} onClick={() => reorder(i,i-1)}><ArrowUp /></Tool>
          <Tool title={"Move command "+(i+1)+" down"} disabled={i===spec.commands.length-1} onClick={() => reorder(i,i+1)}><ArrowDown /></Tool>
        </div>)}
        <p>Sensors read once before events at a sample. Commands that coincide run in list order. A joint event moves all participants together.</p>
      </div>
      <div className="st-block st-loop-list">
        <div className="st-strip"><h3>State settings · {spec.couplings.length}</h3>
          <SurfaceButton onClick={() => panel.choose({section:"couplings",index:-1})}><Add />Add setting</SurfaceButton>
        </div>
        {spec.couplings.map((v,i) => <SurfaceButton key={i} surface="studioRow" aria-pressed={editing?.section==="couplings" && i===index}
          onClick={() => panel.choose({section:"couplings",index:i})}>
          <span className="st-clip">{v.parameter}<small>When {v.machine || "root"} is {v.state}</small></span>
          <span>{reading(v.value,unitOf(a,v.parameter))}</span><ChevronRight />
        </SurfaceButton>)}
        <p>Settings apply while the machine stays in that state. An unassigned state uses the parameter value from the current design and operating case.</p>
      </div>
    </div>
    <aside key={editing?.section + "/" + index} data-edit-focus className="st-block st-form-side st-list">
      {editing?.section==="commands" ? <CommandForm {...opts} current={spec.commands[index]} previous={spec.commands.slice(0,index<0 ? undefined : index)}
        submit={(cmd) => {
          const commands=[...spec.commands]; commands[index<0 ? commands.length : index]=cmd;apply({...spec,commands});
        }} /> : editing?.section==="couplings" ? <ControlForm {...opts} current={spec.couplings[index]}
        submit={(v) => { const couplings=[...spec.couplings]; couplings[index<0 ? couplings.length : index]=v;apply({...spec,couplings}); }} /> :
        editing ? <form className="st-list" onSubmit={(e) => {
          e.preventDefault();
          const data=new FormData(e.currentTarget);
          apply({...spec,name:String(data.get("name")),note:String(data.get("note")||"") || undefined,
            period:data.get("period") ? Number(data.get("period")) : undefined});
        }}>
          <Field label="Scenario name" name="name" defaultValue={spec.name} maxLength={120} required />
          <Field label="Assumptions" name="note" defaultValue={spec.note} maxLength={1000} />
          <Field label={"Controller period ("+a.book.time.unit+")"} name="period" type="number" defaultValue={spec.period} min={a.book.time.dt}
            placeholder="Follow the solver" help="Leave blank for every solver step. A fixed period must contain whole steps and divide the run. It stays fixed at half step." />
          <Buttons {...opts} label="details" exists={false} />
        </form> : <>
          <h3>Simulation clock</h3>
          <p>From {reading(a.book.time.start,a.book.time.unit)} to {reading(a.book.time.stop,a.book.time.unit)} in steps of {reading(a.book.time.dt,a.book.time.unit)}.</p>
          <p>{spec.period ? "The controller samples every "+reading(spec.period,a.book.time.unit)+" at either resolution." : "The controller checks commands at every solver step."}</p>
          <p>Commands cannot operate real equipment or start a project. Use half step in Trace to check timing.</p>
          <Action primary disabled={!spec.commands.length} onClick={open}>Run scenario</Action>
        </>}
    </aside>
  </div>;
}
