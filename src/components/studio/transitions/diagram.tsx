"use client";

import { useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { prettyUnit } from "@/domain/studio/evaluate";
import type { Result } from "@/domain/studio/transitions/run";
import type { Review } from "@/domain/studio/transitions/solver";
import { number } from "../context";

type Vertex={mask:number;rank:number;x:number;y:number;id:number};
function weight(mask:number){
  let n=0;
  for(;mask;mask&=mask-1)n++;
  return n;
}

// One bit per local setting. A step always finishes exactly one more.
// Above five dimensions draw the immediate neighbourhood of a case.
// This limits only the drawing. All combinations still enter the check.
function layout(trial:Review,at:number){
  const count=trial.jobs.length,close=count>5;
  const pivot=trial.cases.indexOf(at);
  const columns=Array.from({length:close?3:count+1},()=>[] as Vertex[]);
  trial.cases.forEach((id,mask)=>{
    if(close&&weight(pivot^mask)>1)return;
    const rank=weight(mask);
    const column=close?rank-weight(pivot)+1:rank;
    columns[column].push({id,mask,rank,x:column*100/(columns.length-1),y:0});
  });
  for(const col of columns)col.forEach((v,j)=>{v.y=100*(j+.5)/col.length;});
  const rows=Math.max(...columns.map(t=>t.length));
  const points=columns.flat(),byMask=new Map(points.map(p=>[p.mask,p]));
  const links=points.flatMap(a=>trial.jobs.flatMap((job,i)=>{
    const b=byMask.get(a.mask|1<<i);
    return !b||b===a?[]:[{a,b,job}];
  }));
  return {points,links,close,rows,pivot};
}

export function CompletionMap({r,trial,index,verdict,select}:{
  r:Result;trial:Review;index:number;verdict:(i:number)=>string;select:(i:number)=>void;
}){
  const [hover,show]=useState<number>();
  const at=trial.cases.includes(index)?index:trial.witness;
  const {points,links,close,rows,pivot}=layout(trial,at);
  const focus=points.find(p=>p.id===hover)??points.find(p=>p.id===at)!;
  const label=(id:number)=>"Case "+id+" · "+verdict(id)+" · "+number(r.facts[id].value)+" "+prettyUnit(r.unit);
  const path=(job:number)=>r.quote.changes[job].path;
  const selected=new Set(trial.jobs.filter((_,k)=>focus.mask&1<<k));
  const order=[...selected,...trial.jobs.filter(j=>!selected.has(j))];
  const trail=[0];
  for(const job of order)trail.push(trail.at(-1)!|1<<trial.jobs.indexOf(job));
  const lit=(a:Vertex,b:Vertex)=>close||trail[a.rank]===a.mask&&trail[b.rank]===b.mask;
  const hot=(v:Vertex)=>verdict(v.id)!=="Pass";
  const rowsHeight=Math.max(102,rows*38);
  return <section className="handoff-diagram" aria-label="Partial completion diagram">
    <div className="handoff-caption">
      <strong>{close?"One change away":"Completion paths"}</strong>
      <span>{trial.cases.length} combinations</span>
    </div>
    <div className="handoff-axes"><span>{close?"One fewer":"Start"}</span>
      <span>{weight(pivot)} of {trial.jobs.length} changed</span>
      <span>{close?"One more":"End"}</span>
    </div>
    <div className="handoff-map" style={{height:rowsHeight}}>
      <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {[false,true].map(active=><g key={String(active)} data-lit={active}>
          {links.filter(({a,b})=>lit(a,b)===active).map(({a,b,job})=>{
            const mid=(a.x+b.x)/2;
            return <path key={a.id+"-"+b.id} vectorEffect="non-scaling-stroke"
              data-issue={active&&(hot(a)||hot(b))}
              d={`M${a.x},${a.y} C${mid},${a.y} ${mid},${b.y} ${b.x},${b.y}`}>
              <title>{path(job)}</title></path>;
          })}
        </g>)}
      </svg>
      {points.map(v=><SurfaceButton key={v.id} className="handoff-point" data-issue={hot(v)}
        aria-pressed={at===v.id} aria-label={"Inspect "+label(v.id)} title={label(v.id)}
        style={{left:v.x+"%",top:v.y+"%"}} onMouseEnter={()=>show(v.id)} onMouseLeave={()=>show(undefined)}
        onFocus={()=>show(v.id)} onBlur={()=>show(undefined)} onClick={()=>{show(undefined);select(v.id);}}>
        {v.id}
      </SurfaceButton>)}
    </div>
    <div className="handoff-caption" aria-live="polite">
      <strong className={hot(focus)?"cc-warning":""}>{label(focus.id)}</strong>
      <span>{selected.size?Array.from(selected).map(path).join(", "):"No change in this round"}</span>
    </div>
    <p>{close?"Select a neighbor to recenter, or jump to a case in the table.":
      "Each line adds one setting. The highlighted path shows one order through this case."} A dashed outline marks a case that cannot pass.</p>
    {!close&&<details>
      <summary>Trace this order</summary>
      {trail.map((mask,k)=>{
        const id=trial.cases[mask];
        return <SurfaceButton key={id} className="handoff-turn" aria-pressed={id===at} onClick={()=>select(id)}>
          <span>{k?k+" · "+path(order[k-1]):"Start"}</span>
          <span className={verdict(id)==="Pass"?"":"cc-warning"}>{label(id)}</span>
        </SurfaceButton>;
      })}
    </details>}
  </section>;
}
