"use client";
import {useMemo,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "@/components/cloud/ui";
import {byOrder} from "@/domain/studio/sweep/reduce";
import {stage,type Space,type Snapshot} from "./space";

/** For large hierarchies, repeated names make a tuple of 31 other
 * dimensions unreadable. Keep the path order and show each position. */
export function Locations({space,live,pick,selected,inspect,swap}:{
  space:Space;live:Snapshot;pick:(rank:string)=>void;selected:string;inspect:()=>void;swap:()=>void;
}){
  const [page,move]=useState(0);
  const groups:{path:string;size:number}[]=[];
  for(const d of space.dims){
    const path=d.label.includes(".")?d.label.slice(0,d.label.lastIndexOf(".")):"Root";
    if(groups.at(-1)?.path===path)groups.at(-1)!.size++;
    else groups.push({path,size:1});
  }
  const ranked=!!live.winner;
  const ordered=useMemo(()=>{
    const all=[...space.placements.values()];
    return ranked?all.sort((x,y)=>byOrder(live.checked.get(x.rank)!,live.checked.get(y.rank)!)):all;
  },[live.checked,space,ranked]);
  const size=12;
  const active=ordered.findIndex(p=>p.rank===selected);
  const offset=page*size;
  const end=Math.min(ordered.length,offset+size);
  const current=ordered[active];
  const options=Math.max(1,...space.dims.map(d=>d.values.length-1));
  return <div className="st-block st-list sw-locations">
    <div className="st-strip">
      <h3>{space.dims.length} positions · {ranked?"Best first":"Rank order"}</h3>
      <Action onClick={swap}>Compare one position</Action>
    </div>
    <div className="sw-location-scroll" role="region" tabIndex={0} aria-label="Installed choices by rank">
      <div style={{"--sw-count":space.dims.length} as React.CSSProperties}>
        <div className="sw-map-line">
          <small>{ranked?"Place":"Row"}</small>
          {groups.map((g,i)=><small key={i} title={g.path} style={{gridColumn:"span "+g.size}}>{g.path}</small>)}
          <small>Cost</small>
        </div>
        {ordered.slice(offset,end).map((p,j)=><SurfaceButton surface="studioInstallRow" key={p.rank}
          aria-label={"Inspect configuration "+p.rank+" · "+stage(p,live)} aria-pressed={p.rank===selected} onClick={()=>pick(p.rank)}>
          <span>{p.rank===live.winner?"◆ ":p.rank==="0"?"• ":""}{offset+j+1}</span>
          {p.choices.map((n,i)=>{
            const d=space.dims[i],v=d.values[n];
            return <span key={i} className="sw-mark" data-first={!i||i>0&&
              space.dims[i-1].label.split(".").slice(0,-1).join(".")!==d.label.split(".").slice(0,-1).join(".")}
              title={d.label+" · "+v} style={{"--sw-choice":n?(25+65*n/options)+"%":"0%"} as React.CSSProperties}>
              {n||"·"}</span>;
          })}
          <span className="sw-outcome" data-pass={live.checked.get(p.rank)?.passed}>{p.cost}</span>
        </SurfaceButton>)}
      </div>
    </div>
    <div className="st-strip">
      <small>{offset+1}–{end} of {ordered.length} · Dots keep the original. Numbers show option order.</small>
      <div className="st-actions">
        <Action disabled={page<=0} onClick={()=>move(page-1)}>Previous</Action>
        <Action disabled={active<0} onClick={()=>move(Math.floor(active/size))}>Locate rank</Action>
        <Action disabled={end===ordered.length} onClick={()=>move(page+1)}>Next</Action>
      </div>
    </div>
    {current&&<div className="st-strip">
      <small>Rank {current.rank} · {current.changes} changes · Screening {stage(current,live).toLowerCase()}</small>
      <Action onClick={inspect}>Inspect</Action>
    </div>}
  </div>;
}
