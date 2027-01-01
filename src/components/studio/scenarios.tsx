"use client";

import { useMemo, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Add, ArrowRight, ChevronRight, Download } from "@/components/ui/icon";
import { advance } from "@/domain/studio/protocol";
import { freeName } from "@/domain/studio/composition";
import { evaluate, unitOf, type Result } from "@/domain/studio/evaluate";
import { evidence } from "@/domain/studio/evidence";
import { setScenario } from "@/domain/studio/scenario";
import type { Command, Scenario } from "@/domain/studio/format";
import { Field, Menu, saveFile, toggleList, useChoices } from "./controls";
import { message, number, reading, useStudio } from "./context";
import { Status } from "./inspector";
import { ScenarioChart } from "./scenario-chart";
import { ScenarioEditor } from "./scenario-editor";

const tabs=["Trace","Configure","JSON"] as const;
function Request({cmd}:{cmd:Command}) {
  const {a}=useStudio();
  return <small>{"at" in cmd ? "At " + reading(cmd.at,a.book.time.unit) :
    "after" in cmd ? reading(cmd.after.delay,a.book.time.unit) + (cmd.after.each ? " after each " : " after ") + cmd.after.event :
    cmd.when.path + (cmd.when.op==="gte" ? " ≥ " : " ≤ ") + cmd.when.threshold}</small>;
}
function label(v:Command["expect"]) {return v==="block" ? "Block" : v==="fire" ? "Fire" : "Observe";}

export function Scenarios() {
  const { a,update,exercise,rehearse }=useStudio();
  const all=a.book.scenarios ?? [];
  const selected=all.find((s) => s.id===exercise) ?? all[0];
  const [tab,choose]=useState<typeof tabs[number]>("Trace");
  const [creating,newScenario]=useState(false);
  const create=!selected || creating;
  function save(data:unknown, replace?:string, id?:string) {
    if (update(() => setScenario(a,data,replace),"Updated scenario")) {
      if (id) rehearse(id);
      newScenario(false);
      return true;
    }
    return false;
  }
  if (create) return <form className="st-block st-list st-scenario-new" onSubmit={(e) => {
    e.preventDefault();
    const fields=new FormData(e.currentTarget);
    const id=freeName("scenario",all.map((v) => v.id));
    if (save({id,name:fields.get("name")},undefined,id)) choose("Configure");
  }}>
    <h3>Create a scenario</h3>
    <p>Schedule events, react to measurements and let machine states change the numerical model. This scenario stays with the system version.</p>
    <Field name="name" label="Scenario name" required maxLength={120} placeholder="Emergency shutdown" />
    <div className="st-actions">
      <Action primary type="submit">Create scenario</Action>
      {selected && <Action onClick={() => newScenario(false)}>Cancel</Action>}
    </div>
  </form>;
  return <>
    <div className="st-block st-scenario-nav">
      <Menu label="Scenario" value={selected.id} options={all.map(({id,name}) => ({label:name,value:id}))}
        choose={(id) => { rehearse(id); choose("Trace"); }} />
      <Action aria-label="New scenario" title="New scenario" disabled={all.length>=24} onClick={() => newScenario(true)}><Add /></Action>
      <span className="grow" />
      {toggleList(tabs,tab,choose,"Scenario tools")}
    </div>
    {tab==="Trace" ? <Trace key={selected.id} spec={selected} edit={() => choose("Configure")} /> :
      tab==="Configure" ? <ScenarioEditor key={selected.id} spec={selected} open={() => choose("Trace")} save={(v) => save(v,selected.id,v.id)} /> :
      <Source key={selected.id} spec={selected} save={(v) => save(v,selected.id,v.id)} />}
  </>;
}

function Source({spec,save}:{spec:Scenario;save:(s:Scenario)=>boolean}) {
  const { notify,update,a }=useStudio();
  const [value,change]=useState(JSON.stringify(spec,null,2));
  const [remove,ask]=useState(false);
  return <div className="st-state-export">
    <div className="st-block st-actions">
      <Action primary onClick={() => {
        try {
          if (value.length>250000) throw new Error("Use a smaller scenario.");
          const data:Scenario=JSON.parse(value);
          if (!data || typeof data.id!=="string") throw new Error("Choose a scenario ID.");
          save(data);
        } catch(e) { notify(message(e),true); }
      }}>Apply scenario</Action>
      <Action onClick={() => change(JSON.stringify(spec,null,2))}>Reset text</Action>
      <Action onClick={() => saveFile(spec.id+".json",value)}><Download />Download</Action>
      <span className="grow" />
      <Action danger onClick={() => {
        if (!remove) return ask(true);
        const next=a.book.scenarios?.filter((s) => s.id!==spec.id);
        if (update(() => ({ ...a.book,scenarios:next?.length ? next : undefined }),"Removed scenario")) ask(false);
      }}>{remove ? "Confirm removal" : "Remove scenario"}</Action>
      {remove && <Action onClick={() => ask(false)}>Cancel</Action>}
    </div>
    <div className="st-editor"><Textarea aria-label="Scenario JSON" density="code" value={value} spellCheck={false} onChange={(e) => change(e.target.value)} /></div>
  </div>;
}

function Trace({spec,edit}:{spec:Scenario;edit:()=>void}) {
  const { a,exercise,rehearse,change,remember }=useStudio();
  const [fine,refine]=useState(false);
  const result=useMemo(() => {
    try { return {data:evaluate(a,{},fine,true,spec.id)}; }
    catch (e) { return {error:message(e)}; }
  },[a,spec.id,fine]);
  if (!spec.commands.length) return <div className="st-block st-list"><h3>{spec.name}</h3>
    <p>Choose a scheduled command or an event triggered by a measured value. Link a state to a parameter to change the simulation.</p>
    <Action onClick={edit}>Configure events</Action>
  </div>;
  if (!result.data) return <div className="st-block st-list"><p role="alert">{result.error}</p>
    <div className="st-actions"><Action onClick={edit}>Edit commands</Action>{fine && <Action onClick={() => refine(false)}>Use normal step</Action>}</div>
  </div>;
  const data=result.data,r=data.events!;
  const total=r.attempts.length;
  return <>
    <div className="st-header st-scenario-head">
      <div><h2>{r.fired} fired · {r.blocked} blocked · {total-r.fired-r.blocked} unavailable</h2>
        <p>{spec.note ?? "Commands run at sample boundaries. Each step uses the active state settings."}</p>
      </div>
      <div className="st-actions">
        <Action aria-pressed={fine} onClick={() => refine(!fine)}>{fine ? "Restore step" : "Half step"} · {reading(fine ? a.book.time.dt : data.run.dt/2,a.book.time.unit)}</Action>
        <Action onClick={() => {
          if (exercise!==spec.id) rehearse(spec.id);
          remember(undefined); change("Experiment");
        }}>Compare designs<ArrowRight /></Action>
      </div>
    </div>
    <TraceView key={spec.id+String(fine)} data={data} spec={spec} />
  </>;
}

function TraceView({data,spec}:{data:Result;spec:Scenario}) {
  const { a,report,change,notify }=useStudio();
  const events=data.events!, n=a.network!;
  const series=useChoices().vars;
  const violated=data.readings.find((v) => v.pass===false);
  const sensor=spec.commands.find((c) => "when" in c);
  const [key,plot]=useState(violated?.variable ?? (sensor && "when" in sensor ? sensor.when.path : undefined) ?? data.readings[0]?.variable ?? series[0]?.value ?? "");
  const signal=data.run.series[key] ? key : series[0]?.value ?? "";
  const [selected,pick]=useState(() => Math.max(0,events.attempts.findIndex((s) =>
    s.result==="blocked" || s.result==="unavailable" || events.missed.includes(s.command))));
  const [cursor,move]=useState<number>();
  const active=events.attempts[selected];
  const step=cursor ?? active?.step ?? 0;
  const first=Math.max(0,Math.min(selected-8,events.attempts.length-17));
  // The continuous chart shows complete samples. The log permits
  // inspecting an intermediate state between commands at one sample.
  const states=useMemo(() => {
    let prior=n.initial;
    const actions=new Map(n.actions.map((v) => [v.id,v]));
    const history:Uint8Array[]=[];
    for (const item of events.attempts) {
      if (item.result==="fired") prior=advance(prior,actions.get(item.event)!);
      history.push(prior);
    }
    return history;
  },[n,events]);
  const state=states[selected] ?? n.initial;
  const atEvent=cursor===undefined && active &&
    (events.attempts[selected-1]?.step===step || events.attempts[selected+1]?.step===step);
  function focus(i:number) {pick(i);move(undefined);}
  function seek(i:number) {
    let begin=0,end=events.attempts.length;
    while (begin<end) {
      const mid=(begin+end)>>>1;
      if (events.attempts[mid].step<=i) begin=mid+1;
      else end=mid;
    }
    pick(begin-1);move(i);
  }
  const tags=events.violations;
  const seen=tags.some((v) => v.attempt<=selected);
  const last=data.run.times.length-1;
  return <div className="st-two st-traces">
    <div>
      <div className="st-block st-signal">
        <Menu label="Measured variable" value={signal} choose={plot} options={series} />
        <span className="grow" />
        <small>{number(data.run.times.length)} samples · Δt {reading(data.run.dt,a.book.time.unit)}{spec.period && <><br />Control · {reading(spec.period,a.book.time.unit)}</>}</small>
      </div>
      <ScenarioChart data={data} signal={signal} step={step} seek={seek} />
      <div className="st-block st-loop-list">
        <div className="st-strip"><h3>Event log · {events.attempts.length}</h3>
          <div className="st-actions">
            <SurfaceButton title="Numeric scenario evidence for MLflow" onClick={async() => {
              try {
                const packet=await evidence(a,data);
                saveFile("fabric1-evidence.json",JSON.stringify(packet));
                notify("Downloaded numeric scenario evidence. Keep the index private.");
              } catch (e) { notify(message(e),true); }
            }}><Download />Evidence</SurfaceButton>
            <SurfaceButton onClick={() => saveFile(spec.id+"-events.json",JSON.stringify({scenario:spec,dt:data.run.dt,events},null,2))}><Download />Save log</SurfaceButton>
          </div>
        </div>
        {!events.attempts.length && <p>No events were triggered on this run.</p>}
        {first>0 && <SurfaceButton surface="studioRow" onClick={() => focus(first-1)}>Earlier events</SurfaceButton>}
        {events.attempts.slice(first,first+17).map((event,j) => {
          const i=first+j, cmd=spec.commands[event.command];
          const action=n.actions.find((a) => a.id===event.event)!;
          return <SurfaceButton key={i} surface="studioRow" aria-pressed={i===selected} onClick={() => focus(i)}>
            <span className="st-event-time">{reading(event.time,a.book.time.unit)}</span>
            <span className="st-clip">{action.name}<small>{action.id}</small></span>
            <span className="st-clip st-event-by">{event.observation!==undefined && "when" in cmd ?
              reading(event.observation,unitOf(a,cmd.when.path)) : <Request cmd={cmd} />}</span>
            <span className="st-verdict" data-verdict={event.result==="unavailable" || events.missed.includes(event.command) ? "fail" :
              event.result==="blocked" ? "blocked" : "fired"}>{event.result==="unavailable" ? "Unavailable" : event.result==="blocked" ? "Blocked" : "Fired"}</span>
            <ChevronRight />
          </SurfaceButton>;
        })}
        {first+17<events.attempts.length && <SurfaceButton surface="studioRow" onClick={() => focus(first+17)}>Later events</SurfaceButton>}
      </div>
    </div>
    <aside>
      <div className="st-block">
        <div className="st-strip"><h3>Event expectations</h3><Status value={events.ok} /></div>
        <p>{events.active-events.missed.length} of {events.active} met · {events.violations.length} safety {events.violations.length===1 ? "violation" : "violations"}</p>
        {events.missed.map((i) => <div key={i} className="st-result"><div>{label(spec.commands[i].expect)} {spec.commands[i].event}
          <Request cmd={spec.commands[i]} /></div><span className="st-verdict" data-verdict="fail">Missed</span></div>)}
        {tags.map((v) => <SurfaceButton key={v.rule} surface="studioRow" onClick={() => focus(v.attempt)}>
          <span className="st-clip">{n.rules.find((r) => r.id===v.rule)?.name}</span>
          <span className="st-verdict" data-verdict="fail">{reading(v.time,a.book.time.unit)}</span>
        </SurfaceButton>)}
      </div>
      <div className="st-block">
        <div className="st-strip"><h3>{cursor===undefined && selected<0 ? "Initial state" : "After "+(atEvent ? "event "+(selected+1)+" · " : "")+reading(data.run.times[step],a.book.time.unit)}</h3>
          <SurfaceButton onClick={() => seek(last)}>Final state<ChevronRight /></SurfaceButton></div>
        {n.regions.map((r) => <div className="st-result" key={r.path}><div>{r.name}<small>{r.path || "root"}</small></div>
          <strong>{r.states[state[r.index]].name}</strong></div>)}
        {active && <p>{active.event} · {active.result} at {reading(active.time,a.book.time.unit)}</p>}
        {seen && <small>A safety rule was violated at or before this time.</small>}
      </div>
      <div className="st-block st-loop-list">
        <div className="st-strip"><h3>Simulation targets</h3><span>{data.passed}/{data.tested}</span></div>
        {data.readings.map((v,i) => v.pass!==undefined && <SurfaceButton key={i} surface="studioRow" aria-pressed={signal===v.variable}
          onClick={() => { plot(v.variable); if (v.at!==undefined) seek(Math.round((v.at-data.run.times[0])/data.run.dt)); }}>
          <span className="st-clip">{v.name}<small>{reading(report?.readings[i]?.value,v.unit,true)} without events</small></span>
          <span className="st-verdict" data-verdict={v.pass?"pass":"fail"}>{reading(v.value,v.unit,true)}</span>
        </SurfaceButton>)}
        {!data.tested && <Action onClick={() => change("Checks")}>Add a measurement</Action>}
        {!!data.negatives.length && <p>{data.negatives.length} stocks below zero.</p>}
        {data.demands.filter((d) => !d.fits || d.shares.length!==d.declared).map((d) => <p key={d.id}>{d.name} needs review.</p>)}
        <p>These results cover one sampled path. Open Reachability to check all possible event orders in the state model.</p>
      </div>
    </aside>
  </div>;
}
