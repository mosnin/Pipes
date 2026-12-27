"use client";

import { useMemo, useRef, useState } from "react";
import { Action, InputGroup, Progress } from "@/components/cloud/ui";
import { Textarea } from "@/components/ui/input";
import { Add, Dismiss } from "@/components/ui/icon";
import { studySchema, type Progress as Turn, type StudyInput } from "@/domain/studio/study";
import { unitOf } from "@/domain/studio/evaluate";
import { coolingBench } from "@/domain/studio/calibration/bench";
import { columns, parseTraces, traceText } from "@/domain/studio/calibration/table";
import { describe } from "@/domain/studio/projection";
import { Tool, message, useStudio } from "./context";
import { Conditions, rows, settings } from "./conditions";
import { Field, Head, Menu, saveFile, useChoices } from "./controls";
import { FitResults } from "./calibration-results";
import "./calibration.css";

type Props={start:(spec:StudyInput)=>Promise<boolean>;progress?:Turn;stop:()=>void};

export function Calibration({start,progress,stop}:Props) {
  const {study,a,change}=useStudio();
  const [editing,configure]=useState(false);
  const result=study?.fit?study:undefined;
  const comparing=result && !editing && !progress;
  const demo=a.book.root==="compute" && a.controls.has("rack.body.capacity") && a.controls.has("loop.transfer")
    && a.variables.has("outlet") && a.variables.has("loop.removed") && a.controls.has("speed") && a.controls.has("load");
  return <div className="fit">
    <Head title={"Calibration · "+a.root.name} detail={comparing?
      "Parameters are selected on whole design traces. Only the baseline and the frozen selection can use reserved data.":
      "Fit a model to observations. Enter absolute tolerances in the units of each signal."}>
      {progress?<><Progress value={progress.index} total={progress.total} label={progress.phase}/><Action onClick={stop}>Stop</Action></>:
       comparing?<><Action onClick={()=>configure(true)}>Edit comparison</Action>
         <Action onClick={()=>change("Experiment")}>Decision log</Action><Action onClick={()=>change("Evidence")}>Evidence</Action></>:
        <>{result && <Action onClick={()=>configure(false)}>View results</Action>}
         <Action primary type="submit" form="fit-query">Fit parameters</Action></>}
    </Head>
    {comparing?<FitResults data={result}/>:
      <FitSetup seed={result?.spec??(demo?coolingBench():undefined)} demo={demo}
        busy={!!progress} start={async spec=>{if(await start(spec))configure(false);}}/>}
  </div>;
}

function levels(s:string) {
  if(!s.trim()) throw Error("Enter one or more candidate values per parameter.");
  const values=s.trim().split(/[,\s]+/);
  if(values.some(x=>!x || !Number.isFinite(Number(x)))) throw Error("Parameter values must be finite numbers.");
  return values.map(Number);
}

function FitSetup({seed,demo,busy,start}:{seed?:StudyInput;demo:boolean;busy:boolean;start:(s:StudyInput)=>Promise<void>}) {
  const {a,exercise,notify}=useStudio();
  const choices=useChoices();
  const signals=useMemo(()=>[...a.variables.values()].filter(v=>v.part.kind!=="constant" && v.part.kind!=="cloud")
    .map(v=>({value:v.path,label:describe(a,v.path)+" · "+v.path})),[a]);
  const [axes,parameters]=useState(()=>seed?.axes?.map(v=>({path:v.path,values:v.values.join(", ")}))??
    choices.controls.slice(0,1).map(c=>({path:c.value,values:String(a.controls.get(c.value))})));
  const [channels,sensors]=useState(()=>seed?.calibration?.channels.map(c=>({path:c.path,tolerance:String(c.tolerance)}))??
    signals.slice(0,1).map(v=>({path:v.value,tolerance:"1"})));
  const [training,train]=useState(()=>rows(seed?.design??[{}]));
  const [reserve,hold]=useState(()=>rows(seed?.validation));
  const [drift,adjust]=useState(String(100*(seed?.maxDrift??.01)));
  const [scenario,select]=useState(seed?.exercise??(exercise||""));
  const [shift,timing]=useState(String(seed?.maxEventShift??a.book.time.dt));
  const [raw,advanced]=useState<string>();
  const [error,report]=useState("");
  const file=useRef<HTMLInputElement>(null);
  const meta=useMemo(()=>({channels:channels.map(c=>({...c,tolerance:Number(c.tolerance),unit:unitOf(a,c.path)})),timeUnit:a.book.time.unit}),[channels,a]);
  const [text,paste]=useState(()=>seed?.calibration?traceText(seed.calibration,seed.design?.length??1):columns(meta)+"\n");
  const design=Math.max(1,training.length);
  const measured=text.split(/\r?\n/).filter(x=>x.trim()).length-1;
  let designs=0;
  try {
    const choices=axes.map(x=>new Set(levels(x.values)));
    const baseline=axes.every((x,i)=>choices[i].has(a.controls.get(x.path)!));
    designs=choices.reduce((n,c)=>n*c.size,1)+Number(!baseline);
  } catch { /* An incomplete grid is allowed while typing. */ }
  const count=designs*design*2+Math.min(designs,2)*reserve.length*2;
  const unassigned=signals.find(s=>!channels.some(c=>c.path===s.value));
  const unused=choices.controls.find(s=>!axes.some(c=>c.path===s.value));
  const labels=(n:number,key:string)=>Array.from({length:n},(_,i)=>key+(i+1)).join(", ");
  const header=columns(meta);
  async function importFile(input?:File) {
    if(!input) return;
    try {
      if(input.size>200000) throw Error("Choose a trace file smaller than 200 kB.");
      const content=await input.text();
      parseTraces(content,meta,design,reserve.length);
      paste(content);report("");
    } catch(e){report(message(e));}
  }
  function request():StudyInput {
    if(!drift || (scenario && !shift)) throw Error("Enter numerical tolerances.");
    return {
      axes:axes.map(x=>({path:x.path,values:levels(x.values)})),paired:true,finer:true,maxDrift:Number(drift)/100,
      exercise:scenario||undefined,maxEventShift:scenario?Number(shift):undefined,
      design:training.length?settings(training):[{}],validation:settings(reserve),
      calibration:{...meta,traces:parseTraces(text,meta,design,reserve.length)}
    };
  }
  return <form id="fit-query" className="fit-layout st-two" onSubmit={e=>{
    e.preventDefault();report("");notify("");
    try{
      if(raw && raw.length>200000) throw Error("Choose a smaller comparison.");
      const spec=studySchema.parse(raw===undefined?request():JSON.parse(raw));
      if(!spec.calibration) throw Error("Include the calibration measurements.");
      void start(spec);
    }catch(e){report(message(e));}
  }}>
    <div>
      {raw===undefined && <div className="fit-counts">
        <div><small>Parameter sets</small><strong>{designs||"–"}</strong></div>
        <div><small>Signals</small><strong>{channels.length}</strong></div>
        <div><small>Readings</small><strong>{Math.max(0,measured)*channels.length}</strong></div>
        <div><small>Runs at most</small><strong data-error={count>128}>{designs?count:"–"}</strong></div>
      </div>}
      <div className="st-block st-list">
        <div className="st-strip"><h3>{raw===undefined?"Observation channels":"Study specification"}</h3>
          <Action type="button" onClick={()=>{
            if(raw!==undefined){advanced(undefined);report("");return;}
            try{advanced(JSON.stringify(request(),null,2));report("");}
            catch{
              advanced(JSON.stringify({axes:axes.map(x=>({path:x.path,values:[a.controls.get(x.path)]})),
                paired:true,finer:true,design:[{}],validation:[],calibration:{...meta,traces:[]}},null,2));
              report("The form is incomplete. Paste a full specification or fill in this template. Discard JSON to recover your entries.");
            }
          }}>{raw===undefined?"Edit JSON":"Discard JSON"}</Action>
        </div>
        {error && <p role="alert" ref={n=>{n?.scrollIntoView({block:"nearest"});}}>{error}</p>}
        {raw!==undefined?<InputGroup label="Edit calibration and cases"><Textarea density="compact" rows={25}
          aria-label="Calibration JSON" value={raw} onChange={e=>advanced(e.target.value)}/></InputGroup>:<>
          {channels.map((s,i)=><div key={i} className="fit-channel">
            <Menu label={"Signal "+(i+1)} value={s.path}
              options={signals.map(x=>({...x,disabled:channels.some((k,j)=>j!==i && k.path===x.value)}))}
              choose={path=>sensors(channels.map((v,k)=>i===k?{...s,path}:v))}/>
            <Field label={"Tolerance "+(i+1)+" · "+(unitOf(a,s.path)||"unitless")} type="number" min={1e-12} required
              value={s.tolerance} onChange={e=>sensors(channels.map((v,k)=>i===k?{...s,tolerance:e.target.value}:v))}/>
            <Tool title={"Remove signal "+(i+1)} onClick={()=>sensors(channels.filter((_,j)=>i!==j))}><Dismiss/></Tool>
          </div>)}
          {!signals.length && <p>Define a time-varying part before fitting data.</p>}
          <Action disabled={!unassigned || channels.length>=8} onClick={()=>unassigned && sensors([...channels,{path:unassigned.value,tolerance:"1"}])}><Add/>Signal</Action>
        </>}
      </div>
      {raw===undefined && <div className="st-block st-list">
        <div className="st-strip"><h3>Observed traces</h3>
          <div className="st-actions">
            <input hidden ref={file} type="file" accept=".csv,.tsv,.txt,text/csv" aria-label="Choose trace file" onChange={e=>{
              void importFile(e.target.files?.[0]);e.target.value="";
            }}/>
            <Action onClick={()=>file.current?.click()}>Import table</Action>
            <Action onClick={()=>saveFile("fabric1-template.csv",header+"\n","text/csv")}>Template</Action>
            <Action onClick={()=>{
              try {
                const traces=parseTraces(text,meta,design,reserve.length);
                saveFile("fabric1-observations.csv",traceText({...meta,traces},design),"text/csv");
              }catch(e){report(message(e));}
            }}>Export CSV</Action>
          </div>
        </div>
        {demo && <p>The rack example starts with synthetic readings. The temperature and heat rejection signals use different units.</p>}
        <InputGroup label="CSV or tab-separated readings" description={"Design "+labels(design,"D")+(reserve.length?" · Reserved "+labels(reserve.length,"V"):" · No reserved traces")}>
          <Textarea data-trace="" aria-label="Observed readings" density="compact" rows={12} value={text} spellCheck={false} onChange={e=>paste(e.target.value)}/>
        </InputGroup>
        <small>Expected header · {header}</small>
        <small>Time {a.book.time.start}–{a.book.time.stop} {a.book.time.unit} in increments of {a.book.time.dt}. Enter increasing times within each trace. Keep all readings for one condition in the same group.</small>
        <p>Fit locally before sharing. Recording a study or exporting evidence includes your numeric measurements.</p>
      </div>}
    </div>
    <aside className="st-block st-list">
      {raw===undefined?<><h3>Parameters to fit</h3>
        {axes.map((x,i)=><div key={i} className="st-axis">
          <div className="st-strip"><small>Parameter {i+1}</small>
            <Tool title={"Remove parameter "+(i+1)} onClick={()=>parameters(axes.filter((_,j)=>i!==j))}><Dismiss/></Tool></div>
          <Menu label={"Control "+(i+1)} value={x.path}
            options={choices.controls.map(o=>({...o,disabled:axes.some((s,k)=>k!==i && s.path===o.value)}))}
            choose={path=>parameters(axes.map((v,k)=>i===k?{path,values:String(a.controls.get(path))}:v))}/>
          <Field label={"Values "+(i+1)} required value={x.values}
            onChange={e=>parameters(axes.map((v,k)=>i===k?{...x,values:e.target.value}:v))}/>
        </div>)}
        <Action disabled={!unused || axes.length>=6} onClick={()=>unused && parameters([...axes,{path:unused.value,values:String(a.controls.get(unused.value))}])}><Add/>Parameter</Action>
        <small>The comparison includes the installed values. Use commas to list alternatives.</small>
        <h3>Operating conditions</h3>
        <p>Reserve an entire run at a different setting. Both resolutions must match every signal within tolerance.</p>
        <Conditions kind="Design" cases={training} set={train} axes={axes}/>
        <Conditions kind="Reserved" cases={reserve} set={hold} axes={axes}/>
        {!!a.book.scenarios?.length && <Menu label="Scenario" value={scenario} choose={select}
          options={[{value:"",label:"No scenario"},...a.book.scenarios.map(s=>({value:s.id,label:s.name}))]}/>}
        {scenario && <Field type="number" min={0} label="Maximum event shift" value={shift} onChange={e=>timing(e.target.value)}/>}
        <Field label="Maximum drift (%)" type="number" min={0} max={200} required value={drift} onChange={e=>adjust(e.target.value)}/>
        {count>128 && <p role="alert">Reduce the grid or number of traces to stay within 128 runs.</p>}
      </>:<p>The JSON request replaces the visible form for this comparison. Discard it to return to the form.</p>}
      <Action type="submit" disabled={busy} primary>Run calibration</Action>
    </aside>
  </form>;
}
