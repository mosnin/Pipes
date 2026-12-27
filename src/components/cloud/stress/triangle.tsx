"use client";

import {useId,type PointerEvent} from "react";
import {nearest,neighborhood,simplex,type Polygon,type Triple} from "@/domain/cloud/stress/geometry";
import type {Frontier} from "@/domain/cloud/stress/assess";

const x=(p:Triple)=>46+1.6*p[1]+3.2*p[2];
const y=(p:Triple)=>310-2.77*p[1];
function outline(area:Polygon){
  return area.map((p,i)=>(i?"L":"M")+x(p)+" "+y(p)).join("")+(area.length>2?" Z":"");
}
function Face({area,kind}:{area:Polygon;kind:string}) {
  if(!area.length)return null;
  if(area.length===1)return <circle className={kind} cx={x(area[0])} cy={y(area[0])} r={3}/>;
  return <path className={kind} d={outline(area)}/>;
}
const lines=simplex.flatMap((_,axis)=>Array.from({length:4},(_,k)=>{
  const a:Triple=[0,0,0],b:Triple=[0,0,0];
  a[axis]=b[axis]=20*(k+1);
  a[(axis+1)%3]=b[(axis+2)%3]=100-a[axis];
  return outline([a,b]);
})).join(" ");

export function RegimeDiagram({mix,shift,frontier,change}:{mix:Triple;shift:number;frontier:Frontier;change:(mix:Triple)=>void}){
  const label=useId();
  const adverse=frontier.binding.worst.weights;
  function move(e:PointerEvent<SVGSVGElement>){
    const m=e.currentTarget.getScreenCTM();
    if(!m)return;
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());
    const slow=(310-p.y)/2.77,outage=(p.x-46-1.6*slow)/3.2;
    change(nearest([100-slow-outage,slow,outage]));
  }
  return <svg className="mix-diagram" role="img" aria-labelledby={label} viewBox="0 0 412 344"
    onPointerDown={e=>{if(!e.isPrimary||e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);move(e);}}
    onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))move(e);}}
    onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}>
    <title id={label}>Operating mix. Normal {mix[0]}%, slow {mix[1]}%, outage {mix[2]}%. Adjust the percentages below or drag in the diagram.</title>
    <Face area={simplex} kind="mix-border"/>
    <path className="mix-grid" d={lines}/>
    <Face kind="mix-sample" area={frontier.observed}/>
    <Face kind="mix-safe" area={frontier.safe}/>
    <Face kind="mix-test" area={neighborhood(mix,shift)}/>
    <line className="mix-link" x1={x(mix)} y1={y(mix)} x2={x(adverse)} y2={y(adverse)}/>
    {frontier.binding.worst.moved>0&&<circle className="mix-adverse" cx={x(adverse)} cy={y(adverse)} r={5}/>}
    <circle className="mix-center" cx={x(mix)} cy={y(mix)} r={5.5}/>
    <text x="206" y="19" textAnchor="middle">Slow {mix[1]}%</text>
    <text x="12" y="334">Normal {mix[0]}%</text>
    <text x="400" y="334" textAnchor="end">Outage {mix[2]}%</text>
  </svg>;
}
