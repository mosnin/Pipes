"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Action } from "@/components/cloud/ui";
import { Add, Subtract } from "@/components/ui/icon";
import type { FailureAnalysis } from "@/domain/studio/failure/risk";
import { Tool, useStudio } from "./context";
import { toggleList } from "./controls";

export type FaultRow=FailureAnalysis["tree"][number];
export function chance(p:number) {
  if(!Number.isFinite(p)) return "Required";
  if(p===0 || p===1) return (100*p)+"%";
  if(p<1e-7) return (p*100).toExponential(2)+"%";
  if(p>.999999) return ">99.9999%";
  if(p>.9999) return Number((100*p).toFixed(4))+"%";
  return Number((100*p).toPrecision(4))+"%";
}
function role(n:FaultRow) {
  if(!n.inputs) return n.key?.startsWith("@") ? "Shared" : "Cause";
  return n.threshold===1 ? "Any" : n.threshold===n.inputs.length ? "All" : n.threshold+" of "+n.inputs.length;
}
type Card={x:number;y:number;layer:number;children:string[];parents:string[];id:string;item:FaultRow};
const w=137,h=66,dx=151,dy=96;

/** Draw each shared cause once with all of its parent edges. A bounded
 * neighborhood view avoids attempting to render a thousand-node graph. */
export function failureLayout(data:FailureAnalysis,origin:string) {
  const keys=new Map(data.tree.map(n=>[n.id,n.key??n.id]));
  const nodes=new Map<string,Card>();
  for(const item of data.tree) {
    const id=keys.get(item.id)!;
    if(!nodes.has(id)) nodes.set(id,{x:0,y:0,layer:0,children:(item.inputs??[]).map(k=>keys.get(k)!),
      parents:[],id,item});
  }
  const root=keys.get(origin)??keys.get(data.root)!;
  const shown=new Set([root]);
  for (const id of shown) {
    const node=nodes.get(id)!;
    for(const c of node.children) if(shown.size<80 || shown.has(c)) {
      nodes.get(c)!.parents.push(id);
      shown.add(c);
    }
  }
  // The analysis is already in dependency order. A shared node can have
  // parents at different depths, so assign the longest incoming path.
  for(const n of [...data.tree].reverse()) {
    const id=keys.get(n.id)!;
    if(!shown.has(id)) continue;
    const node=nodes.get(id)!;
    for(const c of node.children) {
      const child=nodes.get(c)!;
      child.layer=Math.max(node.layer+1,child.layer);
    }
  }
  const layers:Card[][]=[];
  for(const id of shown) {
    const n=nodes.get(id)!;
    (layers[n.layer]??=[]).push(n);
  }
  const width=Math.max(1,...layers.map(l=>l.length))*dx+8, height=layers.length*dy-8;
  for(const layer of layers) layer.forEach((n,i)=>{
    n.x=width*(i+.5)/layer.length;
    n.y=n.layer*dy+11;
  });
  // Pull parents toward their children, then separate neighboring labels.
  for(let k=layers.length-2;k>0;k--) {
    const row=layers[k];
    for(const n of row) {
      const kids=n.children.filter(c=>shown.has(c));
      if(kids.length) n.x=kids.reduce((v,id)=>v+nodes.get(id)!.x,0)/kids.length;
    }
    row.sort((a,b)=>a.x-b.x);
    row.forEach((n,i)=>{n.x=Math.max(i ? row[i-1].x+dx : dx/2,n.x);});
    for(let i=row.length-1;i>=0;i--) row[i].x=Math.min(row[i].x,row[i+1]?row[i+1].x-dx:width-dx/2);
  }
  // In a wide tier a common cause belongs between the branches it affects.
  // Reorder only leaves so deeper groupings remain aligned.
  for(const row of layers) {
    const leaves=row.filter(n=>!n.children.length);
    const places=leaves.map(n=>n.x);
    function owner(n:Card) {
      return n.parents.length ? n.parents.reduce((v,k)=>v+nodes.get(k)!.x,0)/n.parents.length : n.x;
    }
    leaves.sort((a,b)=>owner(a)-owner(b)).forEach((n,i)=>{n.x=places[i];});
    row.sort((a,b)=>a.x-b.x);
  }
  if(layers[1]) {
    const row=layers[1],mid=(row[0].x+row[row.length-1].x)/2;
    const shift=Math.min(width-row[row.length-1].x-dx/2,Math.max(dx/2-row[0].x,width/2-mid));
    for(const n of row) n.x+=shift;
  }
  const list=layers.flat();
  return {width,height,list,keys,nodes,shown,root,clipped:!!list.find(n=>n.children.some(id=>!shown.has(id)))};
}

type Props={data:FailureAnalysis;selected:string;pick:(id:string)=>void};
export function FaultGraph({data,selected,pick}:Props) {
  const { a }=useStudio();
  const [zoom,scale]=useState<number>();
  const [origin,focus]=useState(data.root);
  const [mode,view]=useState<"Diagram"|"List">("Diagram");
  const [available,resize]=useState(0);
  const box=useRef<HTMLDivElement>(null);
  const map=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!box.current) return;
    const adjust=new ResizeObserver(([v])=>resize(v.contentRect.width));
    adjust.observe(box.current);
    return ()=>adjust.disconnect();
  },[]);
  const layout=useMemo(()=>failureLayout(data,origin),[data,origin]);
  const {width,height,list,nodes,keys,shown}=layout;
  const current=keys.get(selected)??selected;
  const highlighted=new Set<string>(current===layout.root ? [] : [current]);
  for(const id of highlighted) for(const parent of nodes.get(id)?.parents??[]) highlighted.add(parent);
  const fit=Math.min(1,(available||width)/width);
  const size=zoom??Math.max(.85,fit);
  useEffect(()=>{
    const pane=map.current;
    if(!pane || mode!=="Diagram") return;
    const center=()=>{pane.scrollLeft=Math.max(0,(width*size-pane.clientWidth)/2);};
    const observer=new ResizeObserver(center);
    observer.observe(pane);
    center();
    return ()=>observer.disconnect();
  },[width,size,mode,available,origin]);
  const display=(n:Card)=>{
    if(n.item.key?.startsWith("@") && n.parents.length>1) return n.parents.length+" uses";
    const s=a.scopes.get(n.item.scope);
    if(!s || s.path===data.path) return "System";
    const parent=s.path.split(".").slice(0,-1).join(".");
    const parentName=parent!==data.path ? a.scopes.get(parent)?.name : "";
    return parentName?parentName+" / "+s.name:s.name;
  };
  const selectedNode=nodes.get(current);
  const [start,setStart]=useState(0);
  const visible=mode==="List" ? list.slice(start,start+20) : list;
  const edge=(n:Card,c:Card)=>{
    const from=n.y+h,to=c.y,mid=(from+to)/2;
    return "M"+n.x+" "+from+" C"+n.x+" "+mid+" "+c.x+" "+mid+" "+c.x+" "+to;
  };
  return <div className="rf-graph" ref={box}>
    <div className="rf-tools">
      {toggleList(["Diagram","List"] as const,mode,view,"Failure display")}
      {selectedNode?.children.length && selectedNode.item.id!==origin ?
        <Action onClick={()=>{focus(selectedNode.item.id);setStart(0);scale(undefined);}}>Focus branch</Action>:null}
      {origin!==data.root && <Action onClick={()=>{focus(data.root);pick(data.root);setStart(0);scale(undefined);}}>Whole tree</Action>}
      {mode==="Diagram" && <div className="st-actions">
        <Tool title="Zoom out" onClick={()=>scale(Math.max(.15,size-.15))}><Subtract /></Tool>
        <Action title="Fit width" onClick={()=>scale(Math.max(.15,fit))}>Fit</Action>
        <Tool title="Zoom in" onClick={()=>scale(Math.min(2,size+.15))}><Add /></Tool>
      </div>}
    </div>
    {layout.clipped && <p className="rf-note">Showing the first {list.length} nodes. Choose a gate and focus its branch to see more.</p>}
    <div className="rf-map" ref={map} data-layout={mode} role="region" aria-label="Failure diagram">
      <div style={mode==="Diagram"?{width:width*size,height:height*size,marginInline:"auto",overflow:"clip"}:{}}>
        <div className="rf-field" style={mode==="Diagram"?{width,height,transform:"scale("+size+")"}:{}}>
          {mode==="Diagram" && <svg width={width} height={height} aria-hidden="true">
            {visible.flatMap(n=>n.children.filter(k=>shown.has(k)).map((k,i)=>
              <path key={n.id+"-"+i} d={edge(n,nodes.get(k)!)} data-shared={k.startsWith("@")}
                data-path={highlighted.has(n.id) && highlighted.has(k)} />))}
          </svg>}
          {visible.map(n=><SurfaceButton key={n.id} surface="studioFault" aria-pressed={n.id===current}
            data-path={highlighted.has(n.id)} data-observed={n.item.key && data.causes.find(c=>c.key===n.item.key)?.fixed}
            style={mode==="Diagram"?{left:n.x-w/2,top:n.y,width:w,height:h}:{}}
            title={n.id+" · "+n.item.name} onClick={()=>pick(n.item.id)}>
            {mode==="Diagram" && <span className="rf-owner">{display(n)}</span>}
            <span>{n.item.name}</span>
            <small><span>{role(n.item)}</span>{chance(n.item.p)}</small>
            {mode==="List" && <small>{n.id}</small>}
          </SurfaceButton>)}
        </div>
      </div>
    </div>
    {mode==="List" && list.length>20 && <div className="st-actions">
      <Action disabled={start===0} onClick={()=>setStart(start-20)}>Previous</Action>
      {start+1}–{Math.min(start+20,list.length)} of {list.length}
      <Action disabled={start+20>=list.length} onClick={()=>setStart(start+20)}>Next</Action>
    </div>}
  </div>;
}
