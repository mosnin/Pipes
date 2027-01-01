"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import type {Actions} from "./result";
import type {Step} from "@/domain/studio/choice/policy";
const what=(s:Step)=>s.action??"Read "+s.probe;

function Plot({points,wait,limit}:{points:Step[];wait:number;limit:number}){
  const w=510,left=58,right=w-13,top=15,bottom=141;
  const end=Math.max(1,points.at(-1)!.wait,wait);
  const max=Math.max(1,limit,points[0].worst);
  const x=(v:number)=>left+(right-left)*v/end,y=(v:number)=>bottom-(bottom-top)*v/max;
  const line="M"+x(points[0].wait)+" "+y(points[0].worst)+
    points.slice(1).map(s=>"H"+x(s.wait)+"V"+y(s.worst)).join("")+"H"+right;
  const unit=(n:number)=>Math.abs(n)<100000?n:n.toExponential(1);
  return <svg className="fp-plot" role="img" aria-label="Minimum guaranteed regret by wait. See the table below." viewBox={"0 0 "+w+" 168"}>
    {[0,max/2,max].map(n=><g key={n}>
      <path d={"M"+left+" "+y(n)+"H"+right}/><text x={left-9} y={y(n)+4} textAnchor="end">{unit(n)}</text>
    </g>)}
    <path className="fp-limit" d={"M"+left+" "+y(limit)+"H"+right}/>
    <path className="fp-timer" d={"M"+x(wait)+" "+top+"V"+bottom}/>
    <path className="fp-cost" d={line}/>
    {points.map(s=><circle key={s.wait} cx={x(s.wait)} cy={y(s.worst)} r={s.wait===wait?4.2:3}/>)}
    <text x={left} y={161}>0</text>
    <text textAnchor="middle" x={(left+right)/2} y={161}>Maximum wait</text>
    <text textAnchor="end" x={right} y={161}>{end}</text>
  </svg>;
}
export function Waiting({result:r,run}:Actions){
  const {upper:u}=r.decision,{max_wait:wait}=r.plan;
  const [start,move]=useState(()=>Math.max(0,u.points.findIndex(p=>p.wait===u.selected?.wait)-4));
  return <>
    <div className="fp-box">
      <div className="fp-line"><h3>Cost of waiting</h3><small>Regret · {r.problem.unit}</small></div>
      {u.points.length?<>
        <Plot points={u.points} limit={r.problem.regret} wait={wait}/>
        <div className="fp-actions"><span data-tone="info">Worst regret</span><span data-tone="warn">Limit {r.problem.regret}</span><span>Current wait {wait}</span></div>
        <div className="fp-breaks">
          <div><small>Wait</small><small>First step</small><small>Regret</small><small>Limit</small></div>
          {u.points.slice(start,start+12).map(p=><SurfaceButton key={p.wait} aria-label={"Test wait "+p.wait} aria-pressed={p.wait===u.selected?.wait}
            onClick={()=>run({...r.plan,max_wait:p.wait})}>
            <strong>{p.wait}</strong><span>{what(p)}</span><strong>{p.worst}</strong>
            <span data-tone={p.worst<=r.problem.regret?"good":"warn"}>{p.worst<=r.problem.regret?"Pass":"Over"}</span>
          </SurfaceButton>)}
        </div>
        {u.points.length>12&&<div className="fp-actions">
          <Action disabled={!start} onClick={()=>move(Math.max(0,start-12))}>Previous</Action>
          <Action disabled={start+12>=u.points.length} onClick={()=>move(start+12)}>Next</Action>
        </div>}
        <small>Choose a row to test that deadline. Each row is the first wait at which a better guarantee becomes possible. A choice must pass every condition still possible on its branch.</small>
      </>:<p>No rule guarantees a choice at any wait with the available information.</p>}
    </div>
    <div className="fp-box">
      <h3>Compare first readings</h3>
      <div className="fp-data"><span>Decide now</span><small>{u.fixed?.action}</small><strong>{u.fixed?.worst??"No fixed choice"}</strong></div>
      {u.first.map(x=><div className="fp-data" key={x.probe}>
        <span>Read {x.probe}</span>
        <small>Fee {r.plan.probes[x.probe].cost} · Delay {r.plan.probes[x.probe].delay}</small>
        <strong>{x.selected?.worst??(x.possible!==null?"Needs "+x.possible+" steps":"No rule")}</strong>
      </div>)}
      <small>Each row fixes the first step and finds the best continuation within {wait} steps. All readings must finish before acting.</small>
    </div>
  </>;
}
