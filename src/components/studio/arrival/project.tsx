"use client";

import { useEffect,useMemo,useRef,useState } from "react";
import { useCloud,useAction } from "@/components/cloud/data";
import { Action,canEdit,CloudLink } from "@/components/cloud/ui";
import { useShell } from "@/components/shell/preferences";
import { calendar,type Study } from "@/domain/studio/arrival/clock";
import type { Report } from "@/domain/studio/arrival/simulation";
import { releaseId } from "@/domain/studio/release";
import { prettyUnit } from "@/domain/studio/evaluate";
import { number,message,useStudio } from "../context";
import { Menu } from "../controls";
import type { Packet } from "@/domain/studio/transitions/run";
import type { Point } from "./worker";
import { HistoryCheck } from "./history";

export function ProjectDraft({s,file,parent,inspect,campus}:{s:Study;file:Report;campus:boolean;parent:Packet;inspect:(p:Point)=>void}){
  const {dirty,saved,save,a}=useStudio();
  const {go,guest}=useCloud();
  const {role}=useShell();
  const {submit,busy,error}=useAction();
  const [issue,warn]=useState(""),[waiting,wait]=useState(false);
  const [strategy,pick]=useState<"responsive"|"fixed">("responsive");
  const live=useRef(false);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const choice=file.report.games[strategy];
  const editable=guest||canEdit(role);
  const ready=!!saved&&!dirty;
  const locked=waiting||!!busy;
  const stages=useMemo(()=>{
    const choices=s.steps.map(()=>new Set<number>());
    for(const id of new Set(choice.state==="pass"?choice.plans:[]))
      calendar(s,id).forEach((tick,i)=>choices[i].add(tick));
    return s.steps.map((group,i)=>{
      const paths=group.jobs.map(j=>s.changes[j].path);
      return {launches:[...choices[i]].sort((a,b)=>a-b),paths,
        observers:paths.reduce((n,path)=>n+(s.rule.workers[path]??1),0)};
    });
  },[choice,s]);
  const count=stages.reduce((n,r)=>n+r.observers+1,0);
  const wide=stages.some(row=>row.observers>32)||count>128;
  async function create(){
    if(!saved||!ready||locked||wide||choice.state!=="pass")return;
    try{
      wait(true);warn("");
      if(await releaseId(a.book)!==saved)throw Error("Save this source and review its timing before drafting.");
      if(!live.current)return;
      const v=await submit("timed",{request:{source:saved,expected:file.digest,spec:s.spec,
        rule:s.rule,clock:s.clock,strategy}});
      if(v&&live.current)go("/systems?version="+v.id);
    }catch(e){if(live.current)warn(message(e));}finally{if(live.current)wait(false);}
  }
  return <div className="cc-layout" role="region" aria-label="Handoff project">
    <div>
      <div className="cc-notes">
        <div className="cc-flex"><h3>Observe a handoff</h3><small>{count} tasks · {s.steps.length} reviews</small></div>
        <p>Give each observer a setting to check against the original job record. A person reviews the evidence before the next group can start.</p>
        <Menu label="Dispatch rule" value={strategy} choose={v=>pick(v as typeof strategy)}
          options={[{value:"responsive",label:"After observation"},{value:"fixed",label:"Fixed times"}]}/>
      </div>
      <div className="arrival-branch arrival-label">
        <span>Setting</span><span>Observers</span><span>Launch</span><span>Duration</span>
      </div>
      {stages.map((row,i)=><div key={i}>
        <div className="cc-folder"><strong>Round {i+1}</strong>
          <small>{row.observers} {row.observers===1?"observer":"observers"} · Independent review</small></div>
        {s.steps[i].jobs.map(j=>{
          const {path}=s.changes[j],[lo,hi]=s.spans[j];
          return <div className="arrival-branch" key={path}>
            <strong>{path}</strong><span>{s.rule.workers[path]??1}</span>
            <span>{!row.launches.length?"–":row.launches.length>5?row.launches.length+" choices":row.launches.join(", ")}</span>
            <span>{lo===hi?lo:lo+"–"+hi}</span>
          </div>;
        })}
      </div>)}
      <p className="cc-bordered">Launch and duration use model ticks. Review the recorded clock separately from the time a worker holds a task.</p>
      <HistoryCheck key={file.digest} {...{s,file,parent,inspect}}/>
    </div>
    <aside className="cc-notes handoff-panel">
      <h3>Reusable system</h3>
      {choice.state!=="pass"?<p className="cc-warning">This rule has no verified timetable. Resolve the timing cases or choose a rule that passes. Hindsight cannot be used for a project.</p>:
        wide?<p className="cc-warning">Use at most 32 observers per round and 128 tasks including reviews. Recheck smaller groups in Rounds.</p>:
        <>
          <dl>
            <dt>Worst finish</dt><dd>Tick {choice.finish}</dd>
            <dt>Weakest reading</dt><dd>{number(choice.score)} {prettyUnit(file.report.unit)}</dd>
            <dt>Duration sets</dt><dd>{s.budget.worlds}</dd>
            <dt>Review delay</dt><dd>{s.clock.review} {s.clock.review===1?"tick":"ticks"}</dd>
          </dl>
          <p>The draft rechecks the saved model and timing evidence. Evaluate the project and ask a person to publish the version before launch.</p>
          <div className="cc-flex">
            {!editable?<span>Ask a workspace editor to draft this handoff.</span>:
              !ready?<Action primary disabled={locked} onClick={()=>save("")}>Save source</Action>:
              <Action primary disabled={locked} onClick={create}>{locked?"Checking…":"Draft handoff system"}</Action>}
          </div>
          {(error||issue)&&<p role="alert" className="cc-warning">{error||issue}</p>}
        </>}
      <p>{guest?"Sample workspace · Data stays in this tab. ":""}The project collects findings. It cannot schedule a machine, modify the source or authorize an external action.</p>
      {guest&&!dirty&&<div className="cc-bordered">
        <p>{campus?"Try a shift with a fixed final energy target.":"Compare three sites with three pairs of jobs and 64 possible duration sets."}</p>
        <CloudLink href={"/studio?example="+(campus?"transfer":"changeover")+"&view=transition&panel=handoff"}>
          {campus?"Shift transfer":"Campus handoff"}</CloudLink>
      </div>}
    </aside>
  </div>;
}
