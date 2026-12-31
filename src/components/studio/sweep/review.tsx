"use client";
import {useState} from "react";
import {Input} from "@/components/ui/input";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "@/components/cloud/ui";
import type {Plan} from "@/domain/studio/sweep/plan";
import {byOrder,type Point,type Result} from "@/domain/studio/sweep/reduce";
import {readings,reviewRank,type Review} from "@/domain/studio/sweep/review";
import {Menu,toggleList} from "../controls";
import {message,number,useStudio} from "../context";
import {stage,type Placement,type Snapshot,type Space} from "./space";

function Rerun({plan,point}:{plan:Plan;point:Point}){
  const {a}=useStudio();
  const [data,receive]=useState<Review>();
  const [error,warn]=useState("");
  const [busy,wait]=useState(false);
  const [index,set]=useState(0);
  const r=data&&readings(a,data,index);
  async function run(){
    wait(true);warn("");
    try{receive(await reviewRank(a,plan,point));}catch(e){warn(message(e));}finally{wait(false);}
  }
  if(!r)return <><Action disabled={busy} onClick={run}>{busy?"Replaying…":"Replay rank"}</Action>
    {error&&<p role="alert">{error}</p>}
    <small>Recheck screening readings at both time steps. This uses no reserved conditions.</small></>;
  const conditions=plan.request.study.design;
  return <div className="sw-review st-list">
    <div className="st-strip">
      <h3>Replay matched</h3>
      <span className="sw-outcome" data-pass={r.stable}>{r.stable?"Time steps agree":"Check time steps"}</span>
    </div>
    <Menu label="Condition" value={String(index)} choose={v=>set(Number(v))}
      options={conditions.map((v,i)=>({value:String(i),label:(i+1)+" · "+(Object.entries(v).map(([k,x])=>k+" "+x).join(", ")||"Base")}))}/>
    {r.invalid?<p role="alert">Simulation failed for this condition.</p>:<>
      <div className="sw-reading"><small>Measurement</small><small>Step</small><small>Half</small></div>
      {r.cells.map(({label,low,high,failed,coarse,fine},i)=><div key={i} className="sw-reading" data-failed={failed}>
        <div>{label}<small>{low!==undefined&&"≥ "+number(low)} {high!==undefined&&"≤ "+number(high)}</small></div>
        <span>{number(coarse)}</span><span>{number(fine)}</span>
      </div>)}
      {!r.complete&&<small>Check failed measurements and any timing, event or resource limits.</small>}
    </>}
  </div>;
}

export function Detail({p,live,space,plan,run}:{p:Placement;live:Snapshot;space:Space;plan:Plan;run?:(part:number)=>void}){
  const point=live.checked.get(p.rank);
  return <div className="st-block st-list sw-detail">
    <div className="st-strip">
      <h3>Rank {p.rank}</h3>
    </div>
    <div className="st-result">
      <small>Screening</small>
      <span className="sw-outcome" data-pass={point?.passed}>{stage(p,live)}</span>
    </div>
    {p.choices.map((value,i)=><div key={i} className="st-result">
      <small>{space.dims[i].label}</small><span>{space.dims[i].values[value]}</span></div>)}
    <div className="st-result"><small>Added cost</small><span>{number(p.cost)}</span></div>
    <div className="st-result"><small>Group</small><span>{p.rank==="0"?"Every group":p.part+1}</span></div>
    {point&&<>
      {point.value!==undefined&&<div className="st-result"><small>Worst objective</small><span>{number(point.value)}</span></div>}
      {point.risk!==undefined&&<div className="st-result"><small>Failure probability</small><span>{number(point.risk)}</span></div>}
      <div className="st-result"><small>Breaches · Disagreements</small><span>{point.order[4]} · {point.disagreements}</span></div>
      <Rerun plan={plan} point={point} key={point.trace}/>
    </>}
    {run&&p.part>=0&&!live.completed.has(p.part)&&!live.active.has(p.part)&&
      <Action onClick={()=>run(p.part)}>Screen group {p.part+1}</Action>}
  </div>;
}

const tabs=["Rankings","Passed","Frontier","Shortlist"] as const;
export function Ranking({result,pick,selected}:{result:Result;pick:(v:string)=>void;selected:string}){
  const [view,tab]=useState<typeof tabs[number]>("Rankings");
  const [offset,move]=useState(0);
  const [find,query]=useState("");
  const ids=new Set(view==="Frontier"?result.frontier:result.shortlist);
  const rows=result.rows.filter(row=>(!find||row.rank===find)&&(
    view==="Rankings"||(view==="Passed"?row.passed:ids.has(row.rank)))).sort(byOrder);
  const per=10;
  return <div className="st-block st-list sw-ranking">
    <div className="st-strip"><h3>{result.passing} passed · {result.invalid} invalid</h3>
      <label>Find rank <Input density="compact" inputMode="numeric" aria-label="Find rank" placeholder="Rank" value={find} maxLength={72}
        onChange={e=>{query(e.target.value.trim());move(0);}}/></label>
    </div>
    {toggleList(tabs,view,v=>{tab(v);move(0);query("");},"Rank filters")}
    <div className="sw-columns">
      <small>Rank</small><small>Cost</small><small>Objective</small><small>Changes</small><small>Screening</small>
    </div>
    {rows.slice(offset,offset+per).map(row=><SurfaceButton key={row.rank} surface="studioSweepRow"
      type="button" aria-pressed={row.rank===selected} aria-label={"Inspect rank "+row.rank} onClick={()=>pick(row.rank)}>
      <span>{row.rank}{row.rank===result.best.rank?" ◆":""}</span><span>{number(row.cost)}</span>
      <span>{number(row.value)}</span><span>{row.changes}</span>
      <span className="sw-outcome" data-pass={row.passed}>{row.passed?"Passed":row.invalid?"Invalid":row.disagreements?"Unstable":"Failed"}</span>
    </SurfaceButton>)}
    {!rows.length&&<p>No matching designs.</p>}
    {rows.length>per&&<div className="st-strip sw-pages">
      <small>{offset+1}–{Math.min(rows.length,offset+per)} of {rows.length}</small>
      <div className="st-actions">
        <Action disabled={!offset} onClick={()=>move(offset-per)}>Previous</Action>
        <Action disabled={offset+per>=rows.length} onClick={()=>move(offset+per)}>Next</Action>
      </div>
    </div>}
    <small>{view==="Frontier"?"Among passing designs, improving one of cost, risk and objective requires a trade-off. Equivalent results appear once.":view==="Shortlist"?"The shortlist includes the installed design, the winner and a bounded comparison set.":"Screening results only. Reserved cases never determine rank."}</small>
  </div>;
}
