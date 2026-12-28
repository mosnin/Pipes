"use client";

import { useMemo, useRef, useState } from "react";
import { useCloud } from "@/components/cloud/data";
import type { RepairModel } from "@/domain/studio/repairs/model";
import { Repairs } from "./repairs/view";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { releaseId } from "@/domain/studio/release";
import { applyMitigations } from "@/domain/studio/failure/editor";
import { analyzeFailure, type Portfolio, type RiskOptions } from "@/domain/studio/failure/risk";
import { message, useStudio } from "./context";
import { Head, Menu, saveFile, toggleList } from "./controls";
import { CheckTabs } from "./checks";
import { FaultGraph, chance } from "./fault-graph";
import { FailureEditor } from "./failure-editor";
import { Inspector, Importance, CutSets, Pricing, type Assumption } from "./failure-panel";
import "./reliability.css";

const modes=["Fault tree","Failure sets","Importance","Safeguards","Repairs"] as const;
type Mode=typeof modes[number];
function ChooseScope() {
  const { a,scope,enter }=useStudio();
  return <Menu label="System boundary" value={scope.path||"/"} choose={v=>enter(v==="/"?"":v,"Reliability")}
    options={[...a.scopes.values()].map(s=>({value:s.path||"/",label:s.name+(s.path?" · "+s.path:"")}))}/>;
}

export function Reliability() {
  const {a,scope}=useStudio();
  const [editing,edit]=useState(false);
  const key=useMemo(()=>JSON.stringify([scope.path,a.book.definitions.map(d=>d.faults)]),[scope,a]);
  return <div className="st-scroll rf-reliability">
    <CheckTabs/>
    {editing?<FailureEditor key={key} close={()=>edit(false)} />:
    <Boundary key={key} start={()=>edit(true)}/>}
  </div>;
}

function Boundary({start}:{start:()=>void}) {
  const { a,scope,enter,notify,update }=useStudio();
  const {params}=useCloud();
  const [mode,change]=useState<Mode>(()=>params.get("panel")==="repairs"?"Repairs":"Fault tree");
  const [previous,keep]=useState<RepairModel>();
  const [offset,page]=useState(0);
  const [selected,select]=useState("");
  const [budget,amount]=useState("9");
  const [assumptions,set]=useState(new Map<string,Assumption>());
  const inspector=useRef<HTMLDivElement>(null);
  const graph=useRef<HTMLDivElement>(null);
  const def=scope.definition.faults;
  const options=useMemo(()=>{
    const keys=(state:Assumption)=>[...assumptions].filter(([,v])=>v===state).map(([k])=>k);
    const input:RiskOptions={failed:keys("Failed"),working:keys("Working"),mitigated:keys("Mitigated"),offset,limit:12};
    if(mode==="Safeguards" && /^\d+$/.test(budget) && Number(budget)<=1e9) input.budget=Number(budget);
    return input;
  },[assumptions,budget,mode,offset]);
  const result=useMemo(()=>{
    if(!def||mode==="Repairs") return {};
    try {return {r:analyzeFailure(a,scope.path,options)};}
    catch(e) {return {error:message(e)};}
  },[a,def,scope.path,options,mode]);
  function reset() {set(new Map());select("");page(0);}
  const r=result.r;
  if(def&&mode==="Repairs")return <>
    <div className="frr-selector">
      {toggleList(modes,mode,change,"Failure analysis")}
      <ChooseScope/>
    </div>
    <Repairs previous={previous} keep={keep}/>
  </>;
  if(!r) return <>
    {def&&toggleList(modes,mode,change,"Failure analysis")}
    <Head title={scope.name+" · Reliability"} detail={result.error??"Define a failure outcome and the causes that can trigger it. Start with a single event or combine outputs from child systems."}>
      <Action primary onClick={start}>{def?"Edit failure model":"Define failure model"}</Action>
      {!!assumptions.size && <Action onClick={reset}>Reset assumptions</Action>}
    </Head>
    <div className="st-two">
      <div className="st-block st-list">
        <h3>Subsystems</h3>
        {[...scope.children.values()].map(c=><SurfaceButton key={c.path} surface="studioFailureRow" onClick={()=>enter(c.path,"Reliability")}>
          <span>{c.name}</span><small>{c.definition.faults?"Inspect model":"Set up"}</small>
        </SurfaceButton>)}
        {!scope.children.size && <p>This component has no children. You can define local causes, including explicit shared causes.</p>}
      </div>
      <div className="st-block st-list"><ChooseScope/><p>Matching shared keys represent one event across this book. Every other basic cause is assumed independent.</p></div>
    </div>
  </>;
  const active=r.tree.find(n=>n.id===selected)??r.tree.at(-1)!;
  const trigger=(newState:Map<string,Assumption>)=>{set(newState);page(0);};
  function assume(key:string,state:Assumption) {
    const next=new Map(assumptions);
    if(state==="As modeled") next.delete(key); else next.set(key,state);
    trigger(next);
  }
  function pick(id:string) {
    select(id);
    window.requestAnimationFrame(()=>{
      const panel=inspector.current;
      const main=panel?.previousElementSibling;
      if(panel && main && panel.getBoundingClientRect().top>=main.getBoundingClientRect().bottom-1) {
        panel.scrollIntoView({block:"start"});
      }
    });
  }
  function load(keys:string[],state:Assumption) {
    const next=new Map(assumptions);
    for(const k of keys) next.set(k,state);
    trigger(next);select("");change("Fault tree");
    window.requestAnimationFrame(()=>graph.current?.scrollIntoView({block:"start"}));
  }
  const actions=options.mitigated??[];
  const shared=r.causes.filter(c=>c.uses.length>1).length;
  function apply() {
    if(update(()=>applyMitigations(a,scope.path,actions),"Safeguard assumptions applied to the draft. Undo restores the prior model.","Reliability",scope.path))
      reset();
  }
  async function download() {
    try {
      const report={format:"fabric1.reliability.v1",revision:await releaseId(a.book),assumptions:options,analysis:r};
      saveFile("fabric1-reliability.json",JSON.stringify(report,null,2));
      notify("Downloaded a report with names, assumptions and this page of failure sets.");
    } catch(error) { notify(message(error),true); }
  }
  return <>
    <Head title={"Reliability · "+scope.name} detail={r.basis}>
      <Action onClick={download}>Export report</Action>
      <Action onClick={start}>Edit failure model</Action>
    </Head>
    <div className="rf-facts" ref={graph}>
      <div><small>Failure probability</small><strong data-alert={r.meets===false}>{chance(r.risk)}</strong></div>
      <div><small>{assumptions.size?"Baseline":"Target ceiling"}</small><strong>{assumptions.size?chance(r.baseline):r.limit===undefined?"None":chance(r.limit)}</strong></div>
      <div><small>Minimal sets</small><strong>{r.cuts.total}</strong></div>
      <div><small>Single points</small><strong>{r.cuts.sizes.find(x=>x.size===1)?.count??0}</strong></div>
    </div>
    {!!assumptions.size && <div className="rf-notice" role="status">
      <span>{assumptions.size} {assumptions.size===1?"change":"changes"} · {r.spent} cost units · {r.meets===undefined?"No ceiling":r.meets?"Within target":"Over target"}</span>
      <div className="st-actions"><Action onClick={reset}>Reset assumptions</Action>
        {!!actions.length && <Action primary onClick={apply}>Apply safeguards as draft</Action>}
      </div>
    </div>}
    <div className="st-two rf-grid">
      <div>
        {toggleList(modes,mode,change,"Failure analysis")}
        {mode==="Fault tree" && <FaultGraph data={r} selected={active.id} pick={pick}/>}
        {mode==="Failure sets" && <CutSets r={r} offset={offset} setOffset={page} load={keys=>load(keys,"Failed")}/>}
        {mode==="Importance" && <Importance r={r} pick={pick}/>}
        {mode==="Safeguards" && <Pricing r={r} budget={budget} amount={amount} preview={(plan:Portfolio)=>load(plan.keys,"Mitigated")}/>}
        <div className="rf-foot">
          <span>{r.causes.length} causes · {r.facts.included.length} systems · {r.facts.vertices} decisions</span>
          <span>{shared} shared {shared===1?"cause":"causes"}</span>
        </div>
      </div>
      <div className="st-block st-list" ref={inspector}>
        <Action className="rf-back" onClick={()=>graph.current?.scrollIntoView({block:"start"})}>Back to analysis</Action>
        <Inspector r={r} active={active} pick={pick} assume={assume} assumptions={assumptions}/>
        {assumptions.size>0 && <div className="st-list">
          <h3>Current assumptions</h3>
          {[...assumptions].map(([k,v])=><SurfaceButton key={k} surface="studioFailureRow" onClick={()=>assume(k,"As modeled")}>
            <span>{k}<small>{v}</small></span><span>Remove</span>
          </SurfaceButton>)}
          {!!actions.length && <small>Only safeguard assumptions carry into the draft. A shared change affects every use.</small>}
        </div>}
        <ChooseScope/>
        <details open={!!r.facts.omitted.length || !!r.facts.dormant.length}>
          <summary>Coverage · {r.facts.included.length} systems</summary>
          {r.facts.omitted.map(path=><SurfaceButton key={path} surface="studioFailureRow" onClick={()=>enter(path,"Reliability")}>
            <span>{path}<small>Branch outside the outcome</small></span>
          </SurfaceButton>)}
          {r.facts.dormant.map(id=><p key={id}>{id} · Unused</p>)}
          <p>Only declared causes count. The calculation assumes independent basic causes except where a key is shared. It excludes durations and repairs.</p>
        </details>
        <small>Estimates for a single demand depend on the supplied probabilities. They are separate from measured uptime.</small>
      </div>
    </div>
  </>;
}
