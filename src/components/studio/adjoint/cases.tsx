"use client";

import {SurfaceButton} from "@/components/ui/button";
import type {Report} from "@/domain/studio/adjoint/review";
import {range} from "../context";
import {n,qty,signed} from "./numbers";

export type Cursor={index:number;chooseCase:(index:number)=>void;modified:(changed:boolean)=>void};

/** One axis for the complete trial. The target range is shaded and
 * clipped to the displayed domain. Both marks keep their own units. */
export function ReplayChart({r,index,chooseCase}:Omit<Cursor,"modified">&{r:Report}){
  const trial=r.trial;
  if(!trial?.cases.length)return null;
  const {min,max}=r.goal;
  const points=trial.cases.flatMap(c=>[c.before,c.after]);
  if(min!==undefined)points.push(min);
  if(max!==undefined)points.push(max);
  const low=Math.min(...points),high=Math.max(...points);
  const size=Math.max(Math.abs(low),Math.abs(high),Number.MIN_VALUE);
  const extent=high/size-low/size;
  const pct=(x:number)=>extent>0?4+92*((x/size-low/size)/extent):50;
  const left=min===undefined?0:pct(min),right=max===undefined?100:pct(max);
  const shaded=min!==undefined||max!==undefined;
  return <section className="sv-cases" aria-label="Replay comparison">
    <div className="st-block">
      <div className="sv-line"><h3>{r.goal.name}</h3><span>{range(r.goal,r.unit)}</span></div>
      <p>{r.selected.name} · {signed(trial.change)}{r.selected.copies>1?" per copy":""}</p>
      <div className="sv-key">
        <span><i/>Before</span><span><i/>After</span>
        {shaded&&<span><i/>Target</span>}
      </div>
    </div>
    <div className="sv-rows">
      <div className="sv-pair sv-caption"><span>Case</span>
        <span>{n(low)}{low!==high&&<span>{n(high)}</span>}</span><span>After</span></div>
      {trial.cases.map((c,i)=>{
        const a=pct(c.before),b=pct(c.after);
        const miss=min!==undefined&&c.after<min||max!==undefined&&c.after>max;
        return <SurfaceButton key={i} aria-pressed={index===i} surface="studioReplayPair" onClick={()=>chooseCase(i)}
          aria-label={"Compare "+c.name+(c.fine?" half step":" original step")}
          title={qty(c.before,r.unit)+" → "+qty(c.after,r.unit)} data-miss={miss}>
          <span>{c.name}<small>{c.fine?"Half step":"Original step"}</small></span>
          <span className="sv-track" aria-hidden>
            {shaded&&<span style={{left:left+"%",width:right-left+"%"}}/>}
            <em style={{left:Math.min(a,b)+"%",width:Math.abs(a-b)+"%"}}/>
            <i style={{left:a+"%"}}/><i style={{left:b+"%"}}/>
          </span>
          <span>{n(c.after)}</span>
        </SurfaceButton>;
      })}
    </div>
    <div className="st-block"><small>Each row compares the same measurement before and after the proposed setting change. Select a case to inspect its checks.</small></div>
  </section>;
}
