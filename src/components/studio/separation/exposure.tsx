"use client";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {useMemo, useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "../../cloud/ui";
import type {CauseStudy} from "@/domain/studio/separation/causes";
import type {Panel} from "./selection";

type Props={c:CauseStudy; panel:Panel; choose:(id:number)=>void};
export function Exposure({c,panel,choose}:Props){
  const {r, groups, chosen, excluded} = c;
  const [filter,find]=useState("");
  const [show,narrow]=useState("touch");
  const [limit,more]=useState(48);
  const [offset,move]=useState(0);
  const {rows, width}=useMemo(()=>{
    // Each column is a complete route. A cell counts assigned surviving
    // wires, including multiple members of one event on the same route.
    const lookup=new Map<number,number>();
    r.analysis.routes.forEach((path,i)=>{for(const k of path)lookup.set(k,i);});
    const rows=groups.map(({name,cost,wires},id)=>{
      const counts=new Map<number,number>();
      for(const k of wires){
        const x=lookup.get(k);
        if(x!==undefined)counts.set(x,1+(counts.get(x)??0));
      }
      return {id,name,cost,counts};
    }).sort((a,b)=>Number(chosen.has(b.id))-Number(chosen.has(a.id))||
      b.counts.size-a.counts.size||a.cost-b.cost||a.id-b.id);
    return {rows,width:Math.min(8,r.count)};
  },[r,groups,chosen]);
  const visible=rows.filter(e=>(show==="all"||show==="cut"&&chosen.has(e.id)||show==="touch"&&e.counts.size>0||
    show==="excluded"&&excluded.has(e.id))&&e.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const first=Math.max(0,Math.min(offset,r.count-width));
  const cols=Array.from({length:width},(_,i)=>first+i);
  return <section className="sx-chart cx-table" aria-label="Route coverage">
    <div className="cx-toolbar">
      <Input density="compact" type="search" value={filter} onChange={e=>find(e.target.value)}
        aria-label="Filter causes" placeholder="Filter causes"/>
      <Select size="sm" aria-label="Included rows" value={show}
        onValueChange={choice=>narrow(choice)}
        options={[
            {value:"touch",label:"On these paths"},{value:"cut",label:"In this cut"},
            {value:"excluded",label:"Excluded"},{value:"all",label:"All events"}
          ]} />
      <small>{visible.length} of {groups.length}</small>
      {r.count>width&&<div className="sx-actions">
        <Action aria-label="Previous routes" disabled={!first} onClick={()=>move(first-width)}>←</Action>
        <small>{first+1}–{first+width} of {r.count}</small>
        <Action aria-label="Next routes" disabled={first+width>=r.count} onClick={()=>move(first+width)}>→</Action>
      </div>}
    </div>
    <div className="sx-graphic" tabIndex={0} aria-label="Assigned wires per path">
      <table>
        <thead><tr><th scope="col">Cause</th><th scope="col">Cost</th>
          {cols.map(i=><th key={i} scope="col">Path {i+1}</th>)}
        </tr></thead>
        <tbody>
          {visible.slice(0,limit).map(({id,name,cost,counts})=>
            <tr key={id} data-chosen={chosen.has(id)} data-event={id} data-focused={panel.event===id}
              data-excluded={excluded.has(id)}>
              <th scope="row"><SurfaceButton aria-pressed={panel.event===id} onClick={()=>choose(id)}
                surface="routeEvent" title={name}>
                <span>{name}</span>
                {chosen.has(id)?<small>Cut</small>:excluded.has(id)?<small>Excluded</small>:null}
              </SurfaceButton></th>
              <td>{cost}</td>
              {cols.map(i=><td data-hit={counts.has(i)} key={i}>{counts.get(i)??"–"}</td>)}
            </tr>)}
        </tbody>
      </table>
      {!visible.length&&<p className="cx-none">{!groups.length?"Add an event to start the comparison.":
        !r.count&&show==="touch"?"No path remains. Restore wires or choose All events.":"No matching causes."}</p>}
      {limit<visible.length&&<Action onClick={()=>more(limit+64)}>More events</Action>}
    </div>
    <small className="cx-key">Each cell counts wires on a path. Cut marks the selected events. Other routes can remain after a single event.</small>
  </section>;
}
