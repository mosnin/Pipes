"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {ranking} from "@/domain/studio/repairs/advice";
import type {Study} from "@/domain/studio/repairs/forecast";
import {Field} from "../controls";
import {amount,pct,time} from "./plot";

export function States({r,step,chooseStep,state,select}:{
  r:Study;step:number;chooseStep:(t:number)=>void;state:number;select:(s:number)=>void;
}){
  const x=r.index,read=ranking(r,state,step);
  const n=x.model.reviews;
  const [number,enter]=useState("");
  const likely=Array.from(r.primary.populations[step],(mass,i)=>({mass,i}))
    .filter(v=>v.mass>0).sort((a,b)=>b.mass-a.mass||a.i-b.i);
  const picked=x.policies.find(v=>v.id===read.choice.rule)!;
  const names=new Map(x.groups.map(g=>[g.id,g.name]));
  const count=x.counts[state],teams=read.choice.teams;
  const held=x.failed[state]-teams.reduce((a,b)=>a+b);
  const staff=teams.flatMap((t,i)=>t?[x.groups[i].name+(t>1?" × "+t:"")]:[]);
  const change=(i:number)=>{select(i);enter("");};
  const value=Number(number),valid=/^\d+$/.test(number)&&Number.isInteger(value)&&value>=0&&value<x.states;
  const same=read.options.every(v=>v.extraMinutes<=r.resolution);
  const order=read.options.map((o,i)=>({...o,i})).sort((a,b)=>a.minutes-b.minutes||a.i-b.i);
  return <>
    <div className="frr-line frr-padded">
      <div>
        <h3>Review {step+1} of {n} · {time(step*x.dt)}</h3>
        <p>Complete fault counts at this inspection. Select a change to compare a neighboring state.</p>
      </div>
      <div className="st-actions">
        <Action disabled={step===0} onClick={()=>chooseStep(step-1)}>Earlier</Action>
        <Action disabled={step===n-1} onClick={()=>chooseStep(step+1)}>Later</Action>
        <Action onClick={()=>change(x.initial)}>Initial counts</Action>
      </div>
    </div>
    <div className="frr-two">
      <section className="frr-pane" aria-label="State transitions" data-state={state} data-review={step}>
        <div className="frr-line"><h3>State {state} · {read.down?"Down":"Available"}</h3>
          <span data-probability={read.mass}>{pct(read.mass)} at review</span></div>
        <div className="frr-mobile" aria-live="polite">{picked.name} · {staff.join(", ")||"No repairs needed"} · {amount(read.choice.minutes)} min expected down</div>
        <div className="frr-neighbors">
          <div className="frr-state-key"><span>Group</span><span>Repair</span><span>Failed</span><span>Failure</span></div>
          {x.groups.map((g,i)=>{
            const f=count[i],size=x.sizes[i];
            const inc=(size-f)*g.failPerHour,dec=teams[i]*g.repairPerHour;
            function move(repair:boolean){
              const rate=repair?dec:inc;
              const dest=state+(repair?-1:1)*x.steps[i],possible=repair?f>0:f<size;
              if(!possible)return <span className="frr-na">–</span>;
              return <SurfaceButton className="frr-link" data-rate={rate} data-destination={dest}
                aria-label={(repair?"Repair ":"Fail ")+g.name} onClick={()=>change(dest)}>
                <strong>{repair?"−1":"+1"}</strong>
                <small>{rate?amount(rate,3)+"/h":repair?"Queued":"No rate"}</small>
              </SurfaceButton>;
            }
            return <div key={g.id}>
              <span>{g.name}<small>{teams[i]?teams[i]+" assigned":f?"Waiting":"Ready"}</small></span>
              {move(true)}
              <span className="frr-count" data-active={!!f}>{f} / {size}</span>
              {move(false)}
            </div>;
          })}
        </div>
        <p>Rates apply to the current allocation. An unassigned repair has zero rate. Changing a count tests a different observation at this hour.</p>
        <div className="frr-line">
          <div className="st-actions">
            <Field type="number" label={"State ID (0–"+(x.states-1)+")"} min={0} max={x.states-1} step={1}
              value={number} onChange={e=>enter(e.target.value)}/>
            <Action disabled={!valid} onClick={()=>change(value)}>Inspect state</Action>
          </div>
          <div><small>Most likely states</small>
            <div className="st-actions">{likely.slice(0,4).map(v=><Action key={v.i} aria-pressed={state===v.i}
              onClick={()=>change(v.i)}>{v.i} · {pct(v.mass)}</Action>)}</div></div>
        </div>
      </section>
      <section className="frr-pane" aria-label="Recommended priority" aria-live="polite">
        <div>
          <h3>{picked.name}</h3>
          <p>Hold through {time((step+1)*x.dt)}. Reassign crews in this order after each event.</p>
        </div>
        <div className="frr-call">
          <span>Start with</span><strong>{staff.join(", ")||"No repairs needed"}</strong>
          <small>{held} waiting · {x.model.crews-Math.min(x.model.crews,x.failed[state])} idle</small>
        </div>
        <p>{picked.priority.map(k=>names.get(k)).join(" → ")}</p>
        <h3>Expected remaining downtime</h3>
        <div className="frr-choices">{order.map(o=>
          <div key={o.rule} data-rule={o.rule} data-selected={o.rule===read.choice.rule}>
            <span>{x.policies[o.i].name}</span><strong>{amount(o.minutes)} min</strong>
            <span>{o.rule===read.choice.rule?"Chosen":o.extraMinutes<=r.resolution?"Close":"+"+amount(o.extraMinutes)}</span>
          </div>)}</div>
        <p>Only this review changes. Later decisions use the best available rule for each observed state.</p>
        {read.close&&<p>{same?"All rules":"Several rules"} are tied at this resolution.</p>}
        {!read.mass&&<p className="frr-alert">This observation has no computed probability under the current start and plan. Treat it as a hypothetical case.</p>}
      </section>
    </div>
  </>;
}
