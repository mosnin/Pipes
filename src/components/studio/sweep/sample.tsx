"use client";

import {useEffect,useState,useSyncExternalStore} from "react";
import {Action} from "@/components/cloud/ui";
import {Saved} from "@/components/ui/icon";
import {chime} from "@/lib/sounds";
import {useStudio} from "../context";
import {Board} from "./board";
import type {LocalSearch} from "./local";
import type {Evidence} from "@/domain/studio/sweep/types";

export function Verdict({final,open}:{final:Evidence;open:()=>void}){
  return <div className="st-block st-list">
    <div className="st-strip"><h3>{final.confirmed?"Confirmed in simulation":"Review required"}</h3></div>
    <p>{!final.reserved?"No reserved conditions were used.":final.confirmed?
      "The selected design passed screening and the reserved checks. Inspect its response before adoption.":
      "Review the paired measurements, limits and improvement before using this design."}</p>
    <Action primary onClick={open}>Open experiment</Action>
  </div>;
}
export function Sample({job,back,parallel}:{job:LocalSearch;back:()=>void;parallel:number}){
  const {session,remember,change}=useStudio();
  const state=useSyncExternalStore(job.subscribe,job.read,job.read);
  const [started]=useState(()=>job.read().record);
  const {record,result,running,checking}=state;
  const ready=job.ready();
  const complete=!ready.length&&!state.active.length;
  useEffect(()=>()=>{if(job.read().running||job.read().checking)job.halt();},[job]);
  useEffect(()=>{if(record&&!started)chime(Saved);},[record,started]);
  const stop=()=>job.halt();
  const title=record?"Experiment recorded":checking?"Verifying results":result?"Shortlist frozen":
    complete?"Screening complete":running?"Screening designs":"Search paused";
  const description=record?"Saved in this sample workspace for this tab.":checking?"Rechecking both clocks.":
    result?result.best.passed?"The shortlist is fixed. Replay it before checking any reserved loads.":"No design passed. Record the failed comparison without opening reserved cases.":
    complete?"Compare all receipts and choose a fixed shortlist.":running?"Screening in this tab. Leaving this view pauses unfinished groups.":
    "Resume unfinished groups or run one group at a time.";
  const controls=checking||running?<Action onClick={stop}>{running?"Pause":"Cancel verification"}</Action>:<>
    <Action onClick={back}>Search setup</Action>
    {!result?complete?<Action primary onClick={()=>void job.freeze()}>Freeze shortlist</Action>:
      <Action primary onClick={()=>job.run(parallel)}>Resume search</Action>:
      !record&&<Action primary onClick={()=>void job.confirm(session!)}>{result.best.passed&&job.plan.quote.reserved?"Verify shortlist":"Record comparison"}</Action>}
  </>;
  return <Board plan={job.plan} title={title} description={description} issue={state.issue}
    toolbar={controls} result={result} done={state.done.map(r=>r.part)} active={state.active} rows={state.done.flatMap(r=>r.rows)}
    attempts={state.attempts} run={running||checking||result?undefined:i=>job.run(1,i)} ready={ready}
    settings={record?<Verdict final={{...record,study:record.id,reserved:record.study.spec.validation.length}} open={()=>{
      remember(record.study,record);change("Architecture");
    }}/>:result?<div className="st-block st-list">
      <h3>Selected rank {result.best.rank}</h3>
      <p>{result.frontier.length} trade-offs · {result.shortlist.length} shortlisted</p>
      <small>Decision</small><code>{result.id}</code>
    </div>:<div className="st-block st-list">
      <h3>Browser workers</h3>
      <div className="st-result"><small>Active</small><span>{state.active.length} of {parallel}</span></div>
      <div className="st-result"><small>Groups remaining</small><span>{ready.length+state.active.length}</span></div>
      <small>Completed groups are kept in this tab. No data is sent to an external service.</small>
    </div>}/>;
}
