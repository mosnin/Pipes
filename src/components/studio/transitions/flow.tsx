"use client";

import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { prettyUnit } from "@/domain/studio/evaluate";
import type { Result } from "@/domain/studio/transitions/run";
import type { Review, Schedule } from "@/domain/studio/transitions/solver";
import { useDetails } from "./details";
import { number, readings, useStudio } from "../context";

export const count=(s:string)=>BigInt(s).toLocaleString("en-US");
const statuses:Record<Schedule["status"],string>={
  optimal:"Best plan",feasible:"Passing plan",blocked:"No plan",unknown:"Unresolved"
};
export const tabs=["Rounds","Tradeoffs","Test group","Rehearsal","Rules","Settings"] as const;
export type Tab=typeof tabs[number];
type Actions={
  r:Result;visit:(v:Tab)=>void;probe:(step:Review)=>void;
};

export function Summary({r,visit}:Pick<Actions,"r"|"visit">){
  const {a}=useStudio();
  const {quote:{spec},rule,schedule:s}=r;
  return <div className="cc-summary handoff-summary">
    <div className="cc-target">
      <span>{readings[spec.reading]} · {prettyUnit(r.unit)||"Unitless"}</span>
      <strong>{a.variables.get(spec.target)?.part.name}</strong><code>{spec.target}</code>
    </div>
    <div><span>Limit</span><strong title={String(rule.bound)}>{rule.direction==="minimum"?"≥":"≤"} {number(rule.bound)}</strong></div>
    <div><span>Weakest</span><strong title={String(s.guarantee??"")}>{number(s.guarantee)}</strong></div>
    <div><span>Rounds</span><strong>{s.best??"–"}</strong></div>
    <SurfaceButton className="cc-count" onClick={()=>visit("Tradeoffs")} aria-label="Compare round counts">
      <span>{statuses[s.status]} · {rule.agents} agents</span>
      <span>{number(s.checked)} cases · {number(r.quote.calls)} runs</span>
    </SurfaceButton>
  </div>;
}

export function Rounds({r,visit,probe}:Actions){
  const {schedule:s,quote,rule}=r;
  const {steps,hazard,firstStop}=s;
  const {list,panel,reveal,back}=useDetails();
  const [n,choose]=useState(0);
  const round=steps[n];
  const changes=steps.flatMap((row,i)=>row.jobs.map(job=>({job,i})));
  const risks=hazard??firstStop;
  return <div className="cc-layout">
    <div ref={list} tabIndex={-1}>
      {round?<><div className="cc-folder">
        <strong>{rule.goal==="fastest"?"Fewest rounds":"Largest margin"} · {quote.changes.length} changes</strong>
        <span>{quote.spec.hierarchy==="flat"?"Any order":"Nested systems"}</span>
      </div>
      <div className="handoff-road" role="group" aria-label="Select a round">
        <div className="handoff-job handoff-header"><span>Setting</span><span>Proposal</span>
          <div className="handoff-axis"><span>R1</span>{steps.length>1&&<span>R{steps.length}</span>}</div>
          <span>Round</span>
        </div>
        {changes.map(({job,i})=>{
          const v=quote.changes[job];
          return <SurfaceButton className="handoff-job" key={job} aria-pressed={n===i}
            aria-label={"Round "+(i+1)+" · "+v.path} onClick={()=>{choose(i);reveal();}}>
            <span><strong>{v.path}</strong><small>{prettyUnit(v.unit)}</small></span>
            <span title={v.from+" → "+v.to}>{number(v.from)} → {number(v.to)}</span>
            <span className="handoff-track" aria-hidden="true">
              <span style={{left:100*i/steps.length+"%",width:100/steps.length+"%"}}/>
            </span>
            <span>{i+1}</span>
          </SurfaceButton>;
        })}
      </div>
      <div className="cc-bordered cc-flex">
        <Action onClick={()=>visit("Rehearsal")}>Rehearse plan</Action>
        <Action onClick={()=>visit("Tradeoffs")}>Compare plans</Action>
      </div></>:<div className="cc-notes">
        <h3>{s.status==="unknown"?"Some plans still need evidence":"No plan meets these rules"}</h3>
        <p>{s.first?"At least "+s.first+" rounds are needed for a verified plan.":s.total==="0"?
          "No schedule fits the ordering, team size and deadline.":s.status==="unknown"?
          "At least one possible plan crosses an unresolved case. Check event order, simulation errors and drift.":
          "Every permitted sequence violates a limit or a system check."}</p>
        <div className="cc-flex"><Action onClick={()=>visit("Rules")}>Edit rules</Action>
          <Action onClick={()=>visit("Test group")}>Inspect cases</Action></div>
      </div>}
      {risks&&<div className="cc-notes handoff-risk">
        <div className="cc-caption">
          <h3>{hazard?"Both ends pass. A partial change fails.":"A group that could not pass"}</h3>
          <span>Case {risks.from} → case {risks.to} · {risks.jobs.length} changes</span>
          <p>{risks.jobs.map(j=>quote.changes[j].path).join(", ")}</p>
        </div>
        <Action onClick={()=>probe(risks)}>{hazard?"Show conflict":"Inspect group"}</Action>
      </div>}
    </div>
    <aside ref={panel} tabIndex={-1} className="cc-notes handoff-panel" aria-label="Round details">
      <Action className="cc-return" onClick={back}>Back to changes</Action>
      {round&&<>
        <div className="cc-folder handoff-browse">
          <h3>Round {n+1} of {steps.length}</h3>
          <div className="cc-flex">
            <Action disabled={!n} onClick={()=>choose(n-1)}>Back</Action>
            <Action disabled={n+1>=steps.length} onClick={()=>choose(n+1)}>Next</Action>
          </div>
        </div>
        <dl>
          <dt>Agents</dt><dd>{round.staff} of {rule.agents}</dd>
          <dt>Combinations</dt><dd>{number(round.cases.length)}</dd>
          <dt>Starting case</dt><dd>{round.from}</dd>
          <dt>Ending case</dt><dd>{round.to}</dd>
          <dt>Weakest case</dt><dd>{round.witness}</dd>
          <dt>Worst reading</dt><dd>{number(round.worst)} {prettyUnit(r.unit)}</dd>
        </dl>
        <Action onClick={()=>probe(round)}>Inspect combinations</Action>
        <p>Wait for every setting in this round and one independent review before starting the next.</p>
      </>}
      {!!r.counts.failed&&<p>{r.counts.failed} of {s.checked} cases fail a system check. Passing plans avoid those cases.</p>}
      {!!r.counts.unresolved&&<p className="cc-warning">{r.counts.unresolved} cases have incomplete evidence. Passing plans exclude them.</p>}
      <p>Each configuration runs from the same initial state. The plan covers any completion order within each round. It cannot guarantee what happens between configurations.</p>
    </aside>
  </div>;
}

export function Tradeoffs({r,limit,margin,visit}:{
  r:Result;limit:(n:number)=>void;margin:()=>void;visit:(v:Tab)=>void;
}){
  const {schedule:s,rule}=r;
  const {list,panel,reveal,back}=useDetails();
  const [choice,pick]=useState(s.best??s.first??s.levels.find(v=>v.all!=="0")?.rounds??1);
  const row=s.levels[choice-1];
  return <div className="cc-layout">
    <div ref={list} tabIndex={-1}>
      <div className="cc-folder">
        <strong>{count(s.meets)} of {count(s.total)} plans pass</strong>
        <span>Up to {s.limit} rounds · {rule.agents} agents</span>
      </div>
      <div className="handoff-level handoff-header">
        <span>Rounds</span><span>Pass rate</span><span>Pass</span><span>Total</span><span>Best</span>
      </div>
      {s.levels.map(l=>{
        const part=(n:string)=>String(Number(10000n*BigInt(n)/(BigInt(l.all)||1n))/100)+"%";
        return <SurfaceButton className="handoff-level" key={l.rounds}
          aria-pressed={l.rounds===choice} onClick={()=>{pick(l.rounds);reveal();}} aria-label={"Inspect "+l.rounds+" rounds"}>
          <span>{l.rounds}{l.rounds===s.best?" · Plan":!l.within?" · Late":""}</span>
          {l.all==="0"?<small>–</small>:<span className="handoff-part" title={part(l.meets)}>
            <span style={{width:part(l.meets)}}/><span style={{width:part(l.unresolved)}}/>
          </span>}
          <span>{count(l.meets)}</span><span>{count(l.all)}</span>
          <strong title={String(l.best??"")}>{number(l.best)}</strong>
        </SurfaceButton>;
      })}
      <div className="cc-notes">
        <div className="cc-flex handoff-key">
          <span><i/>Passing</span><span><i/>Unresolved</span><span><i/>Failing</span>
        </div>
        <p>Each plan groups the same changes into rounds. A plan counts once even if jobs can finish in many orders. A higher fraction of passing plans means more choices, independent of how likely any order is.</p>
        <p>Best is the strongest worst reading from plans that pass the system checks. It can still miss the chosen limit. A dash means no fully measured candidate met the system checks.</p>
      </div>
    </div>
    <aside className="cc-notes handoff-panel" ref={panel} tabIndex={-1}>
      <Action className="cc-return" onClick={back}>Back to options</Action>
      <h3>{choice} {choice===1?"round":"rounds"} {!row.within&&"· over deadline"}</h3>
      <dl>
        <dt>Pass</dt><dd>{count(row.meets)}</dd>
        <dt>Fail</dt><dd>{count(String(BigInt(row.all)-BigInt(row.meets)-BigInt(row.unresolved)))}</dd>
        <dt>Unresolved</dt><dd>{count(row.unresolved)}</dd>
        <dt>Best reading</dt><dd>{number(row.best)} {prettyUnit(r.unit)}</dd>
      </dl>
      <Action disabled={choice===s.limit} onClick={()=>limit(choice)}>Set maximum to {choice}</Action>
      <Action onClick={margin}>{rule.goal==="fastest"?"Maximize margin":"Minimize rounds"}</Action>
      <Action onClick={()=>visit("Rules")}>Edit rules</Action>
      <h3>Search</h3>
      <dl>
        <dt>Distinct groups by start</dt><dd>{number(s.stats.rounds)}</dd>
        <dt>Structural checks</dt><dd>{s.stats.checks.toLocaleString("en-US")}</dd>
        <dt>Reachable cases</dt><dd>{s.reachable} of {s.checked}</dd>
      </dl>
    </aside>
  </div>;
}
