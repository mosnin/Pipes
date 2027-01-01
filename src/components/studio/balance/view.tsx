"use client";

import { useMemo, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { Select } from "@/components/ui/select";
import { SurfaceButton } from "@/components/ui/button";
import { audit, type Audit } from "@/domain/studio/boundary/audit";
import { accounts, choose, covers } from "@/domain/studio/boundary/catalog";
import type { Band } from "@/domain/studio/boundary/bands";
import { treeDelta } from "@/domain/studio/boundary/record";
import { evaluate, prettyUnit } from "@/domain/studio/evaluate";
import { message, useStudio } from "../context";
import { toggleList } from "../controls";
import { Origins } from "../origins/view";
import { BalanceDiagram, HistoryChart, precise, signed } from "./diagram";
import { Stores, Transfers, Discrepancy, type Target } from "./ledger";
import { Diagnostics, SystemTree, TimeEntry, RecordTools } from "./balance-controls";
import "./balance.css";

const views=["Diagram","Stores","Transfers","Origins"] as const;
type View=typeof views[number];
const empty:string[]=[];
function Overview({b}:{b:Audit}){
  const t=b.totals;
  return <div className="sb-metrics" role="group" aria-label="Balance totals">
    {[["Change",t.delta],["Stock",t.visible],["In transit",t.transit],["Received",t.in],["Sent",t.out],
      ["Direct",t.adjustment]].map(([label,value],i)=><div key={label} title={String(value)}>
        <small>{label}</small><b>{(i===3||i===4?precise:signed)(Number(value))}</b>
    </div>)}
  </div>;
}
export function Balance({origins=false}:{origins?:boolean}){
  const {a,scope,exercise,enter,change}=useStudio();
  const [group,setGroup]=useState({at:"",members:empty});
  const [anchor,setAnchor]=useState("");
  const [view,show]=useState<View>(origins?"Origins":"Diagram");
  const [target,focus]=useState<Target>();
  const [first,start]=useState(0),[until,stop]=useState<number>();
  const [drawer,toggle]=useState(false);
  const also=scope.path===group.at?group.members:empty;
  const state=useMemo(()=>{
    try{
      const sets=accounts(a);
      if(!sets.length)return {issue:"No stocks found. A balance needs a stock and a quantity to track."};
      const {run}=evaluate(a,{},false,"trace",exercise||undefined);
      return {run,sets};
    }catch(error){return {issue:message(error)};}
  },[a,exercise]);
  const finish=(state.run?.times.length??1)-1;
  const last=until??finish;
  const analysis=useMemo(()=>{
    if(!state.run)return {issue:state.issue};
    try{
      const path=scope.path;
      const options=state.sets.filter(s=>covers(s,path));
      if(!options.length)return {issue:"No inventory at this level. Open a parent system to see material crossings."};
      const key=options.find(s=>s.anchor===anchor)?.anchor;
      const q=choose(a,path,key,also,options);
      const b=audit(state.run,q,path,first,last,also);
      return {b,options,q,delta:treeDelta(state.run,q,first,last)};
    }catch(error){return {issue:message(error)};}
  },[state,scope.path,a,anchor,also,first,last]);
  function navigate(path:string,members:string[]=[]){
    setGroup({at:path,members});
    focus(undefined);
    if(path!==scope.path)enter(path,origins?"Origins":"Balance");
    if(!members.length)toggle(false);
  }
  if(!state.run||!analysis.b)return <section className="sb-empty-state">
    <h2>Material balance</h2><p>{analysis.issue}</p>
    <div className="sb-actions">{scope.path&&<Action onClick={()=>navigate("")}>Whole system</Action>}
      <Action onClick={()=>change("Map")}>Open map</Action>
      <Action onClick={()=>change("Sharing")}>Shared stocks</Action>
      {!state.sets?.length&&<Action onClick={()=>change("Library")}>Browse example systems</Action>}
    </div>
  </section>;
  const {b,options,delta,q}=analysis;
  const unit=prettyUnit(b.unit)||"unitless";
  const timeUnit=a.book.time.unit;
  const times=state.run.times;
  const key=JSON.stringify([b.anchor,b.scope,b.also,b.first,b.last,exercise]);
  function select(view:View,target?:Target){show(view);focus(target);}
  function open(v:Band){
    const transfers=!!v.flow||v.tone==="more";
    select(transfers?"Transfers":"Stores",{flow:v.flow,stage:v.stage,kind:v.tone});
  }
  function edge(which:"first"|"last",i:number){
    if(which==="first")start(i);else stop(i);
  }
  return <section className="sb" aria-label="Material balance" data-drawer={drawer}>
    <div className="sb-work">
      <div className="sb-toolbar">
        <div className="sb-select">
          <h2>Balance</h2>
          <SurfaceButton surface="balanceLink" onClick={()=>change("Sharing")}>Shared stocks</SurfaceButton>
          {options.length===1?<span title={q.anchor}>{unit}</span>:
            <Select aria-label="Quantity to balance" variant="quiet" size="sm" value={q.anchor}
              options={options.map(s=>({value:s.anchor,label:(prettyUnit(s.unit)||"unitless")+" · "+s.anchor}))}
              onValueChange={(v)=>{setAnchor(v);setGroup({at:scope.path,members:empty});focus(undefined);}}/>}
        </div>
        <span className="grow"/>
        <div className="sb-line sb-times">
          <TimeEntry label="Start" times={times} i={first} lo={0} hi={last-1} edit={start}/>
          <TimeEntry label="End" times={times} i={last} lo={first+1} hi={finish} edit={stop}/>
          <span>{timeUnit}</span>
          <SurfaceButton surface="balanceLink" disabled={first===0&&last===finish}
            onClick={()=>{start(0);stop(undefined);}}>Full run</SurfaceButton>
        </div>
        <Action className="sb-toggle" aria-expanded={drawer} onClick={()=>toggle(!drawer)}>{drawer?"Back to balance":"Systems & files"}</Action>
      </div>
      {also.length>0&&<div className="sb-summary">
        <b>{also.length+1} systems</b> <span>{[b.scope,...also].join(" + ")}</span>
        <SurfaceButton surface="balanceLink" onClick={()=>navigate(b.scope)}>Clear</SurfaceButton>
      </div>}
      <div className="sb-primary">
        <div className="sb-line sb-view">
          {toggleList(views,view,v=>select(v),"Balance views")}
          <span className="grow"/>
          <span className="sb-flag" data-alert={!b.totals.consistent}>{b.totals.consistent?"Reconciled":"Gap detected"}</span>
        </div>
        {view==="Origins"?<Origins key={key} b={b} account={q} run={state.run}/>:<>
        <Overview b={b}/>
        <Discrepancy b={b}/>
        {view==="Diagram"?<>
          <BalanceDiagram b={b} open={open}/>
          <div className="sb-line sb-caption">
            <span>{b.steps.toLocaleString("en-US")} steps · {b.entries.length} stores · {b.links} flows</span>
            <span className="grow"/>
            <span title={String(b.totals.peak)}>Peak gap {precise(b.totals.peak)}</span>
          </div>
        </>:view==="Stores"?<Stores key={key} b={b} target={target}/>:<Transfers key={key} b={b} target={target}/>}
        <HistoryChart b={b} unit={timeUnit} setEdge={edge}/>
        </>}
      </div>
    </div>
    <aside aria-label="Balance inspector" className="sb-aside">
      <SystemTree b={b} delta={delta} choose={navigate}/>
      <Diagnostics b={b}/>
      <RecordTools key={key} b={b}/>
    </aside>
  </section>;
}
