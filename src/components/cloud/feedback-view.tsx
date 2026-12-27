"use client";

import { useState } from "react";
import { Select } from "@/components/ui/select";
import type { Plan } from "@/domain/cloud/plan";
import type { Project } from "@/domain/cloud/runtime";
import type { Hierarchy } from "@/domain/cloud/hierarchy";
import { feedbackCosts, type Feedback } from "@/domain/cloud/feedback";
import { feedbackLedger, feedbackScopes } from "@/domain/cloud/feedback-log";
import { useCloud, useRecord } from "./data";
import { Action, CloudLink, Jump, Notice, cost, duration, short } from "./ui";
import { shortRule } from "./field-rule";
import { FeedbackFlow } from "./feedback-flow";
import "./feedback.css";

type Settings = { plan:Plan; hierarchy:Hierarchy; project?:Project; version?:string; pick?:(id:string)=>void };
function TeamRoute({h,path,f}:{h:Hierarchy;path:string;f:Feedback}) {
  const label=(type:"build"|"review")=>{
    const key=(path?path+".":"")+type+"1";
    const unit=h.frames.find(frame=>frame.path===key);
    return <CloudLink className="iteration-team" href={"/systems?version="+f[type].version}>
      <small>{type==="build"?"Author":"Reviewer"} · {unit?Object.keys(unit.members).length:0} tasks</small>
      <strong>{unit?.original??short(f[type].version)}</strong>
      <code>{f[type].input} → {f[type].output}</code>
    </CloudLink>;
  };
  return <div className="iteration-teams">
    {label("build")}
    <div className="iteration-loop" aria-label="Answer to reviewer, requested changes to author">
      <span>Answer</span><i aria-hidden="true"/><i aria-hidden="true"/><span>Feedback</span>
    </div>
    {label("review")}
  </div>;
}

function Records({version,output}:{version:string;output:string}) {
  const { dispatchInput, compareDispatch, go, guest }=useCloud();
  const [incident, setIncident]=useState("");
  const [busy,setBusy]=useState(false);
  const release=useRecord("version",version);
  const tests=useRecord("benchmarks");
  const list=tests.data?.filter(t=>t.version===version&&t.output===output);
  const [exam,setExam]=useState("");
  const id=exam||list?.[0]?.id;
  const result=useRecord("benchmark",id);
  const replay=async()=>{
    if(!compareDispatch || busy) return;
    setBusy(true);
    setIncident("");
    try { go("/evaluations?benchmark="+await compareDispatch(version)); }
    catch(err){ setIncident(err instanceof Error?err.message:"Could not run the sample."); }
    finally{setBusy(false);}
  };
  if(tests.error||result.error||release.error) return <div className="cloud-pad"><Notice>Could not read test evidence. Check access and refresh.</Notice></div>;
  if(!list || !release.data || id&&!result.data) return <div className="cloud-pad"><small>Reading test results…</small></div>;
  const supported=guest && (release.data.state==="published" || release.data.state==="testing") && dispatchInput?.(version);
  if(!list.length && release.data.state!=="published" && release.data.state!=="testing")
    return <p className="iteration-note">{release.data.state==="retired" ? "This version is retired." :
      "Simulate this draft, then grant test access or publish it to measure answer quality."}</p>;
  return <>
    {list.length>1 && <div className="iteration-select"><Select size="sm" aria-label="Answer test"
      value={id??""} onValueChange={setExam} options={list.map(t=>({value:t.id,label:t.name+" / "+short(t.id)}))}/></div>}
    {result.data?.candidate?.feedback ? <FeedbackFlow key={id} embedded value={result.data}/> :
      <div className="iteration-title"><span>{id?"Complete the registered trials to review each round.":"Test the selected answer against a private grading key."}</span>
        {id?<Jump href={"/evaluations?benchmark="+id}>Review trials</Jump>:
          supported?<Action onClick={replay} disabled={busy}>{release.data.cutoff?"Compare 12 new shipments":"Run 12 shipments"}</Action>:
          <Jump href={"/evaluations?new=test&candidate="+version}>New answer test</Jump>}</div>}
    {supported && <p className="iteration-note">Sample · Reviewers use predicted arrival times. The grader uses a separate set of simulated arrival records. Reusing these cases is a replay.</p>}
    <Notice>{incident}</Notice>
  </>;
}

export function FeedbackView({plan,hierarchy:h,project,version,pick}:Settings) {
  const scopes=feedbackScopes(h);
  const [scope,setScope]=useState("");
  const {path,feedback:f}=scopes.find(s=>s.path===scope)??scopes[0];
  const ledger=project?feedbackLedger(h,project,path):undefined;
  const costs=feedbackCosts(plan);
  const ceiling=Math.max(...costs.map(c=>c.reserve));
  const over=ceiling>plan.policy.budgetMicros;
  const exit=f.rounds===1?"finalCheck":"accepted";
  return <section className="iteration" aria-label="Feedback contract">
    {scopes.length>1 && <div className="iteration-select"><Select size="sm" aria-label="Feedback path"
      value={path||"$root"} onValueChange={s=>setScope(s==="$root"?"":s)}
      options={scopes.map(s=>({value:s.path||"$root",label:s.path||"Root system"}))}/></div>}
    <TeamRoute h={h} path={path} f={f}/>
    <div className="iteration-rule">
      <span>Accept when <code>{shortRule(f.accept)}</code></span>
      <span>{f.rounds} round{f.rounds===1?"":"s"} max</span>
      <span>{f.separate?"Separate credentials":"Shared credentials allowed"}</span>
    </div>
    {project && ledger ? <>
      <div className="iteration-title"><h2>Review history</h2>
        {ledger.delivered ? <Action onClick={()=>pick?.(ledger.output)}>Answer · round {ledger.acceptedRound}</Action>:
          <small>{project.state==="running"?"Awaiting a qualifying answer":"No answer released"}</small>}</div>
      <div className="iteration-live">
        {ledger.steps.map(s=><article key={s.round} data-state={s.state}>
          <strong>{s.round.toString().padStart(2,"0")}</strong>
          <div><h3>{s.state}</h3><small>{s.error?.replaceAll("_"," ")??(s.value!=null?(f.accept.field||"Value")+" = "+String(s.value):"")}</small></div>
          <div><strong>{cost(s.costMicros)}</strong><small>{s.elapsedMs==null?s.attempts+" claims":duration(s.elapsedMs)}</small></div>
          <div className="cloud-actions"><Action disabled={s.state==="skipped"} onClick={()=>pick?.(s.answer)}>Answer {s.round}</Action>
            <Action disabled={s.state==="skipped"} onClick={()=>pick?.(s.critique)}>Review {s.round}</Action></div>
        </article>)}
      </div>
      <p className="iteration-note">A review can release the proposed answer. Each subsequent check receives a new answer. A negative final review stops the project.</p>
    </> : <>
      {version && !path && <Records version={version} output={exit}/>}
      <div className="iteration-title"><h2>Execution limits</h2>
        <span className={over?"iteration-hold":undefined}>{cost(ceiling)} reserve / {cost(plan.policy.budgetMicros)} budget</span></div>
      <div className="iteration-body">
        <p>Only the selected entry can read the prior answer and critique. The project input is common to all teams.
          {" "}At most {f.rounds} review{f.rounds>1?"s":""} can run here. A missing field or failed final check stops the project.</p>
        {over && <Notice role="status">Some routes may exceed the budget when retries are needed.</Notice>}
        <details className="iteration-counts">
          <summary>Project costs across {costs.length} path{costs.length>1?"s":""}</summary>
          <div className="cloud-table"><table><thead><tr><th>Path</th><th>One pass</th><th>All attempts</th><th>Headroom</th></tr></thead>
            <tbody>{costs.map((row,i)=><tr key={i}><td>{i+1}</td><td>{cost(row.first)}</td><td>{cost(row.reserve)}</td>
              <td className={row.reserve>plan.policy.budgetMicros?"iteration-hold":undefined}>{cost(plan.policy.budgetMicros-row.reserve)}</td></tr>)}</tbody></table></div>
          <p>Includes every task in the project on the given path, including work outside this team. This checks declared charges. Simulate deadlines and test answer quality separately.</p>
        </details>
      </div>
    </>}
  </section>;
}
