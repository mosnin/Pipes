"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Sweep} from "@/domain/studio/adaptive/duration";
import {decimal} from "@/domain/studio/invariance/fraction";
import {Field} from "../controls";
import type {Ready} from "./worker";
import {fraction} from "../invariance/display";

export function Refresh({data,exact,busy,run,test}:{data:Ready;exact:boolean;busy:boolean;run:(q:Sweep)=>void;test:(n:number)=>void}){
  const {policy:p,grid,duration:d}=data;
  const [tick,step]=useState(String(grid?.tick??.01));
  const [count,size]=useState(String(grid?.count??400));
  const changed=grid&&(grid.count!==Number(count)||grid.tick!==Number(tick));
  const n=d?.last?.approx();
  const usable=n!==undefined&&Number.isFinite(n)&&d?.last?.cmp(decimal(n))===0;
  return <div className="iv-layout">
    <section>
      <div className="st-strip"><h3>Time to refresh</h3><small>Up to 4,096 ticks</small></div>
      <form className="ac-settings" onSubmit={e=>{e.preventDefault();run({tick:Number(tick),count:Number(count)});}}>
        <Field label={"Tick ("+p.timeUnit+")"} type="number" required min="0" value={tick} onChange={e=>step(e.target.value)}/>
        <Field label="Ticks" type="number" step={1} min={1} max={4096} required value={count} onChange={e=>size(e.target.value)}/>
        <Action primary type="submit" disabled={busy||!(Number(tick)>0)}>Find limit</Action>
      </form>
      {changed&&<p className="iv-note">Showing the previous grid. Select Find limit to recalculate.</p>}
      {d&&<>
        <div className="st-strip"><h3>Search steps</h3><small>{d.trials.length} tests · {d.count+1} grid points</small></div>
        <div className="ac-log"><span>Time ({p.timeUnit})</span><span>Covered</span><span>Cost</span><span>Decisions</span></div>
        {d.trials.map(t=><div className="ac-log" key={t.index} data-limit={t.horizon.cmp(d.last??d.first!)===0}>
          <span>{fraction(t.horizon,exact)}</span><span>{t.possible?"Yes":"No"}</span><span>{t.cost??"—"}</span><span>{t.leaves||"—"}</span>
        </div>)}
      </>}
    </section>
    <aside className="iv-side">
      <div className="st-strip"><h3>Refresh interval</h3></div>
      <div className="iv-cell"><span>Current horizon</span><span>{fraction(p.horizon,exact)} {p.timeUnit}</span></div>
      {d&&<>
        <div className="iv-cell"><span>Last passing tick</span><strong>{d.last?fraction(d.last,exact)+" "+p.timeUnit:"None"}</strong></div>
        <div className="iv-cell"><span>First failed tick</span><strong>{d.first?fraction(d.first,exact)+" "+p.timeUnit:"None in range"}</strong></div>
        {usable&&d.last&&p.horizon.cmp(d.last)!==0&&<div className="iv-buttons"><Action disabled={busy||!!changed} onClick={()=>test(n)}>Test last passing tick</Action></div>}
      </>}
      <p className="iv-note">A longer interval adds more drift. Each test searches the full family of policies again. A policy that works for a longer interval also covers shorter ones.</p>
      <p className="iv-note">Allow time for acquisition, processing and switching. The last passing tick is a grid result. Recheck the complete plan before keeping it.</p>
    </aside>
  </div>;
}
