"use client";

import { useMemo, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { activations, conditions, describePoint, type Tape } from "@/domain/studio/temporal/monitor";
import { explain } from "@/domain/studio/temporal/witness";
import { clock, Badge, bounds, formula, Signal, Timeline, type Pick, type Target } from "./timing-chart";
import { replayTimedCase } from "@/domain/studio/temporal/case";
import { simulationInput } from "@/domain/studio/temporal/telemetry";
import { monitor } from "@/domain/studio/temporal/monitor";
import { review } from "@/domain/studio/temporal/summary";
import type { Study } from "@/domain/studio/study";
import { number, reading, message, useStudio } from "./context";
import { Menu, saveFile, toggleList } from "./controls";

function write(t:Tape) {
  const cells=[...t.cells.values()];
  const header=["sample","time_"+t.program.contract.timeUnit,...cells.flatMap(({row})=>[row.id+"_state",row.id+"_low",row.id+"_high"])];
  const format=(v:number|null)=>v===null?"":Object.is(v,-0)?"-0":v;
  const output=[header.join(",")];
  let length=output[0].length;
  for (let i=0;i<=t.through;i++) {
    const row=[i,t.trace.start+t.trace.dt*i,...cells.flatMap(c=>{
      const point=describePoint(c,i);
      return [point.state,format(point.low),format(point.high)];
    })].join(",");
    length+=row.length+2;
    if (length>16*1024*1024) throw new Error("Shorten the observation window to export up to 16 MiB.");
    output.push(row);
  }
  saveFile("timing-"+t.program.contract.id+".csv",output.join("\r\n")+"\r\n","text/csv");
}

function Events({t,focus,choose,stop,reset}:{t:Tape;focus:Target;choose:Pick;stop:(i:number)=>void;reset:()=>void}) {
  const size=6;
  const [start,set]=useState(0);
  const stats=useMemo(()=>conditions(t),[t]);
  const total=stats.reduce((sum,x)=>sum+x.activated,0);
  const offset=start<total ? start : 0;
  const {items,next}=useMemo(()=>activations(t,undefined,offset,size),[t,offset]);
  if (!stats.length) return null;
  return <section className="st-block tt-events">
    <div className="st-strip"><h3>Activations · {total}</h3>
      <small>{stats.reduce((sum,r)=>sum+r.failed,0)} failed · {stats.reduce((sum,r)=>sum+r.open,0)} open</small>
    </div>
    {!!total && <div>
      <div className="tt-event tt-label"><span>Condition</span><span>Start</span><span>Due</span><span>Elapsed</span><span>Verdict</span></div>
      {items.map(r=><SurfaceButton key={r.row+"/"+r.tick} aria-label={"Inspect "+r.row+" at "+clock(t,r.tick)}
        surface="studioActivation" aria-pressed={focus.row===r.row && focus.tick===r.tick}
        onClick={()=>choose({row:r.row,tick:r.tick})}>
        <span>{r.row}</span><span>{clock(t,r.tick)}</span><span>{r.due===undefined ? "–" : clock(t,r.due)}</span>
        <span>{r.interrupted!==undefined ? "Interrupted" : r.elapsed===undefined ? "–" : reading(r.elapsed,t.program.contract.timeUnit)}
          {!!r.late && <small data-verdict="fail">+{number(r.late)} late</small>}</span>
        <Badge state={r.state}/>
      </SurfaceButton>)}
      {total>size && <div className="st-strip">
        <Action disabled={!offset} onClick={()=>set(offset-size)}>Previous</Action><small>{offset+1}–{offset+items.length} of {total}</small>
        <Action disabled={!next} onClick={()=>set(next!)}>Next</Action>
      </div>}
      {items.some(x=>x.due!==undefined) && <p>Elapsed uses the first confirmed arrival. A late arrival leaves the original failure in place.</p>}
      {items[0]?.due!==undefined && items[0].due>items[0].tick && <div className="st-actions tt-event-controls">
        <Action disabled={items[0].due-1>t.through} onClick={()=>{
          choose({row:items[0].row,tick:items[0].tick}); stop(items[0].due!-1);
        }}>Before deadline</Action>
        <Action onClick={reset}>Show full trace</Action>
      </div>}
    </div>}
    {stats.filter(v=>!v.activated || v.pending>0).map(r=><p key={r.id}>
      {r.id} · {r.pending ? r.pending+" possible triggers await evidence." : "No trigger in the observed window. Choose a different scenario or a longer recording."}
    </p>)}
  </section>;
}

function Explanation({t,focus,pick,side,chooseSide,reset}:{
  t:Tape;focus:Target;pick:Pick;side:"Lower"|"Upper";chooseSide:(side:"Lower"|"Upper")=>void;reset:()=>void;
}) {
  const cell=t.cells.get(focus.row)!;
  const pt=describePoint(cell,focus.tick);
  const chain=explain(t,focus.row,focus.tick,side==="Lower"?"low":"high");
  return <section className="st-block tt-evidence">
    <div className="st-strip"><h3>Deciding samples</h3>
      <Action onClick={reset}>Root result</Action>
    </div>
    <div className="tt-rule">
      <strong>{focus.row} · {clock(t,focus.tick)}</strong> <Badge state={pt.state}/>
      <small>{formula(cell.row)}</small>
    </div>
    <div className="st-strip">
      <small>Margin {bounds(pt)}</small>
      {pt.state==="open" && toggleList(["Lower","Upper"] as const,side,chooseSide,"Explanation bound")}
    </div>
    <div className="tt-chain">
      {chain.map(x=><SurfaceButton key={x.id} disabled={x.pending} aria-label={"Explain "+x.id+" at "+clock(t,x.tick)}
          onClick={()=>pick({row:x.id,tick:x.tick})}>
        <span>{x.id}<small>{x.pending ? "Waiting for sample" : clock(t,x.tick)}</small></span>
        <span><Badge state={x.state}/><small>{x.value===undefined ? bounds(x) : reading(x.value,x.unit)}</small></span>
      </SurfaceButton>)}
    </div>
    <p>{pt.state==="open" ? "Future samples can still change the result. Inspect either bound." :
      "One limiting path is shown. Margins use each signal’s scale. Zero meets an inclusive limit."}</p>
  </section>;
}

export function Inspection({t,stop,reset,fail}:{t:Tape;stop:(i:number)=>void;reset:()=>void;fail:(error:unknown)=>void}) {
  const [cursor,open]=useState<Target>();
  const [bound,show]=useState<"Lower"|"Upper">("Lower");
  const root={row:t.root.row.id,tick:0};
  const focus=cursor && cursor.tick<=t.through && t.cells.has(cursor.row) ? cursor : root;
  const point=describePoint(t.cells.get(focus.row)!,focus.tick);
  const side=point.state==="open" ? bound : point.state==="fail" ? "Upper" : "Lower";
  const chain=explain(t,focus.row,focus.tick,side==="Lower"?"low":"high");
  const choose:Pick=(v)=>{ open(v);show("Lower"); };
  const arrival=chain.at(-1);
  const anchor=chain.find(x=>t.cells.get(x.id)?.row.op==="implies");
  return <div className="tt-analysis">
    <article>
      <section className="st-block">
        <div className="st-strip">
          <h3>Rule timeline</h3>
          <div className="tt-key"><Badge state="true"/><Badge state="false"/><Badge state="pass"/><Badge state="fail"/><Badge state="open"/></div>
          <Action onClick={()=>{ try { write(t); } catch (e) { fail(e); } }}>CSV</Action>
        </div>
        <Timeline t={t} target={focus} choose={choose}/>
        <div className="st-strip tt-caption">
          <small>Tick {focus.tick} · {clock(t,focus.tick)}</small>
          <small>Idle means the trigger is off</small>
        </div>
      </section>
      {arrival?.path && <Signal t={t} choose={choose} focus={{id:arrival.id,tick:arrival.tick,start:anchor?.tick}}/>}
      {arrival?.pending && <div className="st-block"><p>Waiting for {arrival.id} at {clock(t,arrival.tick)}. Extend the observation window to inspect the signal.</p></div>}
    </article>
    <aside>
      <Events t={t} focus={focus} choose={choose} stop={stop} reset={reset}/>
      <Explanation t={t} focus={focus} pick={choose} side={side} chooseSide={show} reset={()=>choose(root)}/>
    </aside>
  </div>;
}

/** Read-only. The experiment remains the source of the chosen clock, scenario
 * and conditions even if the studio is displaying another scenario. */
export function TimingReplay({study,index}:{study:Study;index:number}) {
  const {a,notify}=useStudio();
  const [checked,check]=useState<ReturnType<typeof replayTimedCase>>();
  const [path,pick]=useState("");
  const [last,stop]=useState(Infinity);
  const program=checked?.model.timing?.find(p=>p.path===path);
  const t=useMemo(()=>{
    if(!checked || !program) return;
    const trace=simulationInput(checked.model,checked.result,"");
    return monitor(program,trace,Math.min(last,trace.through));
  },[checked,program,last]);
  const fail=(e:unknown)=>notify(message(e),true);
  function begin() {
    try {
      const next=replayTimedCase(a,study,index);
      const first=next.result.timing?.find(s=>s.status!=="pass") ?? next.result.timing?.[0];
      if (first) { check(next); pick(first.path); stop(Infinity); }
    } catch (e) { fail(e); }
  }
  if (!checked || !t) return <Action onClick={begin}>Replay case timing</Action>;
  const current=review(t);
  return <div className="tt tt-case" role="region" aria-label="Recorded timing">
    <div className="st-strip">
      <h3>Case {index+1} · {checked.fine ? "Half step" : "Model step"}</h3>
      <Action onClick={()=>check(undefined)}>Close replay</Action>
    </div>
    <p>Timing matched · {checked.phase} {checked.condition+1} · {checked.candidate ? "Candidate "+checked.candidate : "Baseline"}</p>
    <Menu label="Recorded contract" options={checked.model.timing!.map(p=>p.path)} value={path} choose={key=>{pick(key);stop(Infinity);}}/>
    <div className="st-strip"><h3>{program?.contract.name}</h3><Badge state={current.status}/>
      <small>Through {clock(t,t.through)}</small></div>
    <Inspection key={path} t={t} stop={stop} reset={()=>stop(Infinity)} fail={fail}/>
  </div>;
}
