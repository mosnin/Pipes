"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {Field,Menu} from "../controls";
import type {Review,Check} from "@/domain/studio/continuous/solver";
import type {Choice,Playback} from "@/domain/studio/continuous/play";
import {Range,brief,when} from "./range";

type Driver=NonNullable<Choice["driver"]>;
const labels={first:"First crossing",peak:"Highest reading",trough:"Lowest reading",threshold:"Rate threshold"};
export type Player={run? : Playback;play:(q:Choice)=>void;busy:boolean};
export function Replay({r,c,target,player}:{r:Review;c:Check;target:number;player:Player}){
  const [source,pick]=useState<Driver>(c.firstViolation?"first":c.target.hi!==undefined?"peak":"trough");
  const [scale,set]=useState(1),[time,seek]=useState<number>();
  const [page,turn]=useState(0);
  const inputs={first:c.firstViolation,peak:c.peak,trough:c.trough,threshold:c.reserve?.driver};
  const input=inputs[source]!;
  const {step,clock}=r;
  const run=player.run?.choice.target===target&&player.run.choice.driver===source&&player.run.choice.scale===scale?player.run:undefined;
  const data=run?.readings[target],at=Math.min(time??run?.i??input.i,run?.i??input.i);
  const shown=input.schedule.slice(8*page,8*page+8);
  return <div className="ct-flow">
    <div className="ct-run">
      <Menu label="Replay input" value={source} choose={value=>{pick(value as Driver);seek(undefined);turn(0);}}
        options={(Object.keys(labels) as Driver[]).filter(k=>inputs[k]).map(value=>({value,label:labels[value]}))}/>
      {r.channels.length>0&&<Field label="Rate multiplier" type="number" min={0} max={1e9}
        value={Number.isFinite(scale)?scale:""} onChange={e=>{set(e.target.valueAsNumber);seek(undefined);}}/>}
      <Action primary disabled={player.busy||!(scale>=0&&scale<=1e9)} onClick={()=>{
        seek(undefined);player.play({target,driver:source,scale,detail:true});
      }}>{player.busy?"Playing…":"Play input"}</Action>
    </div>
    {data&&run?<div className="ct-flow" aria-live="polite">
      <div className="ct-line">
        <strong data-state={data.first===null?"":"violation"}>{data.first===null?"No confirmed crossing at readings":
          "Outside at "+when(data.first,run.step)+" "+clock}</strong>
        <span>{when(at,run.step)} {clock} · {brief(data.series[at].low,9)} {data.unit}</span>
      </div>
      <Range item={c} step={run.step} clock={clock} at={at} move={seek} run={data}/>
      <div className="ct-flow">
        <h3>Same input at {brief(run.time,8)} {clock}</h3>
        {run.readings.map(q=><div className="ct-line" key={q.path}>
          <span>{q.path}</span>
          <span title={q.low+" … "+q.high} data-state={q.series[run.i].outside.length?"violation":""}>{brief(q.low,10)} {q.unit}</span>
        </div>)}
        <small>All outputs use one drive sequence. A replay checks its readings only.</small>
      </div>
    </div>:<p>Run forward from the installed initial values to {brief(input.time,8)} {clock} using the choices below.</p>}
    {input.set.length>0&&<div className="ct-flow">
      <h3>Held values and starting errors</h3>
      {input.set.map(x=><div className="ct-line" key={x.path}><span>{x.path}</span><span>{x.kind==="initial"?"Add ":""}{x.value}</span></div>)}
    </div>}
    {input.schedule.length>0&&<div className="ct-flow">
      <div className="ct-line">
        <h3>Channel levels</h3>
        <small>{8*page+1}–{8*page+shown.length} of {input.schedule.length}</small>
      </div>
      <small>Multiply each signed rate by its level and the rate multiplier. Each interval ends as the next begins.</small>
      {shown.map(x=><div className="ct-line ct-pulse" key={x.from}>
        <span>{when(x.from,step)}–{when(x.until,step)} {clock}</span>
        <div>{x.levels.map((level,j)=><span key={j}>{r.channels[j].replace(/^\//,"")} <b>{level>0?"+1":level}</b></span>)}</div>
      </div>)}
      {input.schedule.length>8&&<div className="ct-line">
        <Action disabled={!page} onClick={()=>turn(v=>v-1)}>Previous</Action>
        <Action disabled={8*page+8>=input.schedule.length} onClick={()=>turn(v=>v+1)}>Next</Action>
      </div>}
    </div>}
  </div>;
}
