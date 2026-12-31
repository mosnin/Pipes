"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { openTurns, type Option } from "@/domain/studio/schedules/authority";
import { dispatch, type Dispatch, type Target } from "@/domain/studio/schedules/dispatch";
import { dispatchProof } from "@/domain/studio/schedules/dispatch-proof";
import { dispatchBook } from "@/domain/studio/schedules/component";
import type { Study } from "@/domain/studio/study";
import { message, useStudio } from "./context";
import { Menu, saveFile } from "./controls";
import { DispatchWalk, label } from "./dispatch-walk";
import { DispatchRehearsal } from "./dispatch-rehearsal";
import { TurnHandoff } from "./turn-handoff";
import "./dispatch.css";

const ReportingPanel = dynamic(() => import("./reporting").then(m => m.ReportingPanel), {
  loading: () => <div className="st-block" role="status">Checking report histories…</div>
});

const list=(turns:number[])=>turns.join(", ")||"None";
const toggle=(v:number[],k:number)=>v.includes(k)?v.filter(x=>x!==k):[...v,k].sort((a,b)=>a-b);

function Assignments({d,choose,reserve,reporting}:{d:Dispatch;reporting:boolean;choose:(p?:number[])=>void;reserve:(p:number[])=>void}) {
  const {control,outside,plan}=d,free=openTurns(d.game);
  const visible=plan.frontier.length?plan.frontier:plan.ceiling;
  const best=plan.recommended;
  function option(t:Option) {
    return <SurfaceButton key={list(t.turns)} aria-pressed={list(control)===list(t.turns)}
      aria-label={"Control "+list(t.turns)+" · "+t.kept+" retained"} onClick={()=>choose(t.turns)}>
      <span>{list(t.turns)}</span><span>{t.kept||t.possible+" ?"}</span>
    </SurfaceButton>;
  }
  return <>
    <div className="st-block st-list">
      <div className="st-strip"><h3>Turn ownership</h3>{!reporting && <Action onClick={()=>choose()}>Find minimum</Action>}</div>
      <p>{reporting ? "On an outside turn, accept any stream. A dispatcher can use only reports already received." :
        "Keep a turn outside to accept any stream. Give it to the dispatcher to restrict choices after seeing earlier turns."}</p>
      {!!d.game.fixed.length && <small>Fixed start · {label(d.game.fixed)}</small>}
      {free.length>0?<div className="dp-table">
        {free.map(k=>{
          const locked=outside.includes(k),on=control.includes(k);
          return <div key={k}>
            <span>Turn {k}</span>
            <SurfaceButton disabled={locked} aria-label={"Dispatcher on turn "+k} aria-pressed={on}
              onClick={()=>choose(toggle(control,k))}>{on?"Dispatcher":"Outside"}</SurfaceButton>
            <SurfaceButton aria-label={"Reserve turn "+k+" for outside requests"} aria-pressed={locked}
              onClick={()=>reserve(toggle(outside,k))}>{locked?"Reserved":"Reserve"}</SurfaceButton>
          </div>;
        })}
      </div>:<small>The entire order is fixed. Vary at least one turn to design a policy.</small>}
      {!!free.length && <small>Reserve a turn to keep it outside during the next search.</small>}
    </div>
    {!reporting && <div className="st-block st-list">
      <div className="st-strip"><h3>Tradeoffs</h3><span>{plan.options.length} assignments</span></div>
      {visible.length>0?<div className="dp-trade">
        <div><span>Controlled turns</span><span>Orders kept</span></div>
        {visible.map(option)}
      </div>:<p>No assignment covers these outside turns.</p>}
      <small>{best.kept?"The minimum keeps "+best.kept+" orders with "+best.turns.length+" controlled turns.":
        best.possible?"A question mark counts what could work if unresolved cases pass.":"Change the assignments or revise the system."}</small>
      {plan.optimistic!==undefined && plan.minimum!==undefined && plan.optimistic<plan.minimum &&
        <p className="sg-alert">More measurements could lower the minimum to {plan.optimistic}.</p>}
    </div>}
  </>;
}

export function DispatchPanel({data,order,direct=false}:{data:Study;order:(index:number)=>void;direct?:boolean}) {
  const {a,update,record,notify}=useStudio();
  const [target,focus]=useState<Target>(direct && data.candidates.length > 1 ? "both" : data.selected);
  const [outside,reserve]=useState<number[]>([]);
  const [control,choose]=useState<number[]>();
  const [path,go]=useState<number[]>([]);
  const spec = data.spec.schedules!;
  const startWithReports = direct && spec.slots > spec.prefix.length;
  const [reporting, showReports] = useState(startWithReports);
  const [visited, visit] = useState(startWithReports);
  const d=useMemo(()=>dispatch(data,target,{control,outside}),[data,target,control,outside]);
  const {root,game,machine}=d;
  const passed=game.outcomes.filter(k=>k==="pass").length;
  const unknown=game.outcomes.filter(k=>k==="unknown").length;
  const study=record?.study===data?record.id:undefined;
  function create(open:boolean) {
    try {
      const book=dispatchBook(d,a.book.time,study);
      if(open)update(()=>book,"Opened a separate turn policy. Review the state transitions before saving.","States","");
      else saveFile("turn-policy.json",JSON.stringify(book,null,2));
    } catch(error) {notify(message(error),true);}
  }
  return <div className="dp">
    <aside>
      {data.candidates.length>1 && <div className="st-block">
        <Menu label="Design" value={String(target)} options={[
          {value:"1",label:"Candidate"},{value:"0",label:"Reference"},{value:"both",label:"Both designs"}
        ]} choose={v=>{focus(v==="both"?"both":Number(v));choose(undefined);go([]);}}/>
      </div>}
      <Assignments d={d} reporting={reporting} choose={value=>{choose(value);go([]);}}
        reserve={value=>{reserve(value);choose(undefined);go([]);}}/>
    </aside>
    <div className="dp-status">
      {game.slots > game.fixed.length && <nav className="st-segments" aria-label="Dispatch analysis">
        <SurfaceButton aria-pressed={!reporting} onClick={() => showReports(false)}>Policy map</SurfaceButton>
        <SurfaceButton aria-pressed={reporting} onClick={() => { visit(true); showReports(true); }}>Reporting delay</SurfaceButton>
      </nav>}
      {!reporting && <div className="st-block st-list">
        <div className="st-strip">
          <h3 data-ok={!!root.kept}>{root.kept?"Policy found":root.possible?"Needs evidence":"No viable policy"}</h3>
          <span>{d.paired?"Two resolutions":"Single step"} · {d.verified?"State checks passed":"Review source state checks"}</span>
        </div>
        <div className="dp-facts" role="status">
          <span>Orders passing<strong>{passed} / {game.outcomes.length}</strong></span>
          <span>Orders retained<strong>{passed?root.kept+" / "+passed:"None"}</strong></span>
          <span>Controlled turns<strong>{game.slots===game.fixed.length?"Fixed":d.control.length+" / "+(game.slots-game.fixed.length)}</strong></span>
          <span>Minimum needed<strong>{d.plan.minimum??(d.plan.optimistic!==undefined?"Unresolved":"Infeasible")}</strong></span>
        </div>
        <p>{game.slots===game.fixed.length?"The order was fixed before this test.":root.kept?passed===root.kept?"Every passing order remains available.":(passed-root.kept)+" passing orders depend on choices this dispatcher cannot guarantee.":
          root.possible?"A viable response depends on uncertain tests.":"No strategy can cover the remaining choices."}</p>
        {!!unknown && <small>{unknown} uncertain · at most {root.possible} viable if all uncertainties resolve favorably.</small>}
        {!!d.exposure && <small>{d.exposure} orders repeated design requirements.</small>}
      </div>}
    </div>
    {visited && <section hidden={!reporting}>
      <ReportingPanel d={d} study={study} choose={v => { choose(v); go([]); }} order={order}/>
    </section>}
    <section hidden={reporting}>
      <DispatchWalk d={d} path={path} go={go} order={order}/>
      {machine && d.ids.length===1 && <TurnHandoff d={d} data={data} key={JSON.stringify([d.ids,d.control,study])}/>}
      {machine && root.owner && (d.ids.length===1 ?
        <DispatchRehearsal data={data} study={study} d={d} key={JSON.stringify([d.ids,d.outside,d.control])}/> :
        <div className="st-block"><p>Choose a single design to test the policy inside its parent.</p></div>)}
      <div className="st-block st-list">
        <h3>{machine && root.owner?"Verify or reuse":"Check the decision"}</h3>
        <p>Lean verifies the minimum, counts and admitted orders for this outcome table. The table contains test results and turn assignments.</p>
        {machine && root.owner && <p>The draft is a separate state machine for the remaining turns. Recheck it in the receiving system.</p>}
        <div className="st-actions">
          <Action onClick={()=>saveFile("Dispatch.lean",dispatchProof(d),"text/plain")}>Lean proof</Action>
          {machine && root.owner && <><Action onClick={()=>create(false)}>Policy JSON</Action>
          <Action onClick={()=>create(true)} primary>Open policy draft</Action></>}
        </div>
      </div>
    </section>
  </div>;
}
