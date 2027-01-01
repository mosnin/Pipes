"use client";

import {Action} from "@/components/cloud/ui";
import {Segments,saveFile} from "../controls";
import {transferable,type Assessment} from "@/domain/studio/choice/study";
import type {Plan} from "@/domain/studio/choice/grid";
import {rowsCSV,transfer} from "@/domain/studio/choice/export";
import {metrics} from "@/domain/studio/choice/metrics";
import {Cases} from "./cases";
import {Rule} from "./rule";
import {Waiting} from "./waiting";

export type Panel="Rule"|"Waiting"|"Cases"|"Record";
export type Actions={result:Assessment;select:(p:Panel)=>void;run:(plan:Plan)=>void};
type Props=Actions&{panel:Panel;reused:boolean};
const label={ready:"For review",hold:"Hold",open:"Unresolved"};
const tone={ready:"good",hold:"warn",open:"info"};

function Record({result:r,reused}:{result:Assessment;reused:boolean}){
  const {record:d,problem:p}=r;
  return <>
    <div className="fp-box">
      <h3>Calculation record</h3>
      <div className="fp-pair">
        <div><small>Information states</small><strong>{d.search.states.toLocaleString("en-US")}</strong></div>
        <div><small>Continuous checks</small><strong>{d.checks}{reused?" · reused":""}</strong></div>
      </div>
      <small>System · {d.source}</small><small>Review · {d.expected}</small>
      <div className="fp-actions">
        <Action primary onClick={()=>saveFile("policy-review.json",JSON.stringify(d))}>Download review</Action>
        <Action onClick={()=>saveFile("operating-plan.json",JSON.stringify(d.plan))}>Plan JSON</Action>
        <Action onClick={()=>saveFile("policy-cases.csv",rowsCSV(r),"text/csv")}>Cases CSV</Action>
      </div>
      <small>Verify the review against this exact system revision. A match confirms reproducibility. It cannot establish who supplied the model or prices.</small>
    </div>
    <div className="fp-box">
      <h3>Independent review</h3>
      <p>{transferable(r)?"Run Pro Decision Lab and Frontier against this exact grid. Pass the review ID above to scripts/verify-choice.py.":
        "Pro requires resolved limits and a grid inside its evaluation budget."}</p>
      <div className="fp-actions">
        <Action disabled={!transferable(r)} onClick={()=>saveFile("policy-pro.json",transfer(r))}>Export for Pro</Action>
        <Action onClick={()=>saveFile("policy-metrics.json",JSON.stringify(metrics(r)))}>MLflow metrics</Action>
      </div>
      <small>The Pro file includes model inputs and outcomes. MLflow gets numerical metrics only. Both are local downloads.</small>
    </div>
    <div className="fp-box">
      <h3>Scope</h3>
      <p>{d.conditions} combinations of {p.axes.length} conditions · {p.limits.length} limits · {d.open} open choices</p>
      <small>Each condition stays fixed during the decision. Readings must be accurate. Waiting consumes time and money without changing the system. A changing or noisy signal requires a different study.</small>
      <small>The decision is a proposal for human review. No action is authorized.</small>
    </div>
  </>;
}

export function Result(props:Props){
  const {result:r,panel,select,reused}=props;
  const {problem:p,decision:d}=r;
  const bound=d.worst===null?"—":d.worst;
  return <>
    <Segments label="Policy evidence" values={["Rule","Waiting","Cases","Record"]} value={panel} onChange={select}/>
    <div className="fp-box">
      <div className="fp-line">
        <h3 role="status" data-tone={tone[d.status]}>{label[d.status]}</h3>
        <small>{p.unit} · Limit {p.regret} · Wait ≤ {r.plan.max_wait}</small>
      </div>
      <div className="fp-stats">
        <div><small>Fixed regret</small><strong>{d.upper.fixed?.worst??"—"}</strong></div>
        <div><small>Worst regret</small><strong>{bound}</strong></div>
        <div><small>Minimum wait</small><strong>{d.upper.minimumWait??"—"}</strong></div>
      </div>
      {d.open>0&&<small>Best possible floor {d.floor??"—"} · {d.open} unresolved choices</small>}
    </div>
    {panel==="Rule"?<Rule {...props}/>:panel==="Waiting"?<Waiting {...props}/>:panel==="Cases"?<Cases result={r}/>:<Record result={r} reused={reused}/>}
  </>;
}
