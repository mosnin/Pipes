"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {applySettings} from "@/domain/studio/composition";
import {observe,type Leg,type Tree} from "@/domain/studio/choice/policy";
import type {Assessment} from "@/domain/studio/choice/study";
import {useStudio} from "../context";
import {NumberField} from "./fields";
import type {Actions} from "./result";

function Branch({node,history,small}:{node:Tree;history?:Leg[];small:boolean}){
  const active=history!==undefined;
  const [expanded,expand]=useState(false);
  if("action" in node)return <div className="fp-leaf" data-active={active}>
    <strong>{node.action}</strong><small>+{node.worst}</small>
  </div>;
  const hit=history?.[0];
  return <details className="fp-fork" open={small||active||expanded} onToggle={event=>{if(!small&&!active)expand(event.currentTarget.open);}}>
    <summary data-active={active}><strong>Read {node.probe}</strong><small>+{node.worst} max</small></summary>
    <div>{Object.entries(node.branches).map(([value,next])=>
      <div key={value} className="fp-branch" data-active={!!hit&&hit.value===value}>
        <span>{value}</span>
        {(small||active||expanded)&&<Branch node={next} history={hit?.value===value?history!.slice(1):undefined} small={small}/>}
      </div>)}</div>
  </details>;
}
function Draft({result,name}:{result:Assessment;name:string}){
  const {a,update}=useStudio();
  const {plan}=result;
  if(plan.kind!=="system")return <small>Use this proposal for review. No task has been dispatched.</small>;
  const option=plan.alternatives.find(x=>x.name===name)!;
  const fixed=Object.entries(plan.trial.settings).some(([path,value])=>a.controls.get(path)!==value);
  const changes=Object.entries(option.settings).filter(([path,value])=>a.controls.get(path)!==value);
  if(!changes.length)return <small>This choice keeps the installed controls. Conditions and fixed trial inputs apply only to this evaluation.</small>;
  return <div className="fp-stack">
    {changes.map(([path,value])=><div key={path} className="fp-line"><span>{path}</span><strong>{a.controls.get(path)} → {value}</strong></div>)}
    <small>{fixed?"The trial includes other fixed inputs. ":""}Only the changes above will enter the local draft. Recheck its performance before saving.</small>
    <div><Action onClick={()=>update(()=>applySettings(a,option.settings),"Applied the proposed controls to the draft","Checks")}>Apply to draft</Action></div>
  </div>;
}
function Try({result,history,set}:{result:Assessment;history:Leg[];set:(path:Leg[])=>void}){
  const q=observe(result.decision,history);
  const [delay,edit]=useState<number>();
  const back=(h:Leg[])=>{edit(undefined);set(h);};
  return <div className="fp-box">
    <div className="fp-line">
      <h3>Test a reading</h3>
      {history.length>0&&<div className="fp-actions">
        <Action onClick={()=>back(history.slice(0,-1))}>Back</Action>
        <Action onClick={()=>back([])}>Reset</Action>
      </div>}
    </div>
    {history.length>0&&<div className="fp-actions">{history.map(x=><span key={x.probe}>{x.probe} = {x.value}</span>)}</div>}
    {q.status==="read"?<>
      <div className="fp-line"><strong>Read {q.probe}</strong><small>Fee {q.cost} · Within {q.delay} steps</small></div>
      <div className="fp-try">
        <div className="fp-actions">{q.values.map(value=><Action key={value} disabled={!Number.isSafeInteger(delay??q.delay)||(delay??q.delay)<0}
          onClick={()=>back([...history,{probe:q.probe,value,elapsed:delay??q.delay}])}>{value}</Action>)}</div>
        <NumberField label="Elapsed steps" value={delay??q.delay} min={0} update={edit}/>
      </div>
      <small>{q.spent} paid · {q.elapsed} of {result.plan.max_wait} steps used</small>
    </>:q.status==="hold"?<div role="status" data-tone="warn">
      {q.reason==="late"?"Late reading. Stop and review the timing.":"No choice is available for these readings."}
    </div>:<>
      <div className="fp-line"><strong role="status">Proposed choice · {q.action}</strong><small>{q.spent} paid · Waited {q.elapsed}</small></div>
      <Draft result={result} name={q.action}/>
    </>}
  </div>;
}
function Diagnosis({result:r,run,select}:Actions){
  const {decision:d,plan:p}=r;
  const wait=d.upper.minimumWait;
  const detail=d.blocked!==null?"Every choice fails in condition "+(d.blocked+1)+".":
    d.status==="open"?"The known results could still support a choice. Resolve the open limits before deciding.":
    d.worst===null?"The available readings cannot distinguish conditions that require different choices.":
    "Even the best available rule exceeds the regret limit by at least "+(d.floor!-r.problem.regret)+" "+r.problem.unit+".";
  return <div className="fp-box">
    <h3>{d.status==="open"?"More evidence needed":"No acceptable rule"}</h3>
    <p>{detail}</p>
    {wait!==null&&wait>p.max_wait&&<small>The first acceptable rule requires up to {wait} steps.</small>}
    <div className="fp-actions">
      {wait!==null&&wait>p.max_wait&&<Action primary onClick={()=>run({...p,max_wait:wait})}>Test wait {wait}</Action>}
      {d.open>0&&p.kind==="system"&&p.trial.intervals<4096&&<Action primary onClick={()=>run({...p,
        trial:{...p.trial,intervals:Math.min(4096,p.trial.intervals*2)}})}>Double intervals</Action>}
      <Action onClick={()=>select("Cases")}>Review conditions</Action>
      <Action onClick={()=>select("Waiting")}>Compare waits</Action>
    </div>
  </div>;
}
export function Rule(props:Actions){
  const {result:r}=props,{decision:d}=r;
  const [history,set]=useState<Leg[]>([]);
  const root=d.upper.tree,small=r.problem.rows.length<=32;
  if(!root||d.status!=="ready")return <Diagnosis {...props}/>;
  return <>
    <div className="fp-box">
      <div className="fp-line">
        <h3>{"probe" in root?"Decision tree":"One choice for all conditions"}</h3>
        <small>{r.record.conditions} conditions · {r.record.options} choices</small>
      </div>
      <div className="fp-tree" aria-label="Decision tree" role="group">
        <Branch node={root} history={history} small={small}/>
      </div>
      <small>A + value includes remaining regret, fees and delays. Stop reading when you reach a choice.</small>
    </div>
    <Try result={r} history={history} set={set}/>
    {d.open>0&&<div className="fp-note">{d.open} open choices were excluded. The upper bound allows for cheaper options that may still pass.</div>}
  </>;
}
