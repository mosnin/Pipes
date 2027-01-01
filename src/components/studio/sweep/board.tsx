"use client";
import {useMemo,useRef,useState,type ReactNode} from "react";
import {Action,Progress} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import type {Plan} from "@/domain/studio/sweep/plan";
import type {Point,Result} from "@/domain/studio/sweep/reduce";
import {batch} from "@/domain/studio/sweep/plan";
import {dimensions,type Snapshot} from "./space";
import {Detail,Ranking} from "./review";
import {Matrix} from "./matrix";
import {useStudio} from "../context";
import {Head} from "../controls";

type Props={
  plan:Plan;title:string;description:string;toolbar:ReactNode;settings:ReactNode;verdict?:ReactNode;footer?:ReactNode;
  done?:number[];active?:number[];rows?:Point[];result?:Result;attempts?:number;
  run?:(part:number)=>void;ready?:number[];issue?:string;
};
export function Board({plan,title,description,toolbar,settings,verdict,footer,done,active,rows,result,attempts,run,ready,issue}:Props){
  const {a}=useStudio();
  const detail=useRef<HTMLDivElement>(null);
  const inspect=()=>detail.current?.scrollIntoView({block:"start"});
  const q=plan.quote;
  const space=useMemo(()=>dimensions(a,plan),[a,plan]);
  const [selection,pick]=useState<string>();
  const [focus,show]=useState<number>();
  const selected=selection??result?.best.rank??"0";
  const p=space.placements.get(selected)??space.placements.get("0")!;
  const group=Math.min(q.parts-1,focus??active?.[0]??ready?.[0]??(p.part<0?0:p.part));
  const live:Snapshot={
    checked:new Map((result?.rows??rows??[]).map(r=>[r.rank,r])),active:new Set(active),completed:new Set(done),
    winner:result?.best.rank,frontier:new Set(result?.frontier),shortlist:new Set(result?.shortlist),started:!!done
  };
  const ranks=batch(plan,group);
  const count=done?.length?1+done.reduce((v,i)=>v+Math.min(q.partSize,q.designs-1-q.partSize*i),0):0;
  const study=plan.request.study;
  const name=study.objective&&a.goals[study.objective.reading]?.name;
  const groupState=(i:number)=>live.completed.has(i)?"Screened":live.active.has(i)?"Running":!done?"Planned":
    ready&&!ready.includes(i)?"Held":"Queued";
  const select=(v:string)=>{pick(v);show(undefined);};
  return <>
    <Head title={title} detail={description}>{toolbar}</Head>
    {issue&&<div className="st-notice" data-error="true" role="alert">{issue}</div>}
    <div className="arch-counts sw-counts">
      <div><small>{q.complete?"All affordable":"Sampled"} designs</small><strong>{q.designs}</strong></div>
      <div><small>{done?"Groups screened":"Groups"}</small><strong>{done?done.length+" / ":""}{q.parts}</strong></div>
      <div><small>{result?"Passing designs":"Shortlist size"}</small><strong>{result?result.passing:q.finalists}</strong></div>
      <div><small>Run budget</small><strong>{q.runs.toLocaleString("en-US")}</strong></div>
    </div>
    {verdict}
    <div className="st-two arch-grid sw-board">
      <section>
        <Matrix key={q.id} space={space} inspect={inspect} live={live} selected={selected} pick={select}/>
        {result&&<Ranking result={result} pick={select} selected={selected}/>}
        <div className="st-block st-list sw-schedule">
          <div className="st-strip"><h3>Groups</h3><small>Up to {q.partSize} alternatives and the baseline in each</small></div>
          {!!done&&<Progress value={count} total={q.designs} label={count+" of "+q.designs+" designs screened"}/>}
          <div className="sw-groups">
            {Array.from({length:q.parts},(_,i)=><SurfaceButton key={i} aria-label={"Group "+(i+1)+" · "+groupState(i)}
              data-state={groupState(i)} aria-pressed={i===group} onClick={()=>{show(i);pick(batch(plan,i)[0]);}}>
              {i+1}
            </SurfaceButton>)}
          </div>
          <div className="st-strip">
            <small>Group {group+1} · {groupState(group)} · {ranks.length} alternatives · {(ranks.length+1)*study.design.length*2} runs</small>
            {run&&(!ready||ready.includes(group))&&<Action onClick={()=>run(group)}>Run this group</Action>}
          </div>
          {!!done&&<small>{attempts??done.length} {(attempts??done.length)===1?"attempt":"attempts"} including retries. Expired work may use extra compute.</small>}
        </div>
        <details className="st-block sw-budget"><summary>Simulation budget and coverage</summary>
          <div className="st-result"><div>Screening<small>Each group retests the installed system.</small></div><span>{q.screening}</span></div>
          <div className="st-result"><div>Shortlist<small>One replay before confirmation and one recorded comparison.</small></div><span>{q.checks}</span></div>
          <div className="st-result"><div>Reserved<small>Winner and baseline only, conditional on exact replay.</small></div><span>Up to {q.reserved}</span></div>
          <p>{q.affordable} affordable of {q.total} combinations.
            {q.complete?" Every affordable design is included.":" One alternative per rank interval. A better design may exist outside the sample."}</p>
          <p>Results describe this model and its specified conditions. Reruns for inspection are additional.</p>
          <code>{q.id}</code>
        </details>
      </section>
      <aside>
        {settings}
        <div ref={detail}><Detail key={p.rank} p={p} live={live} plan={plan} space={space} run={run&&(!ready||ready.includes(p.part))?run:undefined}/></div>
        <div className="st-block st-list">
          <h3>Protocol</h3>
          <div className="st-result"><small>Priority</small><span>{study.synthesis?.priority}</span></div>
          {name&&<div className="st-result"><small>Objective</small><span>{name} · {study.objective?.direction}</span></div>}
          <div className="st-result"><small>Screening conditions</small><span>{study.design.length}</span></div>
          <div className="st-result"><small>Reserved conditions</small><span>{q.reserved/4}</span></div>
          <div className="st-result"><small>Drift tolerance</small><span>{Number((study.maxDrift*100).toPrecision(5))}%</span></div>
        </div>
        {footer}
      </aside>
    </div>
  </>;
}
