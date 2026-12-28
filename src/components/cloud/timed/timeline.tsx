"use client";

import { useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { instanceOf,type Hierarchy } from "@/domain/cloud/hierarchy";
import type { Plan,Task } from "@/domain/cloud/plan";
import type { Project } from "@/domain/cloud/runtime";
import { groups,type Group,type Program } from "@/domain/cloud/timed/protocol";
import { timedRequest,reviewRequest,type Observation } from "@/domain/cloud/timed/events";
import { historyFor } from "@/domain/cloud/timed/ledger";
import { prettyUnit } from "@/domain/studio/evaluate";
import { Action,State } from "../ui";
import "./timed.css";

type Props={plan:Plan;selected?:string;pick:(id:string)=>void;project?:Project;hierarchy?:Hierarchy;states?:Record<string,string>};
const position=(n:number,last:number)=>100*n/last+"%";
const range=(a:number,b:number)=>a===b?String(a):a+"–"+b;
const suffix=(unit:string)=>{
  const label=unit==="hour"?"h":prettyUnit(unit);
  return label?" "+label:"";
};
export const reading=(value:number,unit:string)=>String(value)+suffix(unit);
export function limits(v:Program["bound"]){
  return (v.max===undefined?"≥ "+v.min:v.min===undefined?"≤ "+v.max:range(v.min,v.max))+suffix(v.unit);
}
function written(p:Project|undefined,t:Task){
  const item=p?.work[t.id];
  return item?.evidence&&item.result?JSON.parse(item.result) as Observation:undefined;
}
function next(g:Group,p?:Project){
  return g.stages.flatMap(s=>[...s.members,s.review]).find(t=>p?.work[t.id].phase!=="done")??g.review;
}

function Archive({project,plan,g}:{project:Project;plan:Plan;g:Group}){
  const [note,tell]=useState("");
  function save(){
    try{
      const history=historyFor(plan,project,g.review.id);
      const href=URL.createObjectURL(new Blob([JSON.stringify(history,null,2)],{type:"application/json"}));
      const a=document.createElement("a");
      a.href=href;a.download="handoff-history.json";a.click();
      setTimeout(()=>URL.revokeObjectURL(href),1200);
      tell("Exported the reviewed rounds without identities or evidence references.");
    }catch(e){tell(e instanceof Error?e.message:"Unable to export this history.");}
  }
  return <div className="th-export">
    <Action onClick={save}>Export reviewed history</Action>
    <span>{note||"For replay against the timing study. Includes setting paths, values and ticks."}</span>
  </div>;
}

function Track({g,plan,project,selected,pick,states}:Props&{g:Group}){
  const p=g.program;
  const progress=g.stages.filter(s=>project?.work[s.review.id].phase==="done").length;
  const last=p.stop;
  const frame=(left:number,right:number)=>({left:position(left,last),width:position(right-left,last)});
  const state=(t:Task)=>states?.[t.id]??project?.work[t.id].phase;
  return <>
    <div className="th-stats">
      <div><small>{project?"Reviews complete":"Reviews"}</small><strong>{project?progress+" / ":""}{g.stages.length}</strong></div>
      <div><small>Duration sets</small><strong>{p.worlds}</strong></div>
      <div><small>Worst finish</small><strong>Tick {p.finish}</strong></div>
      <div><small>Limit · {p.bound.path}</small><strong>{limits(p.bound)}</strong></div>
    </div>
    <div className="th-block">
      <div className="th-row th-label">
        <small>Assignment</small>
        <div className="th-axis">{Array.from({length:Math.min(4,last)+1},(_,i)=>{
          const value=Math.round(i*last/Math.min(4,last));
          return <small key={value} style={{left:position(value,last)}}>{value}</small>;
        })}</div>
        <small>Model ticks</small>
      </div>
      {g.stages.map(({review,members},k)=>{
        const stage=p.stages[k],done=project?.work[review.id].timedReview;
        const ready=!!project&&members.every(m=>project.work[m.id].phase==="done");
        const detail=project&&ready?reviewRequest(plan,project,review):undefined;
        const choices=[...new Set(stage.starts)].sort((a,b)=>a-b);
        const resolved=project&&k<=progress&&choices.length>1?timedRequest(plan,project,members[0])?.issued:undefined;
        return <section key={review.id} aria-label={"Round "+(k+1)}>
          <div className="th-sub"><strong>Round {k+1}</strong>
            <span>{resolved!==undefined?"Tick "+resolved+" · from earlier reports":choices.length===1?"Scheduled at "+choices[0]:choices.length+" launch times · earlier reports decide"}</span></div>
          {members.map(t=>{
            const mark=t.timed;
            if(mark.kind!=="observe")return null;
            const job=stage.jobs.find(j=>j.index===mark.job)!;
            const obs=written(project,t);
            const req=project&&k<=progress?timedRequest(plan,project,t):undefined;
            const starts=req?[req.issued]:choices;
            const chosen=selected===t.id;
            return <SurfaceButton key={t.id} className="th-row" aria-pressed={chosen}
              aria-label={"Observe "+job.path+", seat "+(mark.seat+1)} onClick={()=>pick(t.id)}>
              <div><strong>{job.path}</strong>
                <small>{job.seats>1?"Observer "+(mark.seat+1)+" · ":""}{state(t)??("Target "+reading(job.to,job.unit))}</small></div>
              <div className="th-track" aria-hidden>
                {starts.map(x=><i key={x} style={frame(x,x+job.max)}/>)}
                {obs&&obs.issued<=last&&obs.arrived>=obs.issued&&<i className="th-record"
                  style={frame(obs.issued,Math.min(obs.arrived,last))}/>}
              </div>
              <div>
                <strong>{obs?obs.issued+" → "+obs.arrived:starts.length===1?
                  starts[0]+" → "+range(starts[0]+job.min,starts[0]+job.max):starts.length<=5?starts.join(", "):starts.length+" options"}</strong>
                <small>{obs?"Observed":starts.length===1?"Expected":"Starts"}</small>
              </div>
            </SurfaceButton>;
          })}
          <SurfaceButton className="th-row th-review" aria-pressed={selected===review.id}
            aria-label={"Inspect review "+(k+1)} onClick={()=>pick(review.id)}>
            <div><strong>{review===g.review?"Final review":"Review"}</strong>
              <small>{state(review)??"Independent"}</small></div>
            <div className="th-track" aria-hidden>
              {detail&&<i className="th-window" style={frame(detail.earliest,detail.latest)}/>}
              {done&&<i className="th-mark" style={{left:position(Math.min(done.checked,last),last)}}/>}
            </div>
            <div><strong>{done?done.checked:detail?range(detail.earliest,detail.latest):review===g.review?last:"+"+p.review}</strong>
              <small>{done?(state(review)==="rejected"?"Outside limits":"Reported"):detail?"Review window":review===g.review?"Handoff":"Min. delay"}</small></div>
          </SurfaceButton>
        </section>;
      })}
    </div>
    <div className="th-key"><span>Permitted</span><span>Observed</span><span>Review window</span></div>
    <div className="th-copy">
      <span>Origin {reading(p.origin,p.unit)} · {reading(p.dt,p.unit)} per tick · Complete by tick {p.deadline}.</span>
      {p.handoff&&<strong>Final {p.handoff.path} at tick {last} · {limits(p.handoff)}</strong>}
      <span>Times refer to the model. The project checks records and cannot issue commands.</span>
    </div>
    {project&&progress>0&&project.state!=="failed"&&project.state!=="canceled"&&
      <Archive key={g.review.id+"."+progress} {...{project,plan,g}}/>}
  </>;
}

export function TimedLedger(props:Props){
  const {plan,project,selected,hierarchy,pick}=props;
  const all=groups(plan);
  const g=all.find(g=>g.stages.some(s=>[s.review,...s.members].some(t=>t.id===selected)))??all[0];
  if(!g)return null;
  return <section className="th-ledger" aria-label="Handoff timeline">
    <div className="th-line">
      <div><strong>{g.program.request.strategy==="fixed"?"Fixed times":"After observation"}</strong>
        <small>{instanceOf(hierarchy,g.review.id)?.names.join(" / ")||"One policy for all duration sets"}</small></div>
      {project&&<State value={project.state}/>}
      {all.length>1&&<Select aria-label="Installed handoff" size="sm" value={g.review.id}
        options={all.map((v,i)=>({value:v.review.id,label:(i+1)+" · "+(instanceOf(hierarchy,v.review.id)?.names.join(" / ")||v.review.id)}))}
        onValueChange={id=>pick(next(all.find(x=>x.review.id===id)!,project).id)}/>}
    </div>
    <Track {...props} g={g}/>
    <details className="th-details"><summary>Evidence references</summary>
      <small>Source</small><code>{g.program.request.source}</code>
      <small>Round plan</small><code>{g.program.plan}</code>
      <small>Timing study</small><code>{g.program.request.expected}</code>
    </details>
  </section>;
}
