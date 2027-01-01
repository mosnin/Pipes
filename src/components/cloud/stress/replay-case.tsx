"use client";

import {useMemo,useState} from "react";
import {instanceOf} from "@/domain/cloud/hierarchy";
import type {Version} from "@/domain/cloud/records";
import type {Scenario} from "@/domain/cloud/evaluation";
import type {Cell,Workload} from "@/domain/cloud/stress/trials";
import {explain,type Explanation} from "@/domain/cloud/stress/timeline";
import {Action,CloudLink,Jump,Modes,Notice,cost,duration,percent} from "../ui";

const seconds=(ms:number)=>Number((ms/1000).toFixed(3))+" s";
const cap=(s:string)=>s[0].toUpperCase()+s.slice(1);
type Profile=Scenario["profile"];
type Props={source:Version;study:Workload;path:number;first:Cell};

export function ReplayCase({source,study,path,first}:Props){
  const options=study.paths[path-1].cells.filter(c=>c.incident);
  const [profile,set]=useState(first.profile);
  const [open,expand]=useState(false);
  const replay=useMemo(()=>{
    if(!open)return;
    try{return {data:explain(source,study,path,profile)};}
    catch{return {error:"The case did not match this scheduler. Reopen the original study."};}
  },[open,source,study,path,profile]);
  return <details className="mix-case" onToggle={ev=>expand(ev.currentTarget.open)}>
    <summary>Inspect a proposed failure · Path {path} · {cap(profile)}</summary>
    {replay?.error&&<Notice>{replay.error}</Notice>}
    {replay?.data&&<div className="mix-body">
      {options.length>1&&<Modes<Profile> label="Failure condition" choices={options.map(c=>[c.profile,cap(c.profile)])} value={profile} onSelect={set}/>}
      <Timeline key={profile} source={source} replay={replay.data}/>
    </div>}
  </details>;
}

const state={stopped:"In flight",deadline:"Deadline",failed:"Failed",retry:"Retry",vote:"Vote",done:"Done",budget:"Over budget"};
const measure={durationMs:"duration",costMicros:"cost",failureRate:"failure probability"};

function Timeline({source,replay}:{source:Version;replay:Explanation}){
  const {plan,hierarchy}=source;
  const {walk,field,current,successes,probes}=replay;
  const {rows,result}=walk;
  const [offset,page]=useState(0);
  const end=result.elapsedMs||1;
  const position=(ms:number)=>(ms*100/end)+"%";
  const href=(id:string)=>"/systems?version="+source.id+"&task="+encodeURIComponent(id);
  const names=new Map(plan.tasks.map(t=>[t.id,t.title]));
  const location=(id:string)=>[...instanceOf(hierarchy,id)?.names??[],names.get(id)].join(" / ");
  const unit=field==="durationMs"?duration:field==="costMicros"?cost:percent;
  const first=successes[0];
  const due=rows.find(r=>r.state==="deadline");
  const limit=20;
  const one=rows.length===1;
  return <>
    <div className="mix-decision">
      <div><strong>{cap(result.reason)}{result.task?" · "+location(result.task):""}</strong>
        <small>Seed {result.seed} · {seconds(result.elapsedMs)} · {cost(result.costMicros)} · The current schedule {current.reason==="passed"?"passed":"also failed"}.</small>
        {due&&<small>Scheduled finish {seconds(due.scheduled)} · {seconds(due.scheduled-due.end)} past the deadline.</small>}</div>
      {result.task&&<Jump href={href(result.task)}>Locate task</Jump>}
    </div>
    <div>
      <div className="mix-track-row mix-track-head">
        <span>{rows.length} {one?"event":"events"}</span><span>Wait</span>
        <span className="mix-axis"><span>0 s</span><span>{seconds(result.elapsedMs)}</span></span>
        <span>Active</span><span>Result</span>
      </div>
      <ol aria-label="Proposed case timeline" className="mix-track-list" start={offset+1}>
        {rows.slice(offset,offset+limit).map((row,i)=>{
          const waiting=row.start-row.ready;
          const label=location(row.task);
          return <li key={offset+i}>
            <CloudLink href={href(row.task)} className="mix-track-row" data-status={row.state} title={label}>
              <span className="mix-track-name">{names.get(row.task)}{row.attempt>1&&" · "+row.attempt}</span>
              <span>{waiting?duration(waiting):"–"}</span>
              <span className="mix-axis" aria-label={"From "+row.start+" to "+row.end+" milliseconds"}>
                {waiting>0&&<i style={{left:position(row.ready),width:position(waiting)}}/>}
                <b style={{left:position(row.start),width:position(row.end-row.start)}}/>
              </span>
              <span>{duration(row.end-row.start)}</span><span>{state[row.state]}</span>
            </CloudLink>
          </li>;
        })}
      </ol>
      {rows.length>limit&&<div className="mix-actions">
        <Action disabled={offset===0} onClick={()=>page(offset-limit)}>Previous</Action>
        <small>{offset+1}–{Math.min(offset+limit,rows.length)} / {rows.length}</small>
        <Action disabled={offset+limit>=rows.length} onClick={()=>page(offset+limit)}>Next</Action>
      </div>}
    </div>
    <div className="mix-probe">
      <strong>{probes.length?successes.length+" of "+probes.length+" single-task changes recovered this case":"No eligible single-task changes"}</strong>
      <p>Each replay reduces one task’s {measure[field]} by 20%{field==="failureRate"?"":", rounded to the nearest unit"}. The random draws and queue weights stay fixed. Timings stop when the simulation ends.</p>
      {first&&<p>Fastest recovery · <CloudLink href={href(first.task)}>{location(first.task)}</CloudLink> · {unit(first.before)} → {unit(first.after)} · finished in {seconds(first.elapsedMs)}, with {seconds(plan.policy.deadlineMs-first.elapsedMs)} left.</p>}
      <p>Use this case to plan a new test. A change needs fresh evidence across all paths.</p>
    </div>
  </>;
}
