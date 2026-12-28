"use client";

import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { calendar,history,lengths } from "@/domain/studio/arrival/clock";
import { type Game } from "@/domain/studio/arrival/game";
import { type Report } from "@/domain/studio/arrival/simulation";
import { type Packet } from "@/domain/studio/transitions/run";
import type { Entry } from "@/domain/studio/transitions/ledger";
import { advise, type History } from "@/domain/studio/arrival/advice";
import { Menu, saveFile } from "../controls";
import { number } from "../context";
import { explain,states,titles } from "./config";
import type { Context } from "./table";

function Drill({s,parent,file}:{s:Context["s"];parent:Packet;file:Report}){
  const [h,change]=useState<History>({digest:file.digest,now:0,policy:"responsive",completed:[]});
  const [answers,set]=useState<Record<number,number>>({});
  const state=advise(parent,s,file,h);
  const pick=state.tick;
  const current=state.reviewed;
  const step=s.steps[current];
  const delay=(job:number)=>answers[job]??s.spans[job][0];
  const reset=()=>{set({});change({...h,now:0,completed:[]});};
  const advance=()=>{
    if(pick===undefined)return;
    const arrived:Record<string,number>={};
    const round=current+1;
    const receipts:Entry[]=[];
    let next=1;
    for(const job of step.jobs){
      const t=s.changes[job];
      const crew=Array.from({length:s.rule.workers[t.path]??1},()=>"agent-"+next++);
      arrived[t.path]=pick+delay(job);
      receipts.push({kind:"setting",job,crew,value:t.to,round,outcome:"confirmed",receipt:"sample-"+round+"-"+job});
    }
    const checked=Math.max(...Object.values(arrived))+(round<s.steps.length?s.clock.review:0);
    receipts.push({kind:"review",accepted:true,reviewer:"reviewer",reading:s.rule.bound,round,receipt:"sample-review-"+round});
    change({...h,now:checked,completed:h.completed.concat({issued:pick,checked,arrived,receipts})});
  };
  return <div className="cc-notes arrival-drill">
    <h3>Rehearse the next decision</h3>
    <p>Simulate completed jobs and a reviewer reporting the required limit. The rule sees the reported times for earlier rounds. All names and receipts are examples. This rehearsal covers timing only. Use Project for a measured handoff.</p>
    <dl>
      <dt>Current tick</dt><dd>{h.now}</dd>
      <dt>Reviewed rounds</dt><dd>{state.reviewed} of {s.steps.length}</dd>
      <dt>Possible durations</dt><dd>{state.remaining}</dd>
    </dl>
    {pick!==undefined&&step?<div className="cc-caption">
      <strong role="status">Start round {current+1} at tick {pick}</strong>
      {step.jobs.map(job=>{
        const name=s.changes[job].path,[a,b]=s.spans[job];
        return a===b?<span key={job}>{name} · {a} {a===1?"tick":"ticks"}</span>:
          <Menu key={job} label={"Observed duration for "+name} value={String(delay(job))}
            choose={v=>set({...answers,[job]:Number(v)})}
            options={Array.from({length:b-a+1},(_,i)=>({value:String(i+a),label:(i+a)+(i+a===1?" tick":" ticks")}))}/>;
      })}
    </div>:<strong role="status" className={state.reason?"cc-warning":""}>{state.reason??"Every round reviewed"}</strong>}
    <div className="cc-flex">
      {pick!==undefined&&<><Action primary onClick={advance}>Report round</Action>
        <Action onClick={()=>change({...h,now:pick+1})}>Miss dispatch</Action></>}
      <Action disabled={!h.now&&!h.completed.length} onClick={reset}>Restart</Action>
    </div>
    {!!h.completed.length&&<Action onClick={()=>saveFile("timed-rehearsal.json",JSON.stringify(h,null,2))}>Save simulated history</Action>}
  </div>;
}

export function Choices({s,table,parent,file,select}:Context&{parent:Packet;file:Report}){
  const [game,pick]=useState<Game>("responsive");
  const [offset,move]=useState(0);
  const g=table.games[game],works=g.state==="pass";
  const values=(works?g.plans:g.counter)!;
  const explainChoice=works?game==="hindsight"?"The calendar can use future information. Do not dispatch from these rows.":
    game==="fixed"?"All the duration sets use the same calendar.":
    "Each row is a possible history. Calendars can diverge only after the team sees a different result.":
    g.state==="open"?"Each row shows where an alternative failed or lacked evidence. Resolve the open cases before dispatch.":
    "Each row shows an answering delay that defeats the calendar. Select a row to see where it fails.";
  const length=Math.min(12,values.length-offset);
  const [examine,set]=useState<number>();
  const active=examine===undefined?undefined:history(s,works?values[examine]:examine,works?examine:values[examine]);
  return <div className="cc-layout">
    <div>
      <div className="cc-notes">
        <Menu label="Timing rule" value={game} options={Object.entries(titles).map(([value,label])=>({value,label}))}
          choose={v=>{pick(v as Game);move(0);set(undefined);}}/>
        <p><strong>{states[g.state]} · </strong>{explainChoice}</p>
      </div>
      <div className="arrival-branch arrival-label">
        <span>Durations</span><span>Launches</span><span>Finish</span><span>Result</span>
      </div>
      {Array.from({length},(_,i)=>{
        const k=offset+i,plan=works?values[k]:k,world=works?k:values[k];
        const cell=table.rows[plan*s.budget.worlds+world];
        return <SurfaceButton className="arrival-branch" key={k} aria-label={"Inspect decision "+(k+1)}
          aria-pressed={k===examine} onClick={()=>set(k)}>
          <span>{lengths(s,world).join(", ")}</span>
          <strong>{calendar(s,plan).join(", ")}</strong>
          <span>{cell.finish}</span><span className={cell.state==="pass"?"":"cc-warning"}>{states[cell.state]}</span>
        </SurfaceButton>;
      })}
      {values.length>12&&<div className="cc-folder">
        <Action disabled={!offset} onClick={()=>{move(offset-12);set(undefined);}}>Back</Action>
        <span>{offset+1}–{offset+length} of {values.length}</span>
        <Action disabled={offset+length>=values.length} onClick={()=>{move(offset+12);set(undefined);}}>Next</Action>
      </div>}
      {active&&<div className="cc-notes">
        <h3>{explain(table.rows[active.plan*s.budget.worlds+active.world])}</h3>
        <dl>{s.changes.map((t,j)=><div className="handoff-member" key={j}>
          <dt>{t.path}</dt><dd>{active.arrive[j]-active.delay[j]} → {active.arrive[j]}</dd>
        </div>)}</dl>
        <Action onClick={()=>select({plan:active.plan,world:active.world})}>Open this timeline</Action>
      </div>}
      <div className="cc-notes">
        <p>Durations follow the setting order. Launches follow the round order. Both use whole clock ticks.</p>
        <dl>{s.changes.map((v,j)=><div key={j} className="handoff-member"><dt>{j+1} · {v.path}</dt>
          <dd>{number(s.spans[j][0])}–{number(s.spans[j][1])}</dd></div>)}</dl>
      </div>
    </div>
    <aside className="handoff-panel">
      {game==="responsive"&&works?<Drill file={file} s={s} parent={parent}/>:<div className="cc-notes">
        <h3>Using the result</h3>
        <p>{game==="hindsight"?"A hindsight result is a diagnostic. It cannot be used to release a job.":
          works?"The same calendar works without knowing earlier durations in advance. Verify actual completion and review before each handoff.":
          "Change the windows or the underlying rounds to find a policy that passes."}</p>
        {table.games.responsive.state==="pass"&&<Action onClick={()=>{pick("responsive");move(0);set(undefined);}}>Rehearse decision</Action>}
      </div>}
    </aside>
  </div>;
}
