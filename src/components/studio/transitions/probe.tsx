"use client";

import { useMemo, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { prettyUnit } from "@/domain/studio/evaluate";
import { members } from "@/domain/studio/contributions/orders";
import { tryRound, type Prepared, type Result } from "@/domain/studio/transitions/run";
import { evaluateCase, type Fact, type Review } from "@/domain/studio/transitions/solver";
import { includes } from "@/domain/studio/transitions/waves";
import { useDetails } from "./details";
import { CompletionMap } from "./diagram";
import { Menu } from "../controls";
import { message, number } from "../context";

const reasons:Record<NonNullable<Fact["reason"]>,string>={
  negative:"Negative stock",capacity:"Capacity exceeded",criteria:"System check missed",
  event:"Command missed",sequence:"Event order changed",drift:"Excess drift",simulation:"Simulation error"
};
const labels={meets:"Pass",outside:"Fail",unresolved:"Unresolved"};
const size=12;

export function Probe({r,d,start}:{r:Result;d:Prepared;start?:Review}){
  const {list,panel,reveal,back}=useDetails();
  const {schedule:s,facts,quote}=r;
  const {plan}=d.g;
  const [at,pick]=useState(start?.from??0);
  const [jobs,set]=useState(start?.jobs??[]);
  const [offset,move]=useState(0);
  const [selected,select]=useState<number>();
  const [filter,show]=useState("all");
  const paths=jobs.map(i=>plan.factors[i]);
  const starts=useMemo(()=>d.g.order.filter(i=>s.reach[i]>=0&&s.reach[i]<s.limit&&i!==1),[s,d]);
  const checked=useMemo(()=>facts.map(item=>evaluateCase(d.g,item)),[facts,d]);
  const {trial,error}=useMemo(():{trial?:Review;error?:string}=>{
    if(!jobs.length)return {};
    try{return {trial:tryRound(d,r,at,jobs.map(j=>d.g.plan.factors[j]))};}
    catch(e){return {error:message(e)};}
  },[at,jobs,r,d]);
  const subset=trial?.cases??d.g.order;
  const cases=subset.filter(i=>filter==="all"||checked[i].status===filter);
  const witness=trial?.witness??cases.find(i=>checked[i].status!=="meets")??at;
  const index=selected??witness;
  const fact=facts[index],pass=checked[index].status;
  const installed=members(plan,index);
  const verdict=(i:number)=>labels[checked[i].status];
  const clear=()=>{select(undefined);show("all");move(0);};
  const change=(group:number[])=>{set(group);clear();};
  const toggle=(job:number)=>change(jobs.includes(job)?jobs.filter(j=>j!==job):jobs.concat(job));
  const inspect=(n:number)=>{select(n);move(Math.max(0,Math.floor(cases.indexOf(n)/size))*size);};
  return <div className="cc-layout">
    <div tabIndex={-1} ref={list}>
      <div className="handoff-bracket">
        <Menu label="Starting case" value={String(at)} choose={v=>{pick(Number(v));change([]);}}
          options={starts.map(i=>({value:String(i),label:i?"Case "+i+" · "+d.g.ranks[i]+" installed":"Case 0 · Baseline"}))}/>
        <Action onClick={()=>change([])}>All cases</Action>
        {s.hazard&&<Action onClick={()=>{pick(s.hazard!.from);change(s.hazard!.jobs);}}>Load conflict</Action>}
      </div>
      <div className="cc-notes handoff-picks">
        {!!at&&<span>Already installed · {members(plan,at).join(", ")}</span>}
        {starts.length?<><span>Choose simultaneous changes</span>
          <div className="cc-flex">
            {quote.changes.map(({path},j)=>includes(plan.masks[at],j)?null:
              <SurfaceButton className="handoff-pick" key={j} onClick={()=>toggle(j)}
                aria-pressed={jobs.includes(j)}>{path}</SurfaceButton>)}
          </div></>:<span>No valid starting case has time for a further round.</span>}
        {error&&<p role="alert">{error}</p>}
        {trial?<div className="cc-flex handoff-result">
          <strong className={trial.status==="meets"?"":"cc-warning"}>{labels[trial.status]} · {trial.staff} agents</strong>
          <span>Start {verdict(at)} · end {verdict(trial.to)}</span>
          <Action onClick={()=>{show("all");select(witness);move(Math.floor(subset.indexOf(witness)/size)*size);reveal();}}>
            Show case {witness}</Action>
        </div>:<p>{paths.length?"Showing the complete system until the group is valid.":"Showing every configuration in this comparison."}</p>}
      </div>
      {trial&&<CompletionMap r={r} trial={trial} index={index} verdict={verdict} select={i=>{
        show("all");select(i);move(Math.floor(subset.indexOf(i)/size)*size);
      }}/>}
      <div className="handoff-bracket">
        <Menu label="Filter cases" value={filter} choose={v=>{
          show(v);select(subset.find(i=>v==="all"||checked[i].status===v));move(0);
        }} options={["all","outside","unresolved","meets"].map((v,i)=>({value:v,label:["All","Fail","Unresolved","Pass"][i]}))}/>
        <span>{cases.length?offset+1:0}–{Math.min(cases.length,offset+size)} of {cases.length}</span>
        <div className="cc-flex">
          <Action disabled={!offset} onClick={()=>move(offset-size)}>Back</Action>
          <Action disabled={offset+size>=cases.length} onClick={()=>move(offset+size)}>Next</Action>
        </div>
      </div>
      <div className="handoff-case handoff-header"><span>Case</span><span>Installed</span><span>Reading</span><span>Result</span></div>
      {cases.slice(offset,offset+size).map(i=><SurfaceButton key={i} className="handoff-case" aria-pressed={i===index}
        aria-label={"Case "+i+" · "+verdict(i)} onClick={()=>{inspect(i);reveal();}}>
        <strong>{i}</strong>
        <span className="handoff-mask" aria-hidden="true">
          {plan.factors.map((p,j)=><i key={p} data-on={includes(plan.masks[i],j)} title={p}/>)}
        </span>
        <span>{number(facts[i].value)}</span>
        <span className={checked[i].status==="meets"?"":"cc-warning"}>{verdict(i)}</span>
      </SurfaceButton>)}
      {cases.length===0?<p className="cc-bordered" role="status">No matching cases.</p>:
        <p className="cc-bordered">Each mark represents a setting in path order. Filled marks have the proposed value. Select any case to see which settings changed.</p>}
    </div>
    <aside className="cc-notes handoff-panel" aria-label="Case inspection" ref={panel} tabIndex={-1}>
      <Action className="cc-return" onClick={back}>Back to group</Action>
      <h3>Case {index} · {verdict(index)}</h3>
      {fact.reason&&<p className="cc-warning">{reasons[fact.reason]}</p>}
      <dl>
        <dt>Original step</dt><dd>{number(fact.coarse)} {prettyUnit(r.unit)}</dd>
        <dt>Half step</dt><dd>{number(fact.value)} {prettyUnit(r.unit)}</dd>
        <dt>Drift</dt><dd>{fact.drift===undefined?"–":number(fact.drift*100)+"%"}</dd>
        <dt>Earliest round</dt><dd>{s.reach[index]<0?"Unreachable":s.reach[index]===0?"Start":s.reach[index]}</dd>
      </dl>
      <h3>{installed.length} of {plan.factors.length} changes installed</h3>
      <dl>{installed.map(p=><div className="handoff-member" key={p}>
        <dt>{p}</dt><dd>{number(d.request.spec.changes[p])}</dd></div>)}</dl>
      {!installed.length&&<span>Baseline settings</span>}
      {starts.includes(index)&&index!==at&&<Action onClick={()=>{pick(index);change([]);}}>Start here</Action>}
      <p>A group has to pass in every configuration, including both ends. This local test does not check whether enough later rounds remain to finish the plan.</p>
      {trial&&<dl>
        <dt>Tested</dt><dd>{trial.cases.length}</dd>
        <dt>Failed</dt><dd>{trial.cases.filter(i=>checked[i].status==="outside").length}</dd>
        <dt>Unresolved</dt><dd>{trial.cases.filter(i=>checked[i].status==="unresolved").length}</dd>
      </dl>}
    </aside>
  </div>;
}
