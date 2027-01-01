"use client";

import {useMemo,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Add,Subtract} from "@/components/ui/icon";
import {Tool} from "../context";
import {partition,type Item} from "@/domain/studio/structure/tree";
import type {PortStudy} from "@/domain/studio/ports/study";
import type {Shape} from "@/domain/studio/structure/arrange";
import {SectionDiagram} from "../structure/diagram";
import type {Side} from "./inspector";

type Props={v:PortStudy;shape:Shape;side:Side;edge?:number;clear:()=>void;back:(n:Item)=>void};

export function PortChart({v,shape,side,edge,clear,back}:Props){
  const {index,root,from,to}=v;
  const [zoom,resize]=useState(1);
  const [depth,scale]=useState(2);
  const [picked,select]=useState<Item>();
  const view=useMemo(()=>partition(index,root.path,{depth,focus:from.effective},to.effective),
    [index,root,from,to,depth]);
  const [focus,change]=useState<{view:typeof view;bundle:number}>();
  const bundle=focus?.view===view?focus.bundle:undefined;
  const group=bundle===undefined?undefined:view.groups[bundle];
  const n=picked&&index.items[picked.id]===picked?picked:undefined;
  const target=index.paths.get(to.effective)!;
  const t=side==="outside"?v.trace!.outer:v.trace!.inner;
  const marked=new Set(t.steps.map(e=>e.rank));
  const sum=group?.edges.filter(e=>marked.has(e.rank)).length;
  const message=n?n.path||"Root":group?sum+" of "+group.edges.length+" wires in this link are on the path":
    edge!==undefined?"Wire "+edge:(side==="outside"?"Via host":"Local")+" · "+t.steps.length+(t.steps.length===1?" wire":" wires");
  function reset(){
    change(undefined);select(undefined);clear();
  }
  return <>
    <div className="sx-legend">
      <span>{v.from.id} → {v.to.id} · {side==="outside"?"Via host":"Local"}</span>
      <div className="sx-depth">
        <Tool title="Show fewer levels" disabled={depth<=1} onClick={()=>{reset();scale(depth-1);}}><Subtract/></Tool>
        <span>Depth {Math.min(depth,root.height)} / {root.height}</span>
        <Tool title="Show more levels" disabled={depth>=root.height} onClick={()=>{reset();scale(depth+1);}}><Add/></Tool>
      </div>
    </div>
    <SectionDiagram view={view} shape={shape} show filter="all" zoom={zoom} bundle={bundle}
      overlay={{target,mode:"route",retain:true,marked,omitted:new Set()}} look={{edge,item:n}}
      inspect={bundle=>{reset();change({view,bundle});}} choose={item=>{reset();select(item);}}/>
    <div className="sx-bottom">
      <span className="ports-message" title={message}>{message}</span>
      {n&&<SurfaceButton surface="structureText" onClick={()=>back(n)}>Open</SurfaceButton>}
      {(n||group||edge!==undefined)&&<SurfaceButton surface="structureText" onClick={reset}>Reset</SurfaceButton>}
      <span className="sx-space"/>
      <Tool title="Zoom out diagram" onClick={()=>resize(Math.max(1,zoom/1.5))} disabled={zoom<=1}><Subtract/></Tool>
      <SurfaceButton surface="structureText" onClick={()=>resize(1)} aria-label="Fit path">{Math.round(zoom*100)}%</SurfaceButton>
      <Tool title="Zoom in diagram" onClick={()=>resize(Math.min(4,zoom*1.5))} disabled={zoom>=4}><Add/></Tool>
    </div>
  </>;
}
