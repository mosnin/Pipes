"use client";

import { useMemo, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Add, ArrowLeft, ArrowRight, Checkmark } from "@/components/ui/icon";
import type { Assembly } from "@/domain/studio/assemble";
import type { Scenario } from "@/domain/studio/format";
import { compareRequirements, progressBounds, type RequirementRecord, type SolvedProgress } from "@/domain/studio/progress-review";
import type { Requests, RequestChoice } from "@/domain/studio/requirements";
import type { Exploration } from "@/domain/studio/states";
import { message, useSize } from "./context";
import "./required-scenarios.css";

export function ChooseScenarios({options,required,set}:{
  options:Scenario[]; required:string[]; set:(ids:string[])=>void;
}) {
  return <section className="st-block st-list pr-choose" aria-label="Required scenarios">
    <div className="st-strip">
      <h3>Required scenarios · {required.length} / 8</h3>
      <Action onClick={()=>set([])}>Clear requirements</Action>
    </div>
    <div className="pr-choices">
      {options.map(s=>{
        const chosen=required.includes(s.id);
        return <SurfaceButton surface="studioRequirement" key={s.id}
          title={s.note || s.name} aria-pressed={chosen} disabled={!chosen && required.length>=8}
          onClick={()=>set(chosen ? required.filter(id=>id!==s.id) : [...required,s.id])}>
          {chosen ? <Checkmark/> : <Add/>}<span>{s.name}</span>
        </SurfaceButton>;
      })}
    </div>
    <p>Identical states require identical decisions. Test another shift with Scenario check.</p>
  </section>;
}

type Row=ReturnType<typeof progressBounds>;
function gap(n?:number) { return n===undefined ? "—" : n+" events"; }
function Round({name,bounds,missed}:{name:string;bounds:Row;missed?:number}) {
  return <tr>
    <th scope="row">{name}</th>
    <td data-misses={missed===undefined ? undefined : !!missed}>{missed ?? "—"}</td>
    <td>{gap(bounds?.first)}</td><td>{gap(bounds?.returnWithin)}</td><td>{bounds?.guards ?? "—"}</td>
  </tr>;
}

export type ReviewRequests={a:Assembly;source?:Assembly;requests:Requests;contract:RequirementRecord};
export function RequirementComparison({a,source,requests,contract,p,g,visit}:ReviewRequests & {
  p:SolvedProgress;g:Exploration;visit:(state:number)=>void;
}) {
  const {ids,rows}=requests;
  const {reference,error}=useMemo(()=>{
    try { return {reference:compareRequirements(a,g,p,ids,source)}; }
    catch(e){return {error:message(e)};}
  },[a,g,p,ids,source]);
  const [active,select]=useState(ids[0]);
  const name=(id:string)=>a.book.scenarios?.find(s=>s.id===id)?.name ?? id;
  const before=reference?.runs?.find(run=>run.summary.id===active);
  const chosen=contract.checks?.find(c=>c.id===active);
  const total=contract.checks?.reduce((sum,row)=>sum+row.missed,0);
  const old=reference?.runs?.reduce((sum,row)=>sum+row.summary.missed,0);
  const events=useMemo(()=>rows.filter(r=>r.scenario===active),[rows,active]);
  return <section className="st-block st-list pr-compare" aria-label="Command comparison">
    <div className="st-strip">
      <h3>Command comparison</h3>
      <span>{contract.keep} required choices · {contract.cut} required blocks · {contract.attempts} attempts</span>
    </div>
    <div className="pr-compare-body">
      <div>
        <table aria-label="Control policies">
          <thead><tr><th>Policy</th><th>Missed</th><th>First</th><th>Return</th><th>Guards</th></tr></thead>
          <tbody><Round name="Replay only" bounds={reference?.bounds} missed={old}/>
            <Round name="Required" bounds={progressBounds(p)} missed={total}/></tbody>
        </table>
        <p>{error || reference?.reason || "Each missed command counts once. Both policies use the same checkpoint and control preference."}</p>
      </div>
      <div>
        <div className="pr-test-picks">
          {ids.map(id=>{
            const actual=contract.checks?.find(c=>c.id===id);
            return <SurfaceButton key={id} aria-pressed={id===active} onClick={()=>select(id)}
              surface="studioRequirement" data-ok={actual?.ok}>
              <span>{name(id)}</span><small>{actual ? actual.ok ? "Pass" : "Hold" : "No replay"}</small>
            </SurfaceButton>;
          })}
        </div>
        <Walk key={active} events={events} misses={before?.missed} unit={a.book.time.unit} visit={visit}/>
        {chosen?.pool && <p data-ok={chosen.pool.peak<=chosen.pool.limit}>
          {chosen.pool.id} · {chosen.pool.peak} / {chosen.pool.limit} {chosen.pool.unit} reserved
        </p>}
        {chosen && !chosen.ok && <p className="pr-warning">{chosen.issue ?? chosen.firstViolation ?? chosen.firstMiss}</p>}
      </div>
    </div>
  </section>;
}

const labels={keep:"Allow",cut:"Block",external:"External",existing:"Already blocked",unavailable:"Unavailable"};
function Walk({events,misses,unit,visit}:{
  events:RequestChoice[];misses?:number[];unit:string;visit:(state:number)=>void;
}) {
  const frame=useRef<HTMLDivElement>(null);
  const {w}=useSize(frame);
  const [at,choose]=useState(()=>Math.max(0,events.findIndex(r=>misses?.includes(r.command))));
  const size=Math.max(1,Math.min(36,Math.floor(w/24)));
  const first=Math.floor(at/size)*size;
  const event=events[at];
  return <div className="pr-walk" ref={frame}>
    <div className="st-strip">
      <span>Requested attempts · {at+1} / {events.length}</span>
      <div className="st-actions">
        <Action disabled={!at} aria-label="Previous attempt" onClick={()=>choose(at-1)}><ArrowLeft/></Action>
        <Action disabled={at+1===events.length} aria-label="Next attempt" onClick={()=>choose(at+1)}><ArrowRight/></Action>
      </div>
    </div>
    <div className="pr-attempts">
      {events.slice(first,first+size).map((row,i)=>{
        const missed=misses?.includes(row.command);
        const label="Attempt "+(first+i+1)+" · "+row.event+" · "+labels[row.decision]+
          (missed ? " · Missed in replay" : "");
        return <SurfaceButton surface="studioRequest" key={row.command+"-"+i}
          title={label} aria-label={label} aria-pressed={at===first+i}
          data-missed={missed} onClick={()=>choose(first+i)}>
          <span>{first+i+1}</span><i/>
        </SurfaceButton>;
      })}
    </div>
    <div className="pr-command">
      <div>
        <strong>{labels[event.decision]} · {event.event}</strong>
        <p>{Number(event.time.toPrecision(8))} {unit} · Command {event.command+1}
          {misses?.includes(event.command) ? " · Missed in replay" : misses ? " · No recorded miss" : ""}</p>
      </div>
      <Action onClick={()=>visit(event.state)}>Inspect S{event.state}</Action>
    </div>
    {misses?.length ? <small>Amber marks attempts for commands missed in replay.</small> : null}
  </div>;
}
