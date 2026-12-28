"use client";

import {useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {checkedJson} from "@/domain/cloud/rule";
import {advise,handoffs,type Recommendation} from "@/domain/studio/arrival/advice";
import type {Study} from "@/domain/studio/arrival/clock";
import type {Report} from "@/domain/studio/arrival/simulation";
import type {Packet} from "@/domain/studio/transitions/run";
import {prettyUnit} from "@/domain/studio/evaluate";
import {message} from "../context";
import type {Point} from "./worker";

type Replay={s:Study;file:Report;parent:Packet;inspect:(p:Point)=>void};

export function HistoryCheck({s,file,parent,inspect}:Replay){
  const page=useRef<HTMLInputElement>(null);
  const current=useRef(0);
  const [issue,warn]=useState("");
  const [state,show]=useState<Recommendation>();
  const [reading,read]=useState(false);
  async function compare(input:File){
    const seq=++current.current;
    show(undefined);warn("");read(true);
    try{
      if(input.size>512*1024)throw Error("Choose a reviewed history under 512 KiB.");
      const text=await input.text();
      if(seq!==current.current)return;
      const h=handoffs.safeParse(checkedJson(text,true));
      if(!h.success||!h.data.format)throw Error("Choose a reviewed project history. A simulated schedule has no verified handoff reading.");
      const result=advise(parent,s,file,h.data);
      if(result.status==="held")throw Error(result.reason||"Review the recorded times.");
      show(result);
    }catch(e){if(seq===current.current)warn(message(e).slice(0,260));}
    finally{if(seq===current.current)read(false);}
  }
  const point=state?.match,final=point?.handoff;
  const value=(n:number)=>String(n)+(final&&prettyUnit(final.unit)?" "+prettyUnit(final.unit):"");
  return <div role="region" aria-label="History check" className="cc-notes">
    <h3>Check a reviewed history</h3>
    <p>Replay an exported project file here. This checks times and readings against this study. Verify the original evidence separately.</p>
    <div className="cc-flex">
      <input ref={page} aria-label="Reviewed history file" type="file" accept=".json,application/json" hidden
        onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void compare(f);}}/>
      <Action disabled={reading} onClick={()=>page.current?.click()}>{reading?"Checking…":"Replay history"}</Action>
      {point&&<Action onClick={()=>inspect({plan:point.plan,world:point.world})}>View matching timeline</Action>}
    </div>
    {issue&&<div role="alert" className="cc-warning">{issue}</div>}
    {state&&<div className="cc-caption" role="status">
      <strong>{point?"All reviewed rounds match the study":"Next launch at tick "+state.tick}</strong>
      <span>{state.reviewed} of {s.steps.length} reviewed · {state.remaining} possible duration {state.remaining===1?"set":"sets"}</span>
      {point?<span>Calendar {point.plan+1} · Durations {point.world+1}</span>:<span>{state.paths.join(", ")}</span>}
      {final&&<span>Reported {value(final.observed)} · Modeled {value(final.modeled)}</span>}
    </div>}
  </div>;
}
