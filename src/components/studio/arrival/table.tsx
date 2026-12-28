"use client";

import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { calendar, lengths, type Study } from "@/domain/studio/arrival/clock";
import { games } from "@/domain/studio/arrival/game";
import type { Table } from "@/domain/studio/arrival/simulation";
import { prettyUnit } from "@/domain/studio/evaluate";
import { Menu } from "../controls";
import { number,useStudio } from "../context";
import { causes,explain,states,titles } from "./config";
import { Plot } from "./plot";
import type { Pair, Point } from "./worker";

export type Context={s:Study;table:Table;point:Point;select:(v:Point)=>void};
type View="Timeline"|"Cases"|"Decisions"|"Windows";
const id=(i:number)=>String(i+1);
export function Header({s,table}:{s:Study;table:Table}){
  const c=table.games.responsive;
  const {a}=useStudio();
  const goal=s.clock.handoff;
  return <div className="cc-folder arrival-head">
    <div className="cc-caption">
      <strong>{c.state==="pass"?table.games.fixed.state==="pass"?"A fixed timetable passes":"A responsive timetable passes":
        c.state==="open"?"Some cases remain unresolved":table.games.hindsight.state==="pass"?"Only hindsight passes":"No responsive timetable passes"}</strong>
      <span>{s.steps.length} rounds · {table.counts.passes} of {s.budget.cells} cases pass · {table.counts.runs} runs</span>
    </div>
    {goal&&<div className="cc-caption">
      <span>Final {a.variables.get(goal.target)?.part.name.toLowerCase()}</span>
      <strong>{goal.min===goal.max?number(goal.min):goal.max===undefined?"≥ "+number(goal.min):
        goal.min===undefined?"≤ "+number(goal.max):number(goal.min)+" to "+number(goal.max)} {prettyUnit(table.endUnit)}</strong>
    </div>}
    <div className="cc-caption"><span>Complete by</span><strong>Tick {s.clock.deadline}</strong></div>
  </div>;
}

export function Comparison({s,table,open,change}:{s:Study;table:Table;open:(p:Point)=>void;change:(v:View)=>void}){
  const state=table.games.responsive.state;
  return <aside className="cc-notes handoff-panel">
    <h3>What the team knows</h3>
    <div className="arrival-policies">
      {games.map(key=>{
        const g=table.games[key];
        return <SurfaceButton key={key} className="arrival-policy" aria-label={"Inspect "+titles[key]}
          onClick={()=>g.witness!==undefined&&open({plan:Math.floor(g.witness/s.budget.worlds),world:g.witness%s.budget.worlds})}>
          <span>{titles[key]}</span>
          <strong className={g.state==="pass"?"":"cc-warning"}>{states[g.state]}</strong>
          <small>{key==="fixed"?"Choose every dispatch now":key==="responsive"?"Use earlier reports only":"See all durations first"}</small>
          {g.finish!==undefined&&<small>Tick {number(g.finish)}</small>}
        </SurfaceButton>;
      })}
    </div>
    <p>{state==="pass"?table.games.fixed.state==="pass"?
      "One timetable covers all the tested delays. Check the responsive rule for alternatives.":
      "The next launch can depend on reported completion times. A team can follow this rule without seeing a future delay.":
      state==="open"?"Resolve missing readings or drift before using a result.":
      table.games.hindsight.state==="pass"?"Every duration has a solution, but the team would need information it cannot have yet.":"Check a failed case and adjust the windows, the grouping or the target."}</p>
    {state==="pass"&&<dl>
      <dt>Worst finish</dt><dd>Tick {number(table.games.responsive.finish)}</dd>
      <dt>Weakest reading</dt><dd>{number(table.games.responsive.score)} {prettyUnit(table.unit)}</dd>
    </dl>}
    {!!table.counts.unresolved&&<p className="cc-warning">{table.counts.unresolved} cases lack conclusive evidence. Earlier finishes or better readings may still be possible.</p>}
    <div className="cc-flex">
      <Action onClick={()=>change("Decisions")}>Inspect decisions</Action>
      <Action onClick={()=>change("Windows")}>Edit windows</Action>
    </div>
    <details>
      <summary>How to read the comparison</summary>
      <p>Each rule must pass for every combination of durations. The tick is the earliest verified worst finish. At that deadline the rule optimizes the weakest reading.</p>
      <p>Hindsight can use future observations. It is only a comparison. All groups, staffing and requirements come from the selected round plan.</p>
      <p>Results apply on the simulated grids. Check physical behavior between samples separately.</p>
    </details>
  </aside>;
}

function label(n:number,values:number[]){
  return id(n)+" · "+values.join(", ");
}
export function Timeline({s,table,point,select,pair,change}:Context&{pair?:Pair;change:(v:View)=>void}){
  const {plan,world}=point;
  const {budget:b}=s;
  const ready=pair&&pair.point.plan===plan&&pair.point.world===world;
  const base=table.rows[plan*b.worlds+world];
  const response=table.games.responsive;
  const choice=response.state==="pass"?response.plans?.[world]:undefined;
  const other=choice===undefined?undefined:table.rows[choice*b.worlds+world];
  const launches=calendar(s,plan),length=lengths(s,world),alt=choice===undefined?null:calendar(s,choice);
  const side=(p:Point)=>{select(p);change("Timeline");};
  return <div className="cc-layout">
    <div>
      <div className="cc-controls arrival-scenario">
        <Menu label="Dispatch ticks" value={String(plan)}
          options={Array.from({length:b.plans},(_,i)=>({value:String(i),label:label(i,calendar(s,i))}))}
          choose={v=>select({plan:Number(v),world})}/>
        <Menu label="Ticks per job" value={String(world)}
          options={Array.from({length:b.worlds},(_,i)=>({value:String(i),label:label(i,lengths(s,i))}))}
          choose={v=>select({plan,world:Number(v)})}/>
      </div>
      <div className="arrival-verdict">
        <div><strong className={base.state==="pass"?"":"cc-warning"}>{explain(base)}</strong>
          <span>Selected · {states[base.state]}{base.end!==undefined?" · "+number(base.end)+" "+prettyUnit(table.endUnit):""}</span></div>
        {other&&<div><strong>Start at {alt?.join(", ")}</strong>
          <span>Responsive · Pass{other.end!==undefined?" · "+number(other.end)+" "+prettyUnit(table.endUnit):""}</span></div>}
      </div>
      {ready?<Plot key={plan+"."+world} pair={pair} s={s}/>:<div className="cc-notes" role="status">Replaying this case…</div>}
      <div className="arrival-line arrival-label"><span>Setting</span><span>Duration</span><span>Selected</span><span>Responsive</span></div>
      {s.steps.map((group,i)=>group.jobs.map(j=><div className="arrival-line" key={j}>
        <div><strong>{s.changes[j].path}</strong><code>Round {i+1}</code></div>
        <span>{length[j]}</span>
        <span>{launches[i]} → {launches[i]+length[j]}</span>
        <span>{alt?alt[i]+" → "+(alt[i]+length[j]):"–"}</span>
      </div>))}
      <p className="cc-bordered">The arrows show launch and completion ticks. The same durations apply to both calendars.</p>
    </div>
    <Comparison s={s} table={table} open={side} change={change}/>
  </div>;
}

const block=5;
function segment(total:number,offset:number){
  return Array.from({length:Math.min(block,total-offset)},(_,i)=>i+offset);
}
export function Cases({s,table,point,select,change}:Context&{change:(v:View)=>void}){
  const {budget:b}=s,pass=table.games.responsive;
  const [left,go]=useState(Math.floor(point.world/block)*block);
  const [from,move]=useState(Math.floor(point.plan/block)*block);
  const columns=segment(b.worlds,left),rows=segment(b.plans,from);
  const here=table.rows[point.plan*b.worlds+point.world];
  return <div className="cc-layout">
    <div>
      <div className="cc-folder">
        <strong>{b.plans} {b.plans===1?"calendar":"calendars"} × {b.worlds} duration sets</strong>
        <span>One cell per case</span>
      </div>
      <div className="cc-notes">
        <p>Rows show dispatch ticks in round order. Columns list a duration for each job. A blue outline marks the responsive choice for that column.</p>
        <div role="group" className="arrival-matrix" aria-label="Calendar and duration combinations"
          style={{gridTemplateColumns:"minmax(54px,.9fr) repeat("+columns.length+",minmax(0,1fr))"}}>
          <small>Start</small>
          {columns.map(w=>{
            const set=lengths(s,w);
            return <small key={w} title={set.join(", ")}>{set.length>3?"D"+id(w):set.join(" · ")}</small>;
          })}
          {rows.map(p=>{
            const start=calendar(s,p);
            return <div key={p} className="arrival-matrix-row">
              <small title={start.join(", ")}>{start.length>3?"C"+id(p):start.join(" · ")}</small>
              {columns.map(w=>{
                const t=table.rows[p*b.worlds+w];
                const policy=pass.state==="pass"&&pass.plans?.[w]===p;
                const value=t.end??t.value;
                return <SurfaceButton className="arrival-cell" key={w} aria-pressed={w===point.world&&p===point.plan}
                  data-state={t.state} data-policy={policy} title={explain(t)}
                  aria-label={"Calendar "+id(p)+", durations "+id(w)+", "+states[t.state]+(policy?", responsive":"")}
                  onClick={()=>select({world:w,plan:p})}>
                  <strong>{number(value)}</strong>
                  <span>{t.state==="open"?"Open":states[t.state]}</span>
                </SurfaceButton>;
              })}
            </div>;
          })}
        </div>
        {b.plans>block&&<div className="cc-flex">
          <Action disabled={!from} onClick={()=>move(from-block)}>Prior rows</Action>
          <span>{from+1}–{from+rows.length} of {b.plans}</span>
          <Action disabled={from+block>=b.plans} onClick={()=>move(from+block)}>Next rows</Action>
        </div>}
        {b.worlds>block&&<div className="cc-flex">
          <Action disabled={!left} onClick={()=>go(left-block)}>Prior columns</Action>
          <span>{left+1}–{left+columns.length} of {b.worlds}</span>
          <Action disabled={left+block>=b.worlds} onClick={()=>go(left+block)}>Next columns</Action>
        </div>}
        <p>{s.clock.handoff?"The number is the final handoff reading in "+(prettyUnit(table.endUnit)||"model units"):
          "The number is the selected measurement in "+(prettyUnit(table.unit)||"model units")}. A dash indicates that no measurement was available.</p>
        {b.worlds>1&&<p>Each fixed calendar faces all columns. A responsive rule may change its later choices after a completed round. Hindsight has every duration before dispatch.</p>}
      </div>
      <div className="cc-folder">
        <strong>{explain(here)}</strong><Action onClick={()=>change("Timeline")}>Open timeline</Action>
      </div>
    </div>
    <aside className="cc-notes handoff-panel">
      <h3>Calendar {id(point.plan)} · Durations {id(point.world)}</h3>
      <p>{explain(here)}</p>
      <dl>
        <dt>Launches</dt><dd>{calendar(s,point.plan).join(", ")}</dd>
        <dt>Durations</dt><dd>{lengths(s,point.world).join(", ")}</dd>
        <dt>Finish tick</dt><dd>{here.finish}</dd>
        <dt>Original step</dt><dd>{number(here.coarse)} {prettyUnit(table.unit)}</dd>
        <dt>Half step</dt><dd>{number(here.value)} {prettyUnit(table.unit)}</dd>
        {here.end!==undefined&&<>
          <dt>Handoff · original</dt><dd>{number(here.endCoarse)} {prettyUnit(table.endUnit)}</dd>
          <dt>Handoff · half step</dt><dd>{number(here.end)} {prettyUnit(table.endUnit)}</dd>
        </>}
        <dt>Drift</dt><dd>{here.drift===undefined?"–":number(100*here.drift)+"%"}</dd>
      </dl>
      <h3>Results across all cases</h3>
      <dl>
        <dt>Pass</dt><dd>{table.counts.passes}</dd>
        <dt>Unresolved</dt><dd>{table.counts.unresolved}</dd>
        {Object.entries(causes).map(([reason,label])=>{
          const n=table.rows.filter(v=>v.reason===reason).length;
          return n?<div className="handoff-member" key={reason}><dt>{label}</dt><dd>{n}</dd></div>:null;
        })}
      </dl>
    </aside>
  </div>;
}
