"use client";

import {useLayoutEffect,useMemo,useRef} from "react";
import type {Trace} from "@/domain/cloud/lineage/trace";
import {SurfaceButton} from "@/components/ui/button";
import {description,layout,type Selection} from "./layout";

export function Diagram({t,selected,target,pick}:{t:Trace;selected:Selection;target:number;pick:(id:number)=>void}){
  const {nodes,root}=t.frame;
  const d=useMemo(()=>layout(t,selected),[t,selected]);
  const viewport=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const view=viewport.current;
    if(!view)return;
    const left=d.slots.get(target)?.x;
    if(left===undefined)return;
    const x=view.scrollLeft;
    if(left<x||left+200>x+view.clientWidth)view.scrollLeft=left-view.clientWidth/2+92;
  },[d,target]);
  const omission=d.slots.size<t.before.queue.length;
  return <div className="wt-map">
    <Vertical d={d} t={t} target={target} pick={pick}/>
    <div className="wt-viewport" role="region" tabIndex={0} aria-label="Dependency diagram" ref={viewport}>
      <div className="wt-field" style={{width:d.width,height:d.h}}>
        <svg aria-hidden width={d.width} height={d.h} viewBox={"0 0 "+d.width+" "+d.h}>
          {d.bars.map(({stroke,a,b,active,lost,end,left})=>
            <path key={a+"-"+b} d={stroke+" m -6 -3 l 6 3 -6 3"} data-on={active} data-muted={lost} data-x={left} data-y={end}/>
          )}
        </svg>
        {d.cols.map((col,i)=><div className="wt-level" key={i} style={{left:i*240}}>
          <small>{!i&&!d.skip?"Starting record":i+d.skip===1?"1 hop":(i+d.skip)+" hops"}</small>
          {d.lanes[i+d.skip].length>col.length&&<small>+{d.lanes[i+d.skip].length-col.length} in list</small>}
        </div>)}
        {[...d.slots].map(([id,p])=>{
          const n=nodes[id],hidden=t.exclude.includes(id),missing=t.after.distance[id]<0;
          return <SurfaceButton key={n.key} type="button" surface="lineagePoint"
            style={{left:p.x,top:p.y}} data-wide={n.title.length>24} data-node={n.kind} data-start={id===root}
            data-on={d.route.has(id)} data-muted={missing} data-omit={hidden}
            aria-pressed={target===id} title={n.title+" · "+n.key}
            onClick={()=>pick(id)} aria-label={"Trace "+n.title+" "+description(n)}>
            <small>{n.kind}<span>{hidden?"Hidden":missing?"Disconnected":id===root?"Start":target===id?"Selected":
              d.critical.has(id)?"Required":shortKey(n.ref)}</span></small>
            <strong>{n.title}</strong>
          </SurfaceButton>;
        })}
      </div>
    </div>
    <div className="wt-legend">
      <span><i data-on/>{selected.before?"Original route":"Selected route"}</span>
      <span><i/>Other links</span>
      {t.exclude.length>0&&<span><i data-lost/>Unavailable</span>}
      <small>{omission?"Partial diagram · use the list to inspect every linked record.":
        t.exclude.length?"Columns keep the original hop count.":"Numbers show the original hop count."}</small>
    </div>
  </div>;
}
function shortKey(ref:string){return ref.replace(/^[a-z]+_/,"").slice(0,6);}
function Vertical({d,t,target,pick}:{d:ReturnType<typeof layout>;t:Trace;target:number;pick:(id:number)=>void}){
  const {nodes,root}=t.frame;
  const ids=[...d.slots.keys()];
  const height=40*ids.length;
  const row=new Map(ids.map((id,i)=>[id,20+i*40]));
  const offset=new Map(ids.map(id=>[id,Math.min(t.before.distance[id],4)*9+7]));
  const xb=(i:number)=>offset.get(i)!;
  const yb=(i:number)=>row.get(i)!;
  return <div className="wt-vertical">
    <svg aria-hidden width={58} height={height} viewBox={"0 0 58 "+height}>
      {d.bars.map(({a,b,lost,active})=>{
        const x=xb(a),end=xb(b),y=yb(a),to=yb(b);
        const reverse=end<=x;
        const curve=reverse?`M ${x} ${y} Q 53 ${y} 53 ${(y+to)/2} T ${end} ${to}`:
          `M ${x} ${y} V ${to-9} Q ${x} ${to} ${x+8} ${to} H ${end}`;
        return <path key={a+"-"+b} d={curve} data-on={active} data-muted={lost}/>;
      })}
      {ids.map(id=><circle key={id} cx={xb(id)} cy={yb(id)} r={id===target?4.5:3.5}
        data-on={d.route.has(id)} data-muted={t.after.distance[id]<0}/>)}
    </svg>
    <div>{ids.map(id=>{
      const n=nodes[id],mark=t.exclude.includes(id)?"Hidden":t.after.distance[id]<0?"Disconnected":
        id===root?"Start":id===target?"Selected":d.critical.has(id)?"Required":"";
      return <SurfaceButton key={id} surface="lineageEntry" type="button" aria-pressed={target===id}
        aria-label={"Trace "+n.title+" "+description(n)} data-muted={t.after.distance[id]<0}
        onClick={()=>pick(id)}>
        <span><strong>{n.title}</strong><small>{description(n)}{mark?" · "+mark:""}</small></span>
        <small>{t.before.distance[id]}</small>
      </SurfaceButton>;
    })}</div>
  </div>;
}
