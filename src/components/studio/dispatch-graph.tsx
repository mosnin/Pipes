"use client";

import { useEffect, useRef, useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { walk, type Strategy } from "@/domain/studio/schedules/strategy";
import { symbol } from "./schedule-setup";

/** Compact acyclic decision graph. Equal destinations share one line.
 * Buttons remain in reading order even when the layout turns vertical. */
export function DispatchGraph({machine,path,go}:{machine:Strategy;path:number[];go:(p:number[])=>void}) {
  const root=useRef<HTMLDivElement>(null);
  const [width,resize]=useState(700);
  useEffect(()=>{
    const el=root.current!;
    const observer=new ResizeObserver(entries=>resize(Math.max(1,Math.round(entries[0].contentRect.width))));
    observer.observe(el);
    return ()=>observer.disconnect();
  },[]);
  const {states}=machine;
  const level=states[0].turn;
  const depth=states.at(-1)!.turn-level;
  const layers=Array.from({length:depth+1},(_,i)=>states.filter(s=>s.turn===i+level));
  const vertical=width<Math.max(450,depth*75);
  const height=vertical?depth*58+45:Math.max(144,Math.max(...layers.map(l=>l.length))*44+8);
  const current=walk(machine,path);
  const route=Array.from({length:path.length+1},(_,i)=>walk(machine,path.slice(0,i))?.id);
  const paths:number[][]=[[]];
  const places=states.map(t=>{
    const n=t.turn-level,row=layers[n];
    const col=row.indexOf(t);
    const fraction=(col+.5)/row.length;
    if(vertical)return {x:width*fraction,y:22+n*58};
    return {x:23+n*(width-46)/Math.max(1,depth),y:height*fraction};
  });
  const edges=states.flatMap(s=>{
    const pairs=new Map<number,number[]>();
    s.next.forEach((k,j)=>{
      if(k===null)return;
      paths[k]??=[...paths[s.id],j];
      pairs.set(k,[...pairs.get(k)??[],j]);
    });
    return [...pairs].map(([k,lanes])=>{
      const {x,y}=places[s.id],{x:tx,y:ty}=places[k];
      const a=(tx+x)/2,b=(ty+y)/2;
      const line=vertical?"M"+x+" "+y+" C"+x+" "+b+" "+tx+" "+b+" "+tx+" "+ty:
        "M"+x+" "+y+" C"+a+" "+y+" "+a+" "+ty+" "+tx+" "+ty;
      const active=route[s.turn-level]===s.id&&route[s.turn-level+1]===k;
      return {from:s.id,to:k,line,x:a,y:b,lanes:lanes.map(symbol).join(""),active,
        option:s.id===current?.id};
    });
  }).sort((a,b)=>Number(a.active||a.option)-Number(b.active||b.option));
  const labels=edges.filter(e=>e.option||e.active||(
    edges.length<=24 && !edges.some(f=>f!==e && Math.abs(e.x-f.x)<30 && Math.abs(e.y-f.y)<18)));
  return <div ref={root} className="dp-graph" style={{height}} role="group" aria-label="Policy states">
    <svg viewBox={"0 0 "+width+" "+height} aria-hidden="true">
      {edges.map(e=><path key={e.from+"-"+e.to} d={e.line} data-active={e.active} data-next={e.option}/>)}
      {labels.map(e=><text key={e.from+"-"+e.to} data-mark={e.option||e.active} x={e.x} y={e.y} textAnchor="middle" dominantBaseline="central">{e.lanes}</text>)}
    </svg>
    {states.map(s=>{
      const where=s.owner==="done"?"Complete":"Turn "+s.turn+" · "+s.owner;
      const title="Q"+s.id+" · "+where+" · "+s.kept+" remaining";
      return <SurfaceButton key={s.id} data-on={route.includes(s.id)} data-for={s.owner}
        aria-label={title} title={title} aria-pressed={s.id===current?.id}
        style={{left:places[s.id].x,top:places[s.id].y}}
        onClick={()=>go(route.includes(s.id)?path.slice(0,s.turn-level):paths[s.id])}>{s.id}</SurfaceButton>;
    })}
  </div>;
}
