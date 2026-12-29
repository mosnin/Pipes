"use client";

import {useState} from "react";
import type {ProtectionStudy} from "@/domain/studio/separation/plans";
import type {Control} from "@/domain/studio/separation/protect";
import {contains} from "@/domain/studio/structure/tree";
import {Action} from "../../cloud/ui";
import {Segmented} from "@/components/ui/segmented";

type Pair=ProtectionStudy["pairs"][number];
type Common={x:ProtectionStudy;id?:number;cancel:()=>void};

function Price({value,set,tolerance=false}:{value:string;set:(v:string)=>void;tolerance?:boolean}){
  return <label className="cx-field">{tolerance?"Loss tolerance":"Cost"}
    <input className="rx-select" value={value} required type="number" min={tolerance?0:1}
      max={tolerance?1_000_000_000:1_000_000} step={1} onChange={e=>set(e.target.value)}/>
  </label>;
}

export function EditRoute({x,id,cancel,apply}:{apply:(p:Pair)=>void}&Common){
  const prev=id===undefined?undefined:x.pairs[id];
  const {index,view}=x.c.r;
  const items=index.items.slice(view.root.id+1,view.root.end).filter(i=>i.variables>0);
  const [from,source]=useState(prev?.focus??x.pairs[0].focus);
  const [to,target]=useState(prev?.to??"");
  const [price,set]=useState(String(prev?.tolerance??x.pairs[0].tolerance));
  const start=index.paths.get(from)!;
  const valid=items.filter(i=>!contains(i,start.id)&&!contains(start,i.id));
  const duplicate=x.pairs.some((p,i)=>i!==id&&p.focus===from&&p.to===to);
  const good=price!==""&&Number.isInteger(+price)&&+price>=0&&+price<=1_000_000_000&&!duplicate&&valid.some(i=>i.path===to);
  return <form className="cx-editor" onSubmit={e=>{
    e.preventDefault();
    if(good)apply({focus:from,to,tolerance:+price});
  }}>
    <strong>{prev?"Edit route "+(id!+1):"New route"}</strong>
    {id===0?<p>{from} → {to}</p>:<>
      <label className="cx-field">From part
        <select className="rx-select" value={from} onChange={e=>{source(e.target.value);target("");}}>
          {items.map(i=><option key={i.id} value={i.path}>{i.path}</option>)}
        </select>
      </label>
      <label className="cx-field">To part
        <select className="rx-select" value={to} onChange={e=>target(e.target.value)}>
          <option value="">Choose a destination</option>
          {valid.map(i=><option key={i.id} value={i.path}>{i.path}</option>)}
        </select>
      </label>
    </>}
    {duplicate&&<p role="alert">This route already has a tolerance.</p>}
    <Price tolerance value={price} set={set}/>
    <p>Keep at least one directed path through every combination of failures up to this total cost, including the exact limit.</p>
    <div className="sx-actions">
      <Action type="submit" primary disabled={!good}>Apply route</Action>
      <Action type="button" onClick={cancel}>Cancel</Action>
    </div>
  </form>;
}

function toggle(ids:Set<number>,id:number){
  const next=new Set(ids);
  if(!next.delete(id))next.add(id);
  return next;
}
const order=(a:number,b:number)=>a-b;
type Group="events"|"wires";
const groups=[{label:"Events",value:"events" as const},{label:"Wires",value:"wires" as const}];
export function EditControl({x,id,cancel,apply,loss}:Common&{apply:(o:Control)=>void;loss?:number}){
  const {problem,plan,c}=x;
  const prev=id===undefined?undefined:problem.controls[id];
  const row=loss===undefined?undefined:plan.obstacles[loss];
  const [name,label]=useState(prev?.name??"");
  const [price,set]=useState(String(prev?.cost??1));
  const [state,status]=useState<Control["state"]>(prev?.state??"available");
  const [events,prevent]=useState(new Set(prev?.events));
  const [wires,shield]=useState(new Set(prev?.wires));
  const [mode,pick]=useState<Group>(prev?.wires.length&&!prev.events.length?"wires":"events");
  const [query,find]=useState("");
  const [size,more]=useState(32);
  const byEvent=mode==="events";
  const target=byEvent?events:wires;
  const options=byEvent?problem.events.map((e,i)=>({id:i,text:e.name+" · "+e.wires.length+" active",disabled:e.wires.length===0})):
    c.r.edges.map(({wire,rank})=>({id:rank,text:wire.source+" → "+wire.target,disabled:false}));
  const match=query.trim().toLowerCase();
  const visible=options.filter(({id,text})=>(id+" "+text).toLowerCase().includes(match));
  const duplicate=problem.controls.some((e,i)=>i!==id&&e.name===name.trim());
  const ok=name.trim()&&!duplicate&&Number.isInteger(+price)&&+price>0&&+price<=1_000_000&&events.size+wires.size>0;
  return <form className="cx-editor" onSubmit={e=>{
    e.preventDefault();
    if(ok)apply({name:name.trim(),cost:+price,state,events:[...events].sort(order),wires:[...wires].sort(order)});
  }}>
    <strong>{prev?"Edit control":"New control"}</strong>
    <div className="cx-fields">
      <label>Control name<input className="rx-select" maxLength={96} value={name} required onChange={e=>label(e.target.value)}/></label>
      <Price value={price} set={set}/>
    </div>
    {duplicate&&<p role="alert">Use a different control name.</p>}
    <label className="cx-field">Availability
      <select className="rx-select" value={state} onChange={e=>status(e.target.value as Control["state"])}>
        <option value="available">Available</option><option value="required">Required</option><option value="excluded">Excluded</option>
      </select>
    </label>
    <small>One cost covers all selected targets. Prevent whole events or shield individual wires against every event.</small>
    <div className="sx-actions">
      <Segmented<Group> label="Target type" size="sm" options={groups} value={mode} onValueChange={v=>{pick(v);find("");more(32);}}/>
      <small>{events.size} {events.size===1?"event":"events"} · {wires.size} {wires.size===1?"wire":"wires"}</small>
    </div>
    {row&&<Action type="button" disabled={byEvent?!row.events.length:!row.crossing.length} onClick={()=>{
      if(byEvent)prevent(new Set([...events,...row.events]));else shield(new Set([...wires,...row.crossing]));
    }}>{byEvent?"Add events from loss ":"Add wires from loss "}{loss!+1}</Action>}
    <input aria-label="Find target" className="rx-select" type="search" value={query}
      placeholder={byEvent?"Event ID or name":"Wire rank or address"} onChange={e=>find(e.target.value)}/>
    <div className="cx-choices" key={mode}>
      {visible.slice(0,size).map(({id,text,disabled})=><label key={id}>
        <input type="checkbox" checked={target.has(id)} disabled={disabled&&!target.has(id)}
          onChange={()=>byEvent?prevent(toggle(events,id)):shield(toggle(wires,id))}/>
        <small>{id} · {text}</small>
      </label>)}
      {size<visible.length&&<Action type="button" onClick={()=>more(size+48)}>More targets</Action>}
      {!visible.length&&<p>No matching targets.</p>}
    </div>
    <div className="sx-actions">
      <Action type="submit" primary disabled={!ok}>Apply control</Action>
      <Action type="button" onClick={cancel}>Cancel</Action>
      <Action type="button" onClick={()=>{prevent(new Set());shield(new Set());}}>Clear</Action>
    </div>
  </form>;
}
