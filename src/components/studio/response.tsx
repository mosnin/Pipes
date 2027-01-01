"use client";

import { useEffect, useRef, useState } from "react";
import { Action, Progress } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import type { Assembly } from "@/domain/studio/assemble";
import { defaultResponse, planResponse, type ResponseSpec } from "@/domain/studio/response/spec";
import { responseSteps, warnings, type ResponseReport } from "@/domain/studio/response/run";
import { exportResponse, responseBytes, responseCSV, readResponse, type ReplayFile } from "@/domain/studio/response/record";
import { message, number, reading, useStudio } from "./context";
import { Head, saveFile, toggleList } from "./controls";
import { gain, Coupling, Label, Propagation, signed, Trace, type Projection } from "./response-charts";
import { ResponseSetup } from "./response-setup";
import "./response.css";

export type ResponseSession = { a: Assembly; r: ResponseReport; file: ReplayFile; context: string; compare?: boolean; verified?: boolean };
const views = ["Propagation","Coupling","Review"] as const;
const sides = ["Mix +","Mix −"] as const;
const quantity=(n:number,label:string)=>n+" "+label+(n===1?"":"s");
const pct = (v: number) => v === 0 ? "0%" : v < .00001 ? "<0.001%" : number(100 * v,true)+"%";

function Diagnostics({r}: {r:ResponseReport}) {
  const {summary:s, trials, plan:{spec}}=r;
  const [failed, filter]=useState(false);
  const rows=trials.filter(t=>!failed || t.invalid || t.tested>t.passed || t.shortages>0 || t.events?.ok===false);
  return <div>
    <div className="st-block st-list">
      <h3>Verification</h3>
      {s.advisory.length?s.advisory.map(k=><p key={k} className="rp-warn">{warnings[k]}</p>):
        <p>Clock refinement, smaller probes and both full replays agree within {pct(spec.tolerance)}. The result covers this window and these scales only.</p>}
      <dl className="rp-facts">
        <div><dt>Coarse / fine peak estimate</dt><dd>{gain(s.coarse)} / {gain(s.estimated)}</dd></div>
        <div><dt>Maximum step discrepancy</dt><dd>{pct(s.drift)}</dd></div>
        <div><dt>Smaller probe discrepancy</dt><dd>{pct(s.probeChange)}</dd></div>
        <div><dt>Positive / negative asymmetry</dt><dd>{pct(s.asymmetry)}</dd></div>
        <div><dt>Joint prediction error</dt><dd>{pct(s.joint)}</dd></div>
        <div><dt>Full replay peak (+ / −)</dt><dd>{gain(r.replays[0].peak)} / {gain(r.replays[1].peak)}</dd></div>
      </dl>
      <p>Each comparison uses declared scales. The baseline check measures absolute drift in output scales. Other checks use a relative error with one scale as the minimum denominator.</p>
      {!!r.changes.length && <>
        <h3>Changed controller events</h3>
        {r.changes.map(({name,dt,index,before,after},i)=><p key={i}>
          {name} · Δt {number(dt)} · Event {index+1} · {before?before.event+" "+before.result+" at "+number(before.time):"None"} → {after?after.event+" "+after.result+" at "+number(after.time):"None"}
        </p>)}
      </>}
    </div>
    <div className="st-block">
      <div className="st-strip"><h3>{trials.length} simulations</h3>
        <Action aria-pressed={failed} onClick={()=>filter(!failed)}>{failed?"Show all":"Exceptions only"}</Action></div>
      <div className="rp-overflow">
        <table className="rp-record"><thead><tr><th>Trial</th><th>Step</th><th>Targets</th><th>Exception</th></tr></thead>
          <tbody>{rows.map((t,i)=><tr key={i}>
            <th>{t.name}</th><td>{number(t.dt)}</td><td>{t.tested?t.passed+" / "+t.tested:"—"}</td>
            <td>{[
              t.invalid && t.invalid.path+" below zero",
              t.events && !t.events.ok && "Controller obligation",
              t.shortages>0 && "Resource shortage",
              ...t.failed.map(m=>m.name+" "+number(m.value)),
              t.tested-t.passed>t.failed.length && "+"+(t.tested-t.passed-t.failed.length)+" more"
            ].filter(Boolean).join(" · ") || "—"}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {!rows.length && <p>No simulation missed a model target or constraint.</p>}
      <p>Model targets belong to the source system. The response limit above applies separately to the size of a disturbance.</p>
    </div>
  </div>;
}

function Evidence({r,index,sign,selected,seek}: Projection) {
  const {select}=useStudio();
  const trial=r.replays[sign];
  const {inputs,outputs,timeUnit}=r.plan.spec;
  const effect=trial.effects[selected], sensor=outputs[selected];
  const initial=r.originals[selected][index];
  const delta=trial.values[selected][index]*sensor.scale;
  return <aside>
    <div className="st-block st-list">
      <div className="st-strip"><h3>Selected signal</h3>
        <Action onClick={()=>select(effect.path)}>Open in map</Action></div>
      <Label path={effect.path}/>
      <dl className="rp-facts">
        <div><dt>At {reading(r.times[index],timeUnit)}</dt><dd>{reading(initial+delta,sensor.unit)}</dd></div>
        <div><dt>Change from baseline</dt><dd>{signed(delta,sensor.unit)}</dd></div>
        <div><dt>Largest change</dt><dd>{signed(effect.signal,sensor.unit)}</dd></div>
        <div><dt>Signal peak</dt><dd>{effect.signal?<SurfaceButton surface="studioPick" onClick={()=>seek(r.times.indexOf(effect.time))}>{reading(effect.time,timeUnit)}</SurfaceButton>:"—"}</dd></div>
      </dl>
    </div>
    <div className="st-block">
      <div className="st-strip"><h3>Shock at {reading(r.plan.spec.at,timeUnit)}</h3><small>{r.summary.direction==="custom"?"Custom mix":r.summary.direction==="least-visible"?"Least visible":
          r.summary.direction==="equal"?"Equal mix":"Local peak"}</small></div>
      {inputs.map((c,i)=><div className="rp-part" key={c.path}>
        <small>S{i+1}</small><Label path={c.path} short/><span>{signed(trial.sign*r.pattern[i]*c.scale,c.unit,true)}</span>
      </div>)}
      <p>Local estimates reach {gain(r.summary.isolated)} from one source and {gain(r.summary.estimated)} across all sources.
        {!r.summary.distinct && " Several mixes can yield the same peak."}
        {r.summary.direction==="equal" && " The test used equal weights because every local estimate was zero."}</p>
    </div>
    <div className="st-block">
      <h3>Recovery rule</h3>
      <p>Stay within {gain(r.plan.spec.band)} for at least {reading(r.plan.spec.dwell,timeUnit)} through the end of the run.
        {trial.firstOver!==undefined && " First over limit at "+reading(trial.firstOver,timeUnit)+"."}</p>
    </div>
  </aside>;
}

function Results({session}: {session:ResponseSession}) {
  const {r}=session;
  const {summary:s,plan:{spec}}=r;
  const [view,open]=useState<typeof views[number]>("Propagation");
  const [sign,pick]=useState(s.selected);
  const trial=r.replays[sign];
  const [index,seek]=useState(r.times.indexOf(trial.time));
  const [selected,inspect]=useState(()=>trial.effects.reduce((p,v,i)=>Math.abs(v.scaled)>Math.abs(trial.effects[p].scaled)?i:p,0));
  const props={r,index,seek,sign,selected,inspect};
  const recovery={outside:"Still outside",inside:"Inside throughout",short:"Window too short",returned:reading(trial.settled,spec.timeUnit)};
  return <>
    <div className="rp-factsline" aria-label="Response results" role="region">
      <div><small>{s.matched?"Peak amplification":"Peak response"}</small><strong>{gain(trial.peak)}
        <span data-breach={trial.over}>{trial.over?"Above ":"Within "}{gain(spec.limit)}</span></strong></div>
      <div><small>Peak time</small><strong>{trial.peak?reading(trial.time,spec.timeUnit):"—"}</strong></div>
      <div><small>Return to band</small><strong>{recovery[trial.recovery]}</strong></div>
      <div><small>At window end</small><strong>{gain(trial.last)}</strong></div>
      <div><small>Visible directions</small><strong>{s.rank} / {spec.inputs.length}</strong></div>
    </div>
    <div className="rp-modes">
      {toggleList(views,view,open,"Response views")}
      {toggleList(sides,sides[sign],label=>{
        const next=sides.indexOf(label);pick(next);seek(r.times.indexOf(r.replays[next].time));
      },"Joint shock direction")}
    </div>
    {(s.review||s.missed>0||s.rank<spec.inputs.length) && <div className="rp-callout">
      <span>{[s.review?"Review numerical assumptions":"",s.missed?quantity(s.missed,"run")+" missed model targets":"",
        s.rank<spec.inputs.length?"Some directions are hidden":""].filter(Boolean).join(" · ")}</span>
      {view!=="Review" && <SurfaceButton surface="studioPick" onClick={()=>open("Review")}>Review checks</SurfaceButton>}
    </div>}
    <div className="st-two rp-layout">
      <div>{view==="Propagation"?<><Trace {...props}/><Propagation {...props}/></>:
        view==="Coupling"?<Coupling {...props}/>:<Diagnostics r={r}/>}</div>
      <Evidence {...props}/>
    </div>
    <div className="rp-foot"><small>One mix, both signs. Other interactions and long-term stability remain untested.</small>
      <small title={session.file.id}>{session.file.id.slice(0,12)}</small></div>
  </>;
}

type Request = { spec:ResponseSpec; replay?:ReplayFile };
export function Response() {
  const {a,exercise,change,response,reportResponse}=useStudio();
  const session=response?.a===a && response.context===exercise?response:undefined;
  const [seed]=useState(()=>defaultResponse(a,exercise||undefined));
  const [draft,edit]=useState(session?.r.plan.spec??seed);
  const [pending,start]=useState<Request|undefined>(()=>session || !seed.inputs.length?undefined:{spec:seed});
  const [progress,mark]=useState({count:0,total:0});
  const [editing,setup]=useState(false);
  const [error,warn]=useState("");
  const [files,manage]=useState(false);
  const upload=useRef<HTMLInputElement>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const top=()=>scroll.current?.scrollTo({top:0});
  function run(spec:ResponseSpec,replay?:ReplayFile) {
    mark({count:0,total:0});warn("");manage(false);setup(false);
    edit(spec);start({spec,replay});top();
  }
  useEffect(()=>{
    if (!pending) return;
    let cancel=false;
    const {spec,replay}=pending;
    async function simulate() {
      try {
        const {runs}=planResponse(a,spec);
        const steps=responseSteps(a,spec);
        for (;;) {
          if(cancel) return;
          const next=steps.next();
          if(next.done) {
            const file=await exportResponse(a,next.value);
            if(cancel) return;
            if(replay && file.expected!==replay.expected)
              throw new Error("The result differs from the exported run. Check the model and solver before using it.");
            reportResponse({a,r:next.value,file,context:exercise,verified:!!replay});
            start(undefined);setup(false);top();return;
          }
          mark({count:next.value,total:runs});
          await new Promise<void>(resolve=>window.setTimeout(resolve,0));
        }
      }catch(e) {
        if(!cancel){warn(message(e));start(undefined);setup(true);}
      }
    }
    const id=window.setTimeout(()=>void simulate(),0);
    return ()=>{cancel=true;window.clearTimeout(id);};
  },[pending,a,reportResponse,exercise]);
  async function load(file?:File) {
    if (!file) return;
    try {
      if(file.size>responseBytes)throw new Error("Choose a response file up to 240 KiB.");
      const pinned=await readResponse(a,await file.text());
      run(pinned.spec,pinned);
    } catch(e){warn(message(e));top();}
  }
  const enabled=!!seed.inputs.length;
  const setupMode=enabled && !pending && (editing || !session);
  const current=session?.r.plan;
  return <div className="st-scroll rp" ref={scroll} data-setup={setupMode}>
    <Head title="Shock response" detail={current && !setupMode && !pending ?
      quantity(current.spec.inputs.length,"source")+" · "+quantity(current.spec.outputs.length,"signal")+" · "+quantity(current.runs,"simulation")+
      (current.spec.exercise?" · "+current.spec.exercise:"") : "Test how a change of state travels across the whole system."}>
      <Action onClick={()=>change("Feedback")}>Feedback loops</Action>
      {enabled && !pending && <>
        <Action aria-expanded={files} onClick={()=>manage(!files)}>Files</Action>
        {session && !setupMode && <Action onClick={()=>{reportResponse({...session,compare:true});change("Resilience");}}>Compare designs</Action>}
        {!setupMode && <Action primary onClick={()=>{setup(true);manage(false);warn("");top();}}>Edit test</Action>}
      </>}
    </Head>
    {files && !pending && <div className="rp-filebox st-actions">
      <input ref={upload} type="file" hidden accept=".json" aria-label="Choose response file"
        onChange={e=>{void load(e.currentTarget.files?.[0]);e.currentTarget.value="";}}/>
      <Action onClick={()=>upload.current?.click()}>Import replay</Action>
      {session && !setupMode && <>
        <Action onClick={()=>saveFile("fabric1-response.json",JSON.stringify(session.file,null,2))}>Export replay</Action>
        <Action onClick={()=>saveFile("fabric1-response.csv",responseCSV(session.r),"text/csv")}>Download CSV</Action>
      </>}
      <small>A replay requires the same system version.</small>
    </div>}
    {error && <div className="rp-error" role="alert">{error}</div>}
    {!enabled ? <div className="st-block st-list">
      <h3>This system has no continuous stocks</h3><p>To test a sudden change, add a stock. For component failures use reliability analysis.</p>
      <div className="st-actions"><Action onClick={()=>change("Reliability")}>Reliability</Action>
        <Action onClick={()=>change("Build")}>Add part</Action></div>
    </div>:pending ? <div className="st-block st-list">
      <div className="st-strip"><h3 role="status">{pending.replay?"Replaying the saved test":"Simulating signed shocks"}</h3>
        <Action onClick={()=>{start(undefined);setup(true);}}>Cancel</Action></div>
      {!!progress.total && <Progress label="Completed simulations" value={progress.count} total={progress.total}/>}
    </div>:setupMode?<ResponseSetup value={draft} run={run}
      cancel={session?()=>{edit(session.r.plan.spec);setup(false);warn("");top();}:undefined}/>:
    session && <>
      {session.verified && <div role="status" className="rp-confirm">Replay matched the exported result.</div>}
      <Results session={session} key={session.file.id}/>
    </>}
  </div>;
}
