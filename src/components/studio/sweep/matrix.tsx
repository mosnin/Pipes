"use client";

import {useEffect,useMemo,useRef,useState,type KeyboardEvent} from "react";
import {ChevronRight,ChevronLeft} from "@/components/ui/icon";
import {Locations} from "./locations";
import {Tool} from "../context";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "@/components/cloud/ui";
import {Menu} from "../controls";
import {label,projection,stage,type Placement,type Snapshot,type Space} from "./space";

const compact=(v:string)=>v.replace(/ (?:drive|feedback)$/,"").replace(" and "," + ");
type Props={inspect:()=>void;space:Space;live:Snapshot;pick:(rank:string)=>void;selected:string};
export function Matrix({space,live,pick,selected,inspect}:Props){
  const [all,toggle]=useState(space.dims.length>5);
  const [axis,set]=useState(space.dims.length-1);
  const defaults=space.dims[axis]??space.dims[space.dims.length-1];
  const [offset,seek]=useState(0);
  const grid=useMemo(()=>projection(space,axis),[space,axis]);
  const count=10,last=Math.max(0,Math.floor((grid.rows.length-1)/count)*count);
  const start=Math.min(last,offset);
  const summary=space.dims.filter(d=>d!==defaults).map(d=>d.label).join(" · ")||"System";
  const maxCost=Math.max(1,...Array.from(space.placements.values(),p=>p.cost));
  const widest=Math.min(112,Math.max(22,...grid.cols.map(c=>compact(c.v).length*6+6)));
  const current=space.placements.get(selected);
  const viewport=useRef<HTMLDivElement>(null);
  const [overflow,edges]=useState({left:false,right:false});
  const visible=grid.rows.slice(start,start+count);
  const matched=current&&visible.find(row=>row.cells.get(current.choices[axis])?.rank===selected);
  const cursor=matched?selected:visible[0]?.cells.values().next().value?.rank;
  const states=new Set<string>([...space.placements.values()].map(p=>stage(p,live)));
  const toCurrent=()=>{
    if(current)seek(count*Math.floor(grid.rows.findIndex(row=>row.cells.get(current.choices[axis])?.rank===selected)/count));
  };
  useEffect(()=>{
    const v=viewport.current;if(!v)return;
    const check=()=>edges({left:v.scrollLeft>1,right:v.scrollWidth-v.scrollLeft>v.clientWidth+1});
    const observer=new ResizeObserver(check);
    observer.observe(v);
    v.addEventListener("scroll",check);
    const target=v.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if(target){
      const frame=v.getBoundingClientRect(),at=target.getBoundingClientRect();
      const first=frame.left+(v.querySelector("th")?.clientWidth??0);
      if(at.left<first)v.scrollLeft+=at.left-first-3;
      if(at.right>frame.right)v.scrollLeft+=at.right-frame.right+3;
    }
    check();
    return ()=>{observer.disconnect();v.removeEventListener("scroll",check);};
  },[axis,selected,start]);
  function shift(factor:number){
    const v=viewport.current;
    if(v)v.scrollBy({left:factor*Math.max(100,v.clientWidth-(v.querySelector("th")?.clientWidth??0)-25)});
  }
  function move(e:KeyboardEvent<HTMLButtonElement>){
    if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End"].includes(e.key))return;
    e.preventDefault();
    const button=e.currentTarget,td=button.closest("td"),tr=td?.closest("tr");
    if(!tr||!td)return;
    let next:HTMLButtonElement|null=null;
    if(e.key==="ArrowUp"||e.key==="ArrowDown"){
      const row=e.key==="ArrowUp"?tr.previousElementSibling:tr.nextElementSibling;
      next=row?.children[td.cellIndex]?.querySelector("button")??row?.querySelector("button")??null;
    }else{
      const options=Array.from(tr.querySelectorAll("button"));
      const i=options.indexOf(button)+(e.key==="ArrowRight"?1:-1);
      next=options[e.key==="Home"?0:e.key==="End"?options.length-1:i];
    }
    if(next?.dataset.rank){next.focus({preventScroll:true});pick(next.dataset.rank);}
  }
  function cell(p:Placement){
    const state=stage(p,live);
    const name="Rank "+p.rank+" · "+label(p,space.dims)+" · Cost "+p.cost+" · "+state;
    return <SurfaceButton key={p.rank} surface="studioSweepCell" aria-label={name} title={name}
      data-rank={p.rank} onKeyDown={move} tabIndex={p.rank===cursor?0:-1} data-state={state} aria-pressed={p.rank===selected}
      style={{"--sw-shade":Math.round(8+24*p.cost/maxCost)+"%"} as React.CSSProperties}
      data-chosen={p.rank===live.winner} onClick={()=>pick(p.rank)}>
      {p.rank===live.winner?"◆":live.frontier.has(p.rank)?"◇":p.rank==="0"?"•":state==="Passed"?"✓":state==="Invalid"?"×":""}
    </SurfaceButton>;
  }
  if(all)return <Locations key={live.winner??"screen"} space={space} live={live} pick={pick} selected={selected}
    inspect={inspect} swap={()=>toggle(false)}/>;
  return <div className="st-block sw-matrix">
    <div className="st-strip">
      <h3>Design space</h3>
      {space.dims.length>5&&<Action onClick={()=>toggle(true)}>Show all positions</Action>}
      <Menu label="Columns" value={String(axis)} options={space.dims.map((d,i)=>({value:String(i),label:d.label}))}
        choose={v=>{set(Number(v));seek(0);}}/>
    </div>
    {(overflow.left||overflow.right)&&<div className="st-strip sw-scroll-controls">
      <Tool disabled={!overflow.left} title="Earlier columns" onClick={()=>shift(-1)}><ChevronLeft/></Tool>
      <small>{grid.cols.length} choices · scroll across</small>
      <Tool disabled={!overflow.right} title="Later columns" onClick={()=>shift(1)}><ChevronRight/></Tool>
    </div>}
    <div className="sw-scroll" ref={viewport} role="region" aria-label="Design matrix">
      <table style={{"--sw-width":widest+"px","--sw-columns":grid.cols.length} as React.CSSProperties}>
        <thead><tr><th scope="col"><span title={summary}>{summary}</span></th>
          {grid.cols.map(({v,i})=><th key={i} scope="col" title={v}><span>{compact(v)}</span></th>)}</tr></thead>
        <tbody>{visible.map(row=>{
          const text=row.labels.map(compact).join(" · ")||"Installed";
          return <tr key={row.key}><th scope="row" title={row.labels.join(" · ")}><span>{text}</span></th>
            {grid.cols.map(({i})=><td key={i}>{row.cells.has(i)?cell(row.cells.get(i)!):<span className="sw-gap" title="Outside search"/>}</td>)}
          </tr>;
        })}</tbody>
      </table>
    </div>
    <div className="sw-key">
      {live.started?<>{["Queued","Running","Screened","Passed","Failed","Disagreement","Invalid"].filter(k=>states.has(k)).map(k=>
        <span key={k}><i data-state={k}/>{k}</span>)}
        {live.winner&&<span>◆ Selected</span>}{live.frontier.size>1&&<span>◇ Frontier</span>}</>:
        <><span><i data-state="Planned"/>Lower cost</span><span><i data-state="Cost"/>Higher cost</span></>}
      <span>• Installed</span>
    </div>
    {current&&<div className="st-strip sw-mobile-inspect">
      <small>Rank {current.rank} · Screening {stage(current,live).toLowerCase()} · Cost {current.cost}</small>
      <Action onClick={inspect}>Inspect</Action>
    </div>}
    {last>0&&<div className="st-strip sw-pages">
      <small>{start+1}–{Math.min(start+count,grid.rows.length)} of {grid.rows.length} rows</small>
      <div className="st-actions">
        <Action disabled={!start} onClick={()=>seek(start-count)}>Previous</Action>
        <Action onClick={toCurrent}>Find rank</Action>
        <Action disabled={start>=last} onClick={()=>seek(start+count)}>Next</Action>
      </div>
    </div>}
  </div>;
}
