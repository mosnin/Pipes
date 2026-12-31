"use client";

import {useMemo,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "../../cloud/ui";
import {Input} from "@/components/ui/input";
import {contains,findItems,type Item} from "@/domain/studio/structure/tree";
import type {Study} from "@/domain/studio/separation/study";

type Slot="from"|"to";
type Props={r:Study;pick?:Slot;select:(slot:Slot,n:Item)=>void;arm:(slot?:Slot)=>void;reverse:()=>void};
function Options({r,pick,select,arm}:Props&{pick:Slot}){
  const [term,search]=useState("");
  const [limit,show]=useState(20);
  const slot=pick==="from"?"start":"destination";
  const other=pick==="from"?r.to:r.from;
  const items=useMemo(()=>{
    const {index,view:{root}}=r;
    const pool=term.trim()?findItems(index,root,term):index.items.slice(root.id+1,root.end);
    return pool.filter(n=>n.variables&&!contains(n,other.id)&&!contains(other,n.id));
  },[term,r,other]);
  return <div className="rx-options">
    <div className="sx-find">
      <Input density="compact" autoFocus aria-label={"Find "+slot} value={term} placeholder="Find part, path or definition"
        onChange={e=>{search(e.target.value);show(20);}}
        onKeyDown={e=>{
          if(e.key==="Escape")arm();
          if(e.key==="Enter"&&items.length===1)select(pick,items[0]);
        }}/>
      <SurfaceButton surface="structureText" onClick={()=>arm()}>Close</SurfaceButton>
    </div>
    <div className="rx-options-scroll">
      {items.slice(0,limit).map(n=><SurfaceButton key={n.id} aria-label={"Set "+slot+" "+n.path} surface="routeOption"
        onClick={()=>select(pick,n)} aria-pressed={r[pick]===n}>
        <strong>{n.name}</strong><small>{n.path}</small>
      </SurfaceButton>)}
      {!items.length&&<p>No matching endpoints outside {other.path}.</p>}
      {items.length>limit&&<Action onClick={()=>show(limit+40)}>More parts</Action>}
    </div>
  </div>;
}
export function Endpoints(props:Props){
  const {r,pick,arm,reverse}=props;
  function end(key:Slot){
    const n=r[key],title=key==="from"?"From":"To";
    return <SurfaceButton surface="routeEndpoint" data-slot={key} aria-label={key==="from"?"Choose start":"Choose destination"}
      aria-expanded={pick===key} title={n.path} onClick={()=>arm(pick===key?undefined:key)}>
      <span>{title}</span><strong>{n.name}</strong><small>{n.path}</small>
    </SurfaceButton>;
  }
  return <div className="rx-endpoints">
    {end("from")}
    <SurfaceButton surface="structureText" aria-label="Reverse route" title="Reverse route" onClick={reverse}>⇄</SurfaceButton>
    {end("to")}
    {pick&&<Options key={pick} {...props} pick={pick}/>}
  </div>;
}
