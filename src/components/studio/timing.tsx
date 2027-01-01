"use client";

import { useMemo, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { within } from "@/domain/studio/format";
import { evaluate } from "@/domain/studio/evaluate";
import { releaseId } from "@/domain/studio/release";
import { monitor } from "@/domain/studio/temporal/monitor";
import { review, type TimingSummary } from "@/domain/studio/temporal/summary";
import { importTrace, simulationInput, traceFile, traceLimit, type TimedInput } from "@/domain/studio/temporal/telemetry";
import { CheckTabs } from "./checks";
import { message, reading, useStudio } from "./context";
import { Head, Menu, saveFile, toggleList } from "./controls";
import { Badge } from "./timing-chart";
import { ContractEditor } from "./timing-editor";
import { Inspection } from "./timing-inspect";
import "./timing.css";

const clocks=["Model step","Half step"] as const;

export function Timing() {
  const {a,scope,report,error,exercise,rehearse,focusTiming,timingPath,change}=useStudio();
  const [editor,edit]=useState<"new"|"edit">();
  const [input,setInput]=useState<TimedInput>();
  const [problem,show]=useState("");
  const [index,stop]=useState(Infinity);
  const [grid,switchGrid]=useState<typeof clocks[number]>("Model step");
  const [opened,files]=useState(false);
  const file=useRef<HTMLInputElement>(null);
  const ref=useRef<HTMLDivElement>(null);
  const items=a.timing;
  const unit=a.book.time.unit;
  const program=items?.find(p=>p.path===timingPath) ?? items?.find(p=>within(p.scope,scope.path)) ?? items?.[0];
  const result=useMemo(()=>{
    try {
      if (input) return {trace:input};
      if (!a.timing?.length) return {};
      const data=grid==="Half step" ? evaluate(a,{},true,false,exercise || undefined) : report;
      if (!data) return {error};
      return {trace:simulationInput(a,data,""),cached:data.timing};
    } catch (e) { return {error:message(e)}; }
  },[a,input,exercise,grid,report,error]);
  const {trace}=result;
  const through=trace ? Math.min(index,trace.through) : 0;
  const computed=useMemo(()=>{
    if (!program || !items || !trace) return {};
    try {
      const tape=monitor(program,trace,through);
      const summaries=through===trace.through && result.cached ? result.cached :
        items.map(p=>review(p===program ? tape : monitor(p,trace,through)));
      return {tape,summaries};
    } catch(e) { return {error:message(e)}; }
  },[program,items,trace,through,result]);
  const {tape,summaries}=computed;
  const selected=summaries?.find(s=>s.path===program?.path);
  const full=through===trace?.through;
  const fail=(e:unknown)=>show(message(e));
  const reset=()=>{ stop(Infinity);show(""); };
  const scroll=()=>ref.current?.scrollTo(0,0);
  async function load(source?:File) {
    if (!source) return;
    try {
      if (source.size>traceLimit) throw new Error("Use a file of up to 4 MiB.");
      const data=await importTrace(a,await source.text());
      reset(); setInput(data); files(false);
    } catch(e) { fail(e); }
  }
  async function download() {
    if (!trace) return;
    try {
      const source=await releaseId(a.book);
      saveFile("fabric1-signals.json",JSON.stringify(traceFile(a,{...trace,source},through)));
      show("");
    } catch(e) { fail(e); }
  }
  function select(path:string) {focusTiming(path);show("");}
  const numPassed=summaries?.filter(r=>r.status==="pass").length ?? 0;
  const label=summaries ? numPassed+" of "+summaries.length+" passed" : "Timing contracts";
  return <div className="st-scroll tt" ref={ref}>
    <CheckTabs/>
    {program && !editor ? <div className="st-block tt-bar">
        <div className="tt-title">
          <h2>{label}</h2>
          <small>{input ? "Imported · "+input.origin : "Simulation"}{trace && " · Δt "+reading(trace.dt,unit)}</small>
        </div>
        {!input && a.book.scenarios?.length ? <Menu label="Scenario" value={exercise}
          options={[{value:"",label:"No scenario"},...a.book.scenarios.map(s=>({value:s.id,label:s.name}))]}
          choose={id=>{ rehearse(id);reset(); }}/> : null}
        {input ? <Action onClick={()=>{setInput(undefined);reset();}}>Return to simulation</Action> :
          toggleList(clocks,grid,v=>{switchGrid(v);reset();},"Simulation clock")}
        <div className="st-actions">
          <Action aria-pressed={opened} onClick={()=>files(!opened)}>Signal files</Action>
          <Action onClick={()=>edit("new")}>New contract</Action>
          <Action primary onClick={()=>{edit("edit"); scroll();}}>Edit contract</Action>
        </div>
      </div> : !editor ? <Head title="Timing contracts" detail="Add limits and deadlines to any level of this system.">
        <Action primary onClick={()=>edit("new")}>New contract</Action>
      </Head> : null}
    {editor ? <ContractEditor current={editor==="edit" ? program : undefined} done={()=>edit(undefined)}/> :
      !program ? <div className="st-block st-list"><h3>Time-dependent requirements</h3>
        <p>Set a limit over a time window or require a response after a change. A contract on a shared system runs separately in every instance.</p>
        <p>Start with the limit or response template. For an example with recurring sensor events, open Drive transfer timing from the library.</p>
      </div> : <>
      {opened && <div className="st-block st-list">
        <div className="st-strip"><h3>Signal files</h3><div className="st-actions">
          <Action disabled={!trace || trace.dt!==a.book.time.dt} onClick={download}>Export signals</Action>
          <input type="file" ref={file} hidden accept=".json,application/json" aria-label="Timed signals file"
            onChange={e=>{ void load(e.target.files?.[0]); e.target.value=""; }}/>
          <Action onClick={()=>file.current?.click()}>Load signals</Action>
        </div></div>
        <p>Export the observed prefix at the model step. To inspect measurements, use the same release, units and sample interval.
          Replace values and set origin to measured. Imports stay here and never change the simulation or experiments.</p>
      </div>}
      {(problem || computed.error || result.error) && <div className="st-block" role="alert">{problem || computed.error || result.error}</div>}
      {items && (items.length<=8 ? <div className="tt-contracts">
        {items.map((p,i)=><SurfaceButton key={p.path} aria-pressed={program===p} aria-label={"Inspect contract "+p.path}
          onClick={()=>select(p.path)}>
          <span>{p.contract.name}</span>
          <span><small>{p.path}</small>{summaries && <Badge state={summaries[i].status}/>}</span>
        </SurfaceButton>)}
      </div> : <div className="st-block">
        <Menu label="Contract" value={program.path} choose={select}
          options={items.map((p,i)=>({value:p.path,label:(summaries?.[i]?.status ?? "–")+" · "+p.path+" · "+p.contract.name}))}/>
      </div>)}
      {selected && tape && <div className="st-block tt-current">
        <div className="tt-current-key">
          <strong>{program.contract.name}</strong>
          <small>{program.contract.rows.length} rows · horizon {reading(tape.trace.dt*program.horizon,unit)}</small>
        </div>
        <Summary data={selected} previous={grid==="Half step" && !input && full ?
          report?.timing?.find(s=>s.path===program.path) : undefined}/>
        {trace && <div className="tt-prefix">
          <div><label htmlFor="tt-stop">Observed through {reading(trace.start+through*trace.dt,unit)}</label>
            {full ? <small>{through+1} samples</small> : <SurfaceButton onClick={reset}>Full trace</SurfaceButton>}</div>
          <Input id="tt-stop" type="range" min={0} max={trace.through} step={1} value={through} density="compact"
            aria-label="Last observed tick" onChange={e=>stop(Number(e.target.value))}/>
        </div>}
        {!input && <Action onClick={()=>change("Experiment")}>Compare designs</Action>}
      </div>}
      {tape && <Inspection key={JSON.stringify([program.path,exercise,grid,!!input])} t={tape} stop={stop} reset={reset} fail={fail}/>}
      <div className="st-block st-list">
        <p>These results hold at sampled times only. A contract starts at the first sample. Open means the answer still depends on future data.
          Untested means a condition never fired.</p>
      </div>
    </>}
  </div>;
}

function Summary({data,previous}:{data:TimingSummary;previous?:TimingSummary}) {
  return <div className="tt-summary">
    <Badge state={data.status}/>
    <small>{data.activated>0 ? data.activated+" activations · "+data.failures+" failed" :
      data.inactive.length ? data.inactive.length+" inactive" : "At start"}</small>
    {previous && <small>Model step · {previous.status} · {previous.activated} activations</small>}
  </div>;
}
