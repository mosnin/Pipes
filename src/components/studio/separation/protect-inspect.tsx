"use client";

import { Select } from "@/components/ui/select";
import {useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Segmented} from "@/components/ui/segmented";
import {Action} from "../../cloud/ui";
import type {ProtectionStudy,PlanInput} from "@/domain/studio/separation/plans";
import {maxControls,maxDuties,type Control} from "@/domain/studio/separation/protect";
import {EditControl,EditRoute} from "./protect-edit";
import {lossPrice,spend,type Target} from "./protect-matrix";

export type Changes={kind:"route"|"control";id?:number;loss?:number};
export type Request=(q:PlanInput,target?:Target)=>void;
const proofs={
  baseline:"The required controls alone meet every tolerance.",
  search:"The search ruled out all cheaper combinations.",
  packing:"The cost matches the lower bound from the recorded losses.",
  unavoidable:"Even all available controls together leave a route exposed.",
  range:"The search stopped early. The minimum cost is unresolved."
};
const causes={work:"Work limit",probes:"Probe limit",branches:"Branch limit",inner:"Unresolved route",evidence:"Loss storage limit"};
const tabs=[{label:"Routes",value:"route" as const},{label:"Controls",value:"control" as const},{label:"Losses",value:"loss" as const}];
type Props={
  x:ProtectionStudy;focus:Target;ranks:number[];choose:(v:Target)=>void;
  draft?:Changes;edit:(value?:Changes)=>void;apply:Request;
  before:boolean;phase:(v:boolean)=>void;point:(v?:number)=>void;
  jump:()=>void;map:()=>void;error:string;inspect?:string;
};
function Limits({x,apply}:{x:ProtectionStudy;apply:Request}){
  const {plan:p,summary:s,options:q}=x;
  return <details>
    <summary>Search · {s.probes} probes · {s.branches} branches</summary>
    <p>{s.surveys} plans checked. Each price assigned to a loss is charged once to every eligible control that touches it.
      No charge total exceeds its control cost.</p>
    {p.status!=="impossible"&&<small>Required cost plus charges gives a floor of {p.packed}. Exploring alternatives may raise it.</small>}
    <div className="cx-fields">
      <label>Probe limit<Select size="sm" value={String(q.probes)}
        onValueChange={choice=>apply({...q,probes:+choice})}
        options={[...new Set([2,16,128,512,2048,8192,q.probes])].sort((a,b)=>a-b)
          .map(n=>({value:String(n),label:String(n)}))} /></label>
      <label>Branches<Select size="sm" value={String(q.branches)}
        onValueChange={choice=>apply({...q,branches:+choice})}
        options={[...new Set([0,4,16,128,512,4096,q.branches])].sort((a,b)=>a-b)
          .map(n=>({value:String(n),label:String(n)}))} /></label>
    </div>
    <p>Up to {s.budget} probes across the full study. A probe checks for a path after a set of failures.</p>
  </details>;
}
function State({x,id,apply,edit}:{x:ProtectionStudy;id:number;apply:Request;edit:Props["edit"]}){
  const {problem:{controls,events},plan,options,used,selected}=x;
  const entry=controls[id];
  if(!entry)return null;
  function set(state:Control["state"]){
    apply({...options,controls:controls.map((o,i)=>i===id?{...o,state}:o)},{kind:"control",id});
  }
  return <>
    <div className="cx-item">
      <strong>{entry.name}</strong>
      <small>{selected.has(id)?"Chosen":"Outside plan"} · Cost {entry.cost} · Charge {used[id]} · {entry.state}</small>
      <small>{entry.events.length} events prevented · {entry.wires.length} wires shielded</small>
      {entry.events.length>0&&<p>{entry.events.slice(0,6).map(k=>events[k].name).join(", ")}
        {entry.events.length>6?" + "+(entry.events.length-6)+" more":""}</p>}
      <p>{plan.obstacles.filter(o=>o.options.includes(id)).length} of {plan.obstacles.length} losses list this control as an option.</p>
    </div>
    <div className="sx-actions">
      <Action onClick={()=>set(entry.state==="required"?"available":"required")}>{entry.state==="required"?"Release":"Require"}</Action>
      <Action onClick={()=>set(entry.state==="excluded"?"available":"excluded")}>{entry.state==="excluded"?"Include":"Exclude"}</Action>
      <Action onClick={()=>edit({kind:"control",id})}>Edit control</Action>
      <Action onClick={()=>apply({...options,controls:controls.filter((_,i)=>i!==id)},{kind:"control",id:0})}>Remove</Action>
    </div>
  </>;
}
function Details({x,focus,choose,apply,edit,phase,before}:Props){
  const {pairs,problem,plan,options}=x;
  const {id,kind}=focus;
  const p=pairs[id],loss=plan.obstacles[id];
  const names=kind==="control"?problem.controls.map(v=>v.name):kind==="route"?pairs.map((v,i)=>
    (i+1)+" · "+v.focus+" → "+v.to):plan.obstacles.map((o,i)=>(i+1)+" · Route "+(o.duty+1)+" · Cost "+o.loss);
  return <>
    {!!names.length&&<Select size="sm" aria-label={"Inspect "+kind} value={String(id)}
      onValueChange={choice=>choose({kind,id:+choice})}
      options={names.map((name,i)=>({value:String(i),label:name}))} />}
    {kind==="route"?<>
      <strong>{p.focus} → {p.to}</strong>
      <div className="sx-row">
        <span>Loss tolerance {p.tolerance}</span>
        <span>{lossPrice(plan.before[id])} → {lossPrice(plan.after[id])}</span>
      </div>
      <div className="sx-actions">
        <Action onClick={()=>edit({kind,id})}>Edit route</Action>
        <Action disabled={pairs.length>=maxDuties} onClick={()=>edit({kind})}>Add route</Action>
        {id>0&&<Action onClick={()=>apply({...options,also:options.also.filter((_,i)=>i+1!==id)},{kind,id:0})}>Remove route</Action>}
      </div>
      <div className="sx-actions">
        <Action aria-pressed={before} onClick={()=>phase(true)}>Before</Action>
        <Action aria-pressed={!before} disabled={!plan.after.length} onClick={()=>phase(false)}>After</Action>
        <small>{(before?plan.before:plan.after)[id]?.verdict}</small>
      </div>
      {(()=>{
        const row=(before?plan.before:plan.after)[id];
        if(!row)return null;
        return <p>{row.survivor.length?"A path survives all modeled failures together.":row.proof==="empty"?
          "The parts are already disconnected.":row.events.length?"Cut events · "+row.events.slice(0,10).map(i=>problem.events[i].name).join(", ")+
            (row.events.length>10?" + "+(row.events.length-10)+" more":""):"No cut or surviving path was established."}</p>;
      })()}
    </>:kind==="control"?<>
      <State {...{x,id,apply,edit}}/>
      {!names.length&&<p>{x.c.summary.eligible>maxControls?"More than 96 events are active. Add a shortlist of controls.":"Add a control or use one change per active event."}</p>}
      <div className="sx-actions">
        <Action disabled={names.length>=maxControls} onClick={()=>edit({kind})}>Add control</Action>
        {options.controls===undefined?<Action onClick={()=>apply({...options,controls:[]},{kind,id:0})}>Start empty</Action>:
          x.c.summary.eligible<=maxControls&&!names.length&&<Action onClick={()=>apply({...options,controls:undefined},{kind,id:0})}>Unit costs</Action>}
      </div>
    </>:!loss?<p>No loss witnesses were found within this search.</p>:<>
      <strong>{pairs[loss.duty].focus} → {pairs[loss.duty].to}</strong>
      <small>Loss cost {loss.loss} · Tolerance {pairs[loss.duty].tolerance} · Charge {plan.charges[id]}</small>
      <p>{loss.events.length?loss.events.map(i=>problem.events[i].name).join(", "):"The original graph has no path."}</p>
      {loss.options.length?<p>At least one of these controls is necessary to address this crossing. Recheck the entire system after a change.</p>:
        <p className="rx-warn">No listed option can keep this route open.</p>}
      {!!loss.crossing.length&&<Action disabled={problem.controls.length>=maxControls}
        onClick={()=>edit({kind:"control",loss:id})}>Add control for loss</Action>}
      <div>{loss.options.map(i=><SurfaceButton key={i} surface="routeCase" onClick={()=>choose({kind:"control",id:i})}>
        <strong>{problem.controls[i].name}</strong>
        <small>Cost {problem.controls[i].cost}{x.selected.has(i)?" · Chosen":""}</small>
      </SurfaceButton>)}</div>
    </>}
  </>;
}
export function PlanInspector(props:Props){
  const {x,choose,edit,apply,draft,focus,ranks,before,point,jump,map,error,inspect}=props;
  const {summary:s,plan:p,options:q,problem,c}=x;
  const [limit,more]=useState(10);
  const chosen=s.protected===s.duties;
  const firstLoss=Math.max(0,p.obstacles.findIndex(o=>o.options.length===0));
  const cancel=()=>edit();
  return <aside className="sx-aside rx-aside" tabIndex={-1} aria-label="Plan inspector">
    <div className="sx-row rx-title">
      <strong>Protection plan</strong>
      <SurfaceButton surface="structureLink" onClick={jump}>Study ↑</SurfaceButton>
    </div>
    <div className="sx-stats">
      <SurfaceButton data-metric="price" onClick={()=>choose({kind:"loss",id:firstLoss})}>
        <small>{p.status==="optimal"?"Min cost":p.status==="bounded"?"Cost range":"Status"}</small>
        <strong data-price={p.status}>{spend(x)}</strong>
      </SurfaceButton>
      <SurfaceButton data-metric="chosen" onClick={()=>choose({kind:"control",id:p.selected[0]??0})}><small>Chosen</small>
        <strong>{chosen?s.chosen+" / "+s.controls:"—"}</strong></SurfaceButton>
      <SurfaceButton data-metric="protected" onClick={()=>choose({kind:"route",id:0})}><small>Protected</small>
        <strong>{chosen?s.protected+" / "+s.duties:"—"}</strong></SurfaceButton>
    </div>
    <Segmented<Target["kind"]> size="sm" label="Plan evidence" options={tabs} value={draft?.kind??focus.kind}
      onValueChange={kind=>choose({kind,id:kind==="loss"?firstLoss:kind==="control"?p.selected[0]??0:0})}/>
    <div className="rx-review">
      <div className="cx-lab">
        {error&&<p role="alert" className="rx-warn">{error}</p>}
        {draft?draft.kind==="route"?<EditRoute x={x} id={draft.id} cancel={cancel} apply={pair=>{
          const id=draft.id??x.pairs.length;
          const also=q.also.slice();
          if(id)also[id-1]=pair;
          apply({...q,tolerance:id?q.tolerance:pair.tolerance,also},{kind:"route",id});
        }}/>:<EditControl x={x} id={draft.id} loss={draft.loss} cancel={cancel} apply={value=>{
          const controls=problem.controls.slice();
          const id=draft.id??controls.length;
          controls[id]=value;
          apply({...q,controls},{kind:"control",id});
        }}/>:<>
          <p className={chosen?"":"rx-warn"}>{proofs[s.proof]} {s.limit&&causes[s.limit]+". "}
            {s.status==="bounded"?"The upper cost is feasible.":s.status==="unknown"?"No plan confirmed. Cost floor "+(s.lower??0)+".":""}</p>
          <Details {...props}/>
          <Limits x={x} apply={apply}/>
          {(inspect||ranks.length>0)&&<div>
            <div className="sx-row"><strong>{inspect??(focus.kind==="loss"?"Crossing":focus.kind==="control"?"Targeted wires":
              (before?p.before:p.after)[focus.id]?.survivor.length?"Surviving path":"Cut wires")} · {ranks.length}</strong>
              <SurfaceButton surface="structureText" onClick={map}>Show map</SurfaceButton></div>
            {ranks.slice(0,limit).map(rank=>{
              const {wire}=c.r.byRank.get(rank)!;
              return <SurfaceButton key={rank} surface="routeCase" onMouseEnter={()=>point(rank)} onMouseLeave={()=>point()}
                onFocus={()=>point(rank)} onBlur={()=>point()} onClick={map}>
                <small>{rank} · {wire.kind}{x.shielded.has(rank)?" · shielded":""}{c.r.omit.has(rank)?" · omitted":""}</small>
                <strong>{wire.source} → {wire.target}</strong>
              </SurfaceButton>;
            })}
            {limit<ranks.length&&<Action onClick={()=>more(limit+32)}>More wires</Action>}
          </div>}
        </>}
      </div>
    </div>
    <small className="rx-scope">{c.r.view.root.path||"Full assembly"} · {c.r.index.direction} · {s.mode} · {c.r.omit.size} omitted. Structural model only.</small>
  </aside>;
}
