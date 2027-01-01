"use client";

import { useState } from "react";
import { Action, InputGroup } from "@/components/cloud/ui";
import { Input, Textarea } from "@/components/ui/input";
import { Add, Dismiss } from "@/components/ui/icon";
import { SurfaceButton } from "@/components/ui/button";
import { freeName, occurrences } from "@/domain/studio/composition";
import { firstModel, setFaults } from "@/domain/studio/failure/editor";
import { faultSchema, type FailureModel } from "@/domain/studio/format";
import { message, useStudio } from "./context";
import { Field, Head, Menu } from "./controls";
import { chance } from "./fault-graph";

function numeric(v:number) {return Number.isFinite(v)?v:"";}
type Target={type:"events"|"gates";index:number};
export function FailureEditor({close}:{close:()=>void}) {
  const {a,scope,notify,update}=useStudio();
  const [form,change]=useState<FailureModel>(()=>scope.definition.faults??firstModel(a,scope.path));
  const [current,select]=useState<Target>({type:form.events.length?"events":"gates",index:0});
  const [source,edit]=useState<string>();
  const uses=occurrences(a,scope.definition.id).length;
  const [local,only]=useState(uses>1);
  const [error,report]=useState("");
  const items=[...form.events,...form.gates];
  const event=current.type==="events"?form.events[current.index]:undefined;
  const gate=current.type==="gates"?form.gates[current.index]:undefined;
  const item=event??gate;
  const options=items.map(v=>({value:v.id,label:v.name+" · "+v.id}));
  const children=[...scope.children.values()].filter(c=>c.definition.faults);
  const inputs=[...options,...children.map(c=>({value:c.instance!.id+".failure",label:c.name+" · Subsystem"}))];
  const modify=(fn:(d:FailureModel)=>void)=>{
    const draft=structuredClone(form);fn(draft);change(draft);report("");
  };
  const updateId=(id:string)=>modify(d=>{
    const old=d[current.type][current.index].id;
    d[current.type][current.index].id=id;
    if(d.top===old) d.top=id;
    for(const g of d.gates) g.inputs=g.inputs.map(v=>v===old?id:v);
  });
  function add(type:Target["type"]) {
    const id=freeName(type==="events"?"cause":"loss",items.map(s=>s.id));
    modify(d=>{
      if(type==="events") d.events.push({id,name:"New cause",probability:.01});
      else d.gates.push({id,name:"New gate",threshold:1,inputs:[d.top]});
      if(!items.length) d.top=id;
    });
    select({type,index:form[type].length});
  }
  function parseText() {
    let value:unknown;
    try {value=JSON.parse(source??"");}catch {throw Error("Check the JSON syntax.");}
    const data=faultSchema.safeParse(value);
    if(!data.success) throw Error(data.error.issues.slice(0,2).map(i=>i.path.join(".")+" "+i.message).join(". "));
    return data.data;
  }
  function save() {
    try {
      const next=source===undefined?form:parseText();
      const checked=faultSchema.safeParse(next);
      if(!checked.success) throw Error(checked.error.issues.slice(0,2).map(i=>i.path.join(".")+" "+i.message).join(". "));
      const draft=setFaults(a,scope.path,next,local);
      if(update(()=>draft,"Updated failure assumptions.","Reliability",scope.path)) close();
    } catch(e) {report(message(e));}
  }
  const active=!!scope.definition.faults;
  const used=item && (item.id===form.top || form.gates.some(g=>g.inputs.includes(item.id)));
  return <>
    <Head title={active?"Edit failure model":"Define a failure model"} detail={scope.name+" · All probabilities must describe the same demand or time period."}>
      <Action onClick={close}>Cancel</Action>
      <Action onClick={()=>{
        if(source===undefined) {edit(JSON.stringify(form,null,2));return;}
        try {
          const next=parseText();change(next);edit(undefined);report("");
          select({type:next.events.length?"events":"gates",index:0});
        } catch(e) {report(message(e));}
      }}>{source===undefined?"Edit JSON":"Use form"}</Action>
      <Action primary onClick={save}>Apply model</Action>
    </Head>
    {error && <p className="rf-error" role="alert" ref={el=>{el?.scrollIntoView({block:"nearest"});}}>{error}</p>}
    {uses>1 && <div className="st-block">
      <label className="st-toggle"><Input type="checkbox" density="compact" checked={local} onChange={e=>only(e.target.checked)} />Edit only this occurrence</label>
      <small>{uses} instances reuse this definition. A shared key must agree across the book.</small>
    </div>}
    {source!==undefined ? <div className="st-block">
      <InputGroup label="Failure model" description="Use child.failure for a direct subsystem. Each threshold counts how many inputs must occur.">
        <Textarea aria-label="Failure model JSON" rows={26} density="compact" value={source} onChange={e=>edit(e.target.value)}/>
      </InputGroup>
    </div> : <div className="st-two rf-editor">
      <div className="st-block st-list">
        {!active && <p>The starting values are examples. Replace them with estimates for your own system.</p>}
        <Field label="Demand or mission" value={form.basis} maxLength={120} onChange={e=>change({...form,basis:e.target.value})}/>
        <Field label="Failure probability limit" placeholder="Optional, 0 to 1" type="number" step="any" min={0} max={1} value={form.limit??""}
          onChange={e=>change({...form,limit:e.target.value===""?undefined:Number(e.target.value)})}/>
        <Menu label="Failure outcome" value={form.top} options={options} choose={top=>change({...form,top})}/>
        {(["events","gates"] as const).map(type=><div key={type}>
          <div className="st-strip"><h3>{type==="events"?"Basic causes":"Failure gates"}</h3>
            <Action disabled={form[type].length>=128 || (type==="gates" && !items.length)} onClick={()=>add(type)}>
              <Add />{type==="events"?"Add cause":"Add gate"}
            </Action>
          </div>
          {form[type].map((n,i)=><SurfaceButton key={i} surface="studioFailureRow" onClick={()=>select({type,index:i})}
            aria-pressed={current.type===type && current.index===i}>
            <span>{n.name}<small>{n.id}{n.id===form.top?" · Outcome":""}</small></span>
            <span>{"probability" in n ? chance(n.probability) : n.threshold+" of "+n.inputs.length}</span>
          </SurfaceButton>)}
        </div>)}
        {children.length>0 && <small>{children.length} subsystems have a failure output you can add to a gate.</small>}
        {active && <Action danger onClick={()=>{
          if(update(()=>setFaults(a,scope.path,null,local),"Removed the failure model from this draft.","Reliability",scope.path)) {
            notify("Failure model removed. Undo restores the draft.");close();
          }
        }}>Remove failure model</Action>}
      </div>
      <div className="st-block st-list" key={current.type+current.index}>
        {item && <>
          <h3>{event?"Basic cause":"Failure gate"}</h3>
          <Field label="Name" maxLength={120} value={item.name} onChange={e=>modify(d=>{d[current.type][current.index].name=e.target.value;})} />
          <Field label="Identifier" value={item.id} maxLength={64} onChange={e=>updateId(e.target.value)} />
          <Field label="Assumption or source" value={item.note??""} maxLength={1000} onChange={e=>modify(d=>{d[current.type][current.index].note=e.target.value||undefined;})}/>
          {event && <>
            <Field label="Probability" type="number" step="any" min={0} max={1} value={numeric(event.probability)}
              onChange={e=>modify(d=>{d.events[current.index].probability=e.target.valueAsNumber;})}/>
            <Field label="Shared cause key" value={event.shared??""} help="Leave blank for independent copies. Matching keys describe the same event across this system."
              placeholder="Optional" maxLength={64} onChange={e=>modify(d=>{d.events[current.index].shared=e.target.value||undefined;})}/>
            <label className="st-toggle"><Input type="checkbox" density="compact" checked={!!event.mitigation} onChange={e=>modify(d=>{
              d.events[current.index].mitigation=e.target.checked ? {name:"Safeguard",cost:1,probability:event.probability/2}:undefined;
            })}/>Define a safeguard</label>
            {event.mitigation && <>
              <Field label="Safeguard" value={event.mitigation.name} onChange={e=>modify(d=>{d.events[current.index].mitigation!.name=e.target.value;})}/>
              <Field label="Cost units" type="number" min={1} step="1" value={numeric(event.mitigation.cost)}
                onChange={e=>modify(d=>{d.events[current.index].mitigation!.cost=e.target.valueAsNumber;})}/>
              <Field label="Residual probability" type="number" step="any" min={0} max={1} value={numeric(event.mitigation.probability)}
                onChange={e=>modify(d=>{d.events[current.index].mitigation!.probability=e.target.valueAsNumber;})}/>
            </>}
          </>}
          {gate && <>
            <Field label="Failures required" min={1} max={Math.max(gate.inputs.length,1)} type="number" step="1" value={numeric(gate.threshold)}
              help="One means any input. Choose the full input count to require all."
              onChange={e=>modify(d=>{d.gates[current.index].threshold=e.target.valueAsNumber;})}/>
            {inputs.filter(s=>s.value!==gate.id).map(({value,label})=><label className="st-toggle" key={value}>
              <Input type="checkbox" density="compact" checked={gate.inputs.includes(value)} onChange={e=>modify(d=>{
                const g=d.gates[current.index];g.inputs=e.target.checked?[...g.inputs,value]:g.inputs.filter(v=>v!==value);
              })}/>{label}</label>)}
          </>}
          {!used && <Action onClick={()=>{modify(d=>{d[current.type].splice(current.index,1);});select({type:"events",index:0});}}>
            <Dismiss />Remove {event?"cause":"gate"}
          </Action>}
          {used && <small>Detach this item from the outcome and other gates before removing it.</small>}
        </>}
      </div>
    </div>}
  </>;
}
