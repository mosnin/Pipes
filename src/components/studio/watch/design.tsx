"use client";

import { Input } from "@/components/ui/input";
import { useMemo, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { ArrowLeft, ArrowRight } from "@/components/ui/icon";
import { instruments,instrumentId,signalsOf,viewOf,type Instrument } from "@/domain/studio/watch/plant";
import { selectOptions } from "@/domain/studio/watch/price";
import type { Plan, Report } from "@/domain/studio/watch/report";
import { Menu } from "../controls";

export function Pager({total,start,size,go,label}:{total:number;start:number;size:number;go:(n:number)=>void;label:string}){
  return total>size?<div className="wt-row wt-pager">
    <Action aria-label={"Previous "+label} disabled={!start} onClick={()=>go(start-size)}><ArrowLeft/></Action>
    <small>{start+1}–{Math.min(start+size,total)} of {total}</small>
    <Action aria-label={"More "+label} disabled={start+size>=total} onClick={()=>go(start+size)}><ArrowRight/></Action>
  </div>:null;
}

function Cost({label,value,save}:{label:string;value:number;save:(n:number)=>void}){
  const [raw,type]=useState(String(value));
  return <div className="wt-value"><small className="wt-cost-label">Cost</small><Input density="compact" type="number" min={0} max={1000000} step={1} required aria-label={"Cost of "+label} value={raw}
    onChange={e=>type(e.target.value)}
    onKeyDown={e=>{
      if(e.key==="Enter")e.currentTarget.blur();
      if(e.key==="Escape")type(String(value));
    }}
    onBlur={e=>{
      if(e.target.validity.valid&&Number(raw)!==value)save(Number(raw));
      else type(String(value));
    }}/></div>;
}

const typeName=(i:Instrument)=>i.kind==="field"?"State":"Outside event";
const is=(a:Instrument,b:Instrument)=>instrumentId(a)===instrumentId(b);
const title=(i:Instrument)=>i.id||"Root";
function role(plan:Plan,i:Instrument){
  return plan.options.some(j=>is(i,j))?"Optional":signalsOf(plan.fixed).some(j=>is(i,j))?"Fixed":"Off";
}

export function Design({report:r,edit,decisions}:{report:Report;edit:(plan:Plan)=>void;decisions:()=>void}){
  const {plan,p,design:d}=r;
  const items=useMemo(()=>instruments(p),[p]);
  const [needle,set]=useState("");
  const matches=items.filter(i=>title(i).toLowerCase().includes(needle.toLowerCase()));
  const [start,go]=useState(0);
  const [warning,warn]=useState("");
  const fixed=signalsOf(plan.fixed);
  const selected=selectOptions(plan.options,plan.mask);
  function revise(item:Instrument,mode:string){
    const use=fixed.filter(f=>!is(f,item));
    const options=plan.options.filter(f=>!is(f,item));
    if(mode==="Fixed")use.push(item);
    if(mode==="Optional")options.push({...item,cost:2});
    const next=viewOf(use);
    if(options.length>10)return warn("Keep at most ten optional readings. Turn another off or mark it fixed.");
    if(next.fields.length>32||next.events.length>64)return warn("Use at most 32 fixed fields and 64 fixed events.");
    const mask=options.reduce((m,j,k)=>selected.some(s=>is(s,j))?m|(1<<k):m,0);
    warn("");
    edit({...plan,options,fixed:next,mask});
  }
  return <div className="wt-columns">
    <div>
      <div className="wt-row">
        <h3>Available readings</h3><small>{fixed.length} fixed · {selected.length} of {plan.options.length} optional</small>
        {!!plan.mask&&<Action className="wt-push wt-clear" onClick={()=>edit({...plan,mask:0})}>Clear selection</Action>}
      </div>
      {items.length>10&&<div className="wt-row"><Input density="compact" placeholder="Filter paths and events" aria-label="Filter readings"
        value={needle} onChange={e=>{set(e.target.value);go(0);}}/></div>}
      {warning&&<p role="alert" className="st-block">{warning}</p>}
      <div className="wt-sensors">
        <div className="wt-sensor wt-label"><span>Use</span><span>Signal</span><span>Scope</span><span>Cost</span></div>
        {matches.slice(start,start+10).map(i=>{
          const id=instrumentId(i),index=plan.options.findIndex(o=>is(o,i)),use=role(plan,i);
          const name=title(i);
          const active=use==="Fixed"||index>=0&&!!(plan.mask&(1<<index));
          return <div className="wt-sensor" key={id} data-active={active}>
            <Input density="compact" type="checkbox" aria-label={"Use "+typeName(i)+" "+name} checked={active} disabled={index<0}
              onChange={()=>edit({...plan,mask:plan.mask^(1<<index)})}/>
            <span><strong>{name}</strong><small>{typeName(i)}</small></span>
            <Menu label={"Scope of "+typeName(i)+" "+name} options={["Optional","Fixed","Off"]} value={use} choose={v=>revise(i,v)}/>
            {index>=0?<Cost key={plan.options[index].cost} value={plan.options[index].cost} label={typeName(i)+" "+name}
              save={cost=>edit({...plan,options:plan.options.map((o,k)=>k===index?{...o,cost}:o)})}/>:<span>—</span>}
          </div>;
        })}
        {!matches.length&&<p className="st-block">No matching readings</p>}
      </div>
      <Pager label="readings" total={matches.length} start={start} size={10} go={go}/>
      <div className="st-block st-list">
        <p>Fixed readings are always available. Compare up to ten optional readings at a time. Off excludes a reading. Costs are illustrative whole units per configuration. Use your own prices before making a decision.</p>
        <p>The dispatcher knows its acknowledged commands. An unmeasured outside transition still sends a tick.</p>
      </div>
    </div>
    <div>
      <div className="st-block st-list wt-recommend">
        <h3>{d.status==="minimum"?"Minimum cost":d.status==="feasible"?"Best checked cost":d.status==="unknown"?"Incomplete search":"No feasible selection"}</h3>
        {d.selected&&<>
          <strong className="wt-price">{d.selected.cost}</strong>
          <p>{selectOptions(plan.options,d.selected.mask).map(title).join(" + ")||"No optional readings"}</p>
          <small>{d.selected.memory} memory states · {d.selected.worst} events off target</small>
        </>}
        <p>Tested {d.tests.length} of {d.total} sets. {d.status==="minimum"?"Every cheaper set failed. ":""}
          {d.tiesComplete?(d.otherTies?d.otherTies+" other sets tie.":""):d.reason?"Stopped at "+d.reason+".":""}</p>
        <Action onClick={decisions}>{r.x.status==="impossible"?"Explain failure":"Inspect decisions"}</Action>
      </div>
      <Trials key={JSON.stringify([plan.options,plan.fixed,plan.rule])} r={r} edit={edit}/>
    </div>
  </div>;
}

function Trials({r,edit}:{r:Report;edit:(plan:Plan)=>void}){
  const [start,go]=useState(0);
  const {plan,design}=r;
  const trials=[...design.tests].sort((a,b)=>Number(b.status==="ready")-Number(a.status==="ready")||a.cost-b.cost);
  return <>
    <div className="wt-row"><h3>Compared sets</h3><small className="wt-push">Cost</small></div>
    {trials.slice(start,start+6).map(t=>{
      const name=selectOptions(plan.options,t.mask).map(title).join(" + ")||"No optional readings";
      return <SurfaceButton surface="watchChoice" key={t.mask} aria-pressed={t.mask===plan.mask}
        onClick={()=>edit({...plan,mask:t.mask})}>
        <span><strong>{name}</strong><small>{t.status==="ready"?"Verified":t.status==="impossible"?"No return guarantee":"Incomplete"}</small></span>
        <span>{t.cost}</span>
      </SurfaceButton>;
    })}
    <Pager label="compared sets" total={trials.length} start={start} size={6} go={go}/>
  </>;
}
