"use client";

import { Input } from "@/components/ui/input";
import {useState} from "react";
import type {CauseStudy} from "@/domain/studio/separation/causes";
import type {Event} from "@/domain/studio/separation/minimize";
import {Action} from "../../cloud/ui";

type Props={c:CauseStudy; id?:number; finish:(event?:Event)=>void};
export function EditCause({c,id,finish}:Props){
  const prior=id===undefined?undefined:c.groups[id];
  const [name,label]=useState(prior?.name??"");
  const [price,cost]=useState(String(prior?.cost??1));
  const [picked,assign]=useState(new Set<number>(prior?.wires));
  const [query,find]=useState("");
  const [size,more]=useState(24);
  const edges=c.r.lines.filter(({wire,rank})=>(rank+" "+wire.source+" "+wire.target).toLowerCase().includes(query.trim().toLowerCase()));
  const sorted=edges.slice().sort((a,b)=>a.rank-b.rank);
  const duplicate=c.groups.some((e,i)=>i!==id&&e.name===name.trim());
  const ok=name.trim()&&!duplicate&&Number.isInteger(+price)&&+price>0&&+price<=1_000_000&&picked.size>0;
  return <form className="cx-editor" onSubmit={e=>{
    e.preventDefault();
    if(ok)finish({name:name.trim(),cost:+price,wires:[...picked].sort((a,b)=>a-b)});
  }}>
    <strong>{prior?"Edit event":"New event"}</strong>
    <div className="cx-fields">
      <label>Event name<Input density="compact" autoFocus maxLength={96} value={name} required onChange={e=>label(e.target.value)}/></label>
      <label>Cost<Input density="compact" value={price} required type="number" min={1} max={1_000_000}
        step={1} onChange={e=>cost(e.target.value)}/></label>
    </div>
    {duplicate&&<p role="alert">Use a different event name.</p>}
    <small>An event removes every assigned wire. Several events can affect the same wire. Use whole units, up to 1,000,000.</small>
    <div className="sx-actions">
      <Action type="button" onClick={()=>assign(new Set([...picked,...c.r.analysis.near.crossing]))}>Add near cut</Action>
      <Action type="button" onClick={()=>assign(new Set())}>Clear</Action>
      <small>{picked.size} selected</small>
    </div>
    <Input density="compact" aria-label="Find wire" type="search" value={query} placeholder="Wire rank or address" onChange={e=>find(e.target.value)}/>
    <div className="cx-choices">
      {sorted.slice(0,size).map(({rank,wire})=><label key={rank}>
        <Input density="compact" type="checkbox" checked={picked.has(rank)} onChange={()=>{
          const next=new Set(picked);
          if(!next.delete(rank))next.add(rank);
          assign(next);
        }}/>
        <small>{rank} · {wire.source} → {wire.target}{c.r.omit.has(rank)?" · omitted":""}</small>
      </label>)}
      {size<sorted.length&&<Action type="button" onClick={()=>more(size+48)}>More wires</Action>}
      {!sorted.length&&<p>No matching wire.</p>}
    </div>
    <div className="sx-actions">
      <Action type="submit" primary disabled={!ok}>Apply event</Action>
      <Action type="button" onClick={()=>finish()}>Cancel</Action>
    </div>
  </form>;
}
