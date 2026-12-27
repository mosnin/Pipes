"use client";

import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import type { Order, ScheduleSpec } from "@/domain/studio/schedules/family";
import { describeOrder, keepOrder, replayOrder, steps } from "@/domain/studio/schedules/case";
import { orderResults } from "@/domain/studio/schedules/run";
import { repeating } from "@/domain/studio/schedules/seed";
import type { Study } from "@/domain/studio/study";
import { prettyUnit } from "@/domain/studio/evaluate";
import { message, number, useStudio } from "./context";
import { Field, toggleList } from "./controls";
import { ScheduleChart } from "./schedule-chart";
import { symbol } from "./schedule-setup";

type Props={order:Order;s:ScheduleSpec;data?:Study;detail?:ReturnType<typeof describeOrder>};
type Replay=ReturnType<typeof replayOrder>;

function Explanation({proof}:{proof:Replay}) {
  const {reason,result,trace}=proof;
  const step=reason && trace[reason.step];
  const pool=result.demands.find(p=>!p.fits)??result.demands[0];
  const issue=result.timing?.find(t=>t.status!=="pass");
  const count=result.readings.filter(r=>r.pass!==undefined);
  return <div className="sg-replayed" role="status">
    <h3>Replay matched · {trace.length} attempts</h3>
    {reason && step ? <>
      <p>{step.event} · {step.result} at {number(step.time)}. {reason.reason==="guard"?"A guard matched.":
        reason.reason==="condition"?"A required state was missing.":reason.reason==="no_transition"?
          "No transition from "+reason.region.path+" in "+reason.region.value+".":reason.external?
            "External events cannot be suppressed.":"The event was enabled."}</p>
      {reason.terms?.map((t,i)=><small key={i}>
        {t.path} = {t.value}{reason.reason==="condition"?" · needs "+(t.not?"any state except ":"")+t.target:""}
      </small>)}
    </> : <p>No unexpected attempt. {result.events?.missed.length ? result.events.missed.length+" commands never ran." : ""}</p>}
    <small>{result.events?.violations.length??0} rule violations · {count.length ? count.filter(r=>r.pass).length+" / "+count.length+" measurement checks" : result.readings.length+" readings · no numeric limits"}
      {pool?" · "+number(pool.peak)+" / "+number(pool.limit)+" "+prettyUnit(pool.unit):""}</small>
    {issue && <small>{issue.path} · {issue.status}</small>}
  </div>;
}

function Retain({data,order}:{data:Study;order:Order}) {
  const {a,update,rehearse,planSchedules,notify}=useStudio();
  const [id,name]=useState("order_"+order.index);
  const repeat=repeating(data,id);
  function keep(add:boolean) {
    try {
      const book=keepOrder(a,data,order.index,id);
      if(update(()=>book,"Added "+id+" to a new draft.",add?"Schedules":"Scenarios","")) {
        if(repeat && add) planSchedules({book,input:repeat,previous:data.schedules});
        rehearse(id);
      }
    } catch(error) {notify(message(error),true);}
  }
  return <details className="sg-retain">
    <summary>Keep this order</summary>
    <div className="st-list">
      <Field label="New scenario ID" value={id} onChange={e=>name(e.target.value)}/>
      <p>Add the exact commands to a draft of the source. Record this comparison first to keep its history. Repeating a schedule cannot establish new coverage.</p>
      <div className="st-actions">
        <Action onClick={()=>keep(false)}>Add scenario</Action>
        {repeat && <Action primary disabled={!!order.overlap.length} onClick={()=>keep(true)}>Require in next test</Action>}
      </div>
      {!repeat && <small>Use a candidate with fewer than eight requirements to add this input to its design.</small>}
    </div>
  </details>;
}

export function OrderDetails({order,s,data,detail}:Props) {
  const {a,notify}=useStudio();
  const [clock,pick]=useState<"Original"|"Half-step">("Original");
  const [receipt,verify]=useState<{id:number;report:Replay}>();
  const first=detail?.designs.find(t=>t.issue!==undefined);
  const [focus,select]=useState(first?.command??0);
  const finer=clock==="Half-step";
  const runs=data?.candidates.map(c=>{
    const {row,fine}=orderResults(data,c.id,order.index);
    const t=(finer?fine:row)!;
    return {row:t,steps:steps(order,t),name:data.selected?c.id?"Candidate":"Reference":"Original"};
  })??[];
  function replay(id:number) {
    if(!data) return;
    try {verify({id,report:replayOrder(a,data,order.index,id,finer)});}
    catch(error) {verify(undefined);notify(message(error),true);}
  }
  const cmd=order.exercise.commands[focus];
  const indices=order.exercise.commands.map((_,i)=>i);
  const attempt=order.exercise.commands.map(c=>"at" in c?c.at:Infinity);
  for(const run of runs) for(const step of run.steps) attempt[step.command]=Math.min(attempt[step.command],step.time);
  indices.sort((i,j)=>attempt[i]-attempt[j]||i-j);
  return <section className="sg-detail st-block st-list">
    <div className="st-strip">
      <h3>Order {order.index} · {indices.length} commands</h3>
      {data?.spec.finer && toggleList(["Original","Half-step"],clock,t=>{pick(t);verify(undefined);},"Order clock")}
    </div>
    <div className="sg-prefix sg-lanes">{order.lanes.map((i,j)=>
      <span key={j} title={a.book.scenarios?.find(t=>t.id===s.lanes[i].source)?.name??s.lanes[i].source} data-lane={i}>{symbol(i)}</span>)}</div>
    {!!order.overlap.length && <p className="sg-alert">Repeats required input · {order.overlap.join(", ")}</p>}
    {!!detail && <div className="sg-outcomes">
      {detail.designs.map(d=><div key={d.id}>
        <div>
          <strong data-ok={d.ok}>{runs[d.id].name} · {d.ok?"Pass":d.unstable?"Uncertain":"Fail"}</strong>
          <small>{d.issue??"All expectations met"}{d.first!==undefined?" at "+number(d.first)+" "+a.book.time.unit:""}</small>
        </div>
        <Action aria-label={"Replay "+runs[d.id].name} disabled={!!runs[d.id].row.error} onClick={()=>replay(d.id)}>Replay</Action>
      </div>)}
    </div>}
    {receipt && <div><small>{runs[receipt.id].name} · {clock}</small><Explanation proof={receipt.report}/><ScheduleChart key={receipt.id} result={receipt.report.result}/></div>}
    {data && <Retain order={order} data={data}/>}
    <div className="sg-table" role="group" aria-label="Aligned commands" data-columns={runs.length}>
      <div className="sg-head"><span>{a.book.time.unit}</span><span>Command</span>
        {runs.length?runs.map(t=><span key={t.name}>{t.name}</span>):<span>Expect</span>}</div>
      <div className="sg-lines" ref={node=>{
        if(!node) return;
        const el=node.querySelector<HTMLElement>('[aria-pressed="true"]');
        if(el && (el.offsetTop<node.scrollTop || el.offsetTop+el.offsetHeight>node.scrollTop+node.clientHeight))
          node.scrollTop=Math.max(0,el.offsetTop-node.clientHeight/3);
      }}>
        {indices.map(i=>{
          const c=order.exercise.commands[i];
          return <SurfaceButton key={i} aria-pressed={focus===i} onClick={()=>select(i)}>
            <span>{"at" in c?number(c.at):"when" in c?"if":"after"}</span>
            <span title={c.event}>{c.event}</span>
            {runs.length?runs.map(t=>{
              const attempts=t.steps.filter(x=>x.command===i);
              const missed=t.row.events?.misses.includes(i);
              return <span key={t.name} data-missed={missed}>{attempts.length>1?attempts.length+" tries":attempts[0]?.result??"—"}</span>;
            }):<span>{c.expect}</span>}
          </SurfaceButton>;
        })}
      </div>
    </div>
    <div className="sg-step">
      <span>{cmd.event} · expect {cmd.expect}</span>
      {"when" in cmd && <small>Observe {cmd.when.path} {cmd.when.op} {cmd.when.threshold}</small>}
      {"after" in cmd && <small>{cmd.after.event} + {number(cmd.after.delay)}</small>}
      {runs.map(t=>{
        const attempts=t.steps.filter(x=>x.command===focus);
        return <small key={t.name}>{t.name} · {attempts.slice(0,8).map(x=>x.result+" at "+number(x.time)).join(", ")||"No attempt"}
          {attempts.length>8?" and "+(attempts.length-8)+" more":""}</small>;
      })}
    </div>
  </section>;
}
