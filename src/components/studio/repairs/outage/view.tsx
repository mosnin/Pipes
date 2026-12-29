"use client";

import {calculation} from "@/components/studio/calculation";

import {useEffect,useMemo,useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Study} from "@/domain/studio/repairs/forecast";
import type {Result} from "@/domain/studio/repairs/outage/report";
import {degrees} from "@/domain/studio/repairs/outage/distribution";
import {outageReport} from "../../../../../integrations/fabric1/outages.mjs";
import {useStudio} from "../../context";
import {Field,Menu,saveFile,toggleList} from "../../controls";
import {amount,pct} from "../plot";
import type {Reply,Selection,Work} from "./worker";
import {RiskPlot,Comparison,History} from "./plot";
import {Tracking} from "./track";
import "./outage.css";

const panels=["Budget","By inspection","Checks","MLflow"] as const;
type Panel=typeof panels[number];
type Run={settings:Selection;data:Result};
type Request={settings:Selection};
const crewLabel=(n:number)=>n+" crew"+(n===1?"":"s");
const number=(s:string)=>s.trim()?Number(s):NaN;

export function OutageStudy({r,auto,tracking,apply}:{r:Study;auto:boolean;tracking:boolean;apply:(n:number)=>void}){
  const {a}=useStudio();
  const {path,model,causes,policies}=r.index;
  const horizon=model.hours*60;
  const [draft,setBudget]=useState(String(Math.min(model.limitMinutes??35,horizon)));
  const [threshold,setTolerance]=useState("20");
  const [level,quantile]=useState("95");
  const [crews,staff]=useState(String(model.crews));
  const [rule,choose]=useState("responsive");
  const [degree,precision]=useState("8");
  const [panel,show]=useState<Panel>(tracking?"MLflow":"Budget");
  const [entries,record]=useState<Run[]>([]);
  const [index,select]=useState(0);
  const [against,compare]=useState(-1);
  const [task,queue]=useState<Request|null>(auto?{settings:{rule,degree:8,crews:model.crews}}:null);
  const [error,warn]=useState("");
  const [note,report]=useState("");
  const options=[{label:"After inspection",value:"responsive"},...policies.map(p=>({label:p.name,value:p.id}))];
  const name=(s:Selection)=>crewLabel(s.crews)+" · "+options.find(v=>v.value===s.rule)!.label+
    (model.reviews===1?"":" · D"+s.degree);
  const rows=entries.map(e=>({title:name(e.settings),data:e.data.states.at(-1)!}));
  const current=entries[index];
  const comparison=rows[against];
  const target={budget:number(draft),allowed:number(threshold)/100,level:Number(level)/100};
  const invalid=!(target.budget>=0&&target.budget<=horizon)?"Choose a budget between 0 and "+amount(horizon)+" minutes.":
    !(target.allowed>=0&&target.allowed<=1)?"Choose a probability between 0 and 100%.":"";
  const settings={rule,degree:Number(degree),crews:number(crews)};
  const valid=Number.isInteger(settings.crews)&&settings.crews>=1&&settings.crews<=causes;
  const choice=useMemo(()=>entries.findIndex(e=>e.settings.crews===number(crews)&&e.settings.rule===rule&&
    (model.reviews===1||e.settings.degree===Number(degree))),[entries,crews,rule,model.reviews,degree]);
  useEffect(()=>{
    if(!task)return;
    const worker=calculation<Reply>(()=>new Worker(new URL("./worker.ts",import.meta.url),{type:"module"}));
    let active=true;
    const stop=(reason:string)=>{warn(reason);queue(null);};
    worker.onerror=reason=>{if(active)stop(reason);};
    worker.onmessage=({data}:MessageEvent<Reply>)=>{
      if(!active)return;
      if("error" in data)return stop(data.error);
      const run={settings:task.settings,data:data.result};
      const next=[run,...entries].slice(0,10);
      record(next);select(0);
      compare(entries.length&&index+1<next.length?index+1:-1);
      queue(null);show(p=>p==="MLflow"?p:"Budget");report("");
    };
    const work:Work={book:a.book,model,path,settings:task.settings};
    worker.start(work);
    return ()=>{active=false;worker.terminate();};
  },[a.book,model,path,task,entries,index]);
  function pick(i:number){
    if(i===index||task)return;
    warn("");
    if(i===against||against===-1)compare(index);
    select(i);report("");
    const next=entries[i].settings;
    choose(next.rule);precision(String(next.degree));staff(String(next.crews));
  }
  function run(next:Selection){
    const known=entries.findIndex(v=>v.settings.rule===next.rule&&v.settings.crews===next.crews&&
      (v.settings.degree===next.degree||model.reviews===1));
    warn("");report("");
    if(known>=0){pick(known);show(p=>p==="MLflow"?p:"Budget");return;}
    staff(String(next.crews));queue({settings:next});
  }
  async function verify(file:File){
    const id=current.data.record.reference;
    try{
      if(file.size>256*1024)throw Error();
      await outageReport(JSON.parse(await file.text()),id);
      report("Matches recalculation · "+id.slice(0,16));
    }catch{report("This file does not match the selected curve · "+id.slice(0,16));}
  }
  return <section className="fob" aria-label="Outage budgets">
    <div className="frr-padded fob-setup">
      <div className="frr-line">
        <div><h3>Outage budget</h3><p>How often will total downtime exceed the target?</p></div>
        <a className="ref" href="https://docs.admetos.si/pipes/outage-risk" target="_blank" rel="noreferrer">Method and limits</a>
      </div>
      <div className="fob-fields" aria-busy={!!task}>
        <Field label="Budget, min" type="number" min={0} max={horizon} value={draft} onChange={e=>setBudget(e.target.value)}/>
        <Field label="Risk limit, %" type="number" min={0} max={100} value={threshold} onChange={e=>setTolerance(e.target.value)}/>
        <Menu label="Percentile" value={level} choose={quantile} options={["50","75","90","95","99","99.9"]}/>
        <Field label="Crews to test" type="number" step="1" min={1} max={causes} value={crews}
          disabled={!!task} onChange={e=>staff(e.target.value)}/>
        <Menu label="Priority" options={options} value={rule} choose={choose} disabled={!!task}/>
        {model.reviews!==1&&<Menu label="Curve degree" options={degrees.map(String)}
          value={degree} choose={precision} disabled={!!task}/>}
        {task?<Action onClick={()=>queue(null)}>Cancel</Action>:
          <Action primary onClick={()=>run(settings)} disabled={!valid||choice===index&&!!current}>
            {choice===index&&current?"Up to date":choice>=0?"Show curve":"Evaluate"}</Action>}
      </div>
      {!!invalid&&<p className="frr-alert" role="alert">{invalid}</p>}
      {!valid&&<p className="frr-alert" role="alert">Choose a whole number of crews from 1 to {causes}.</p>}
      {!!error&&<p className="frr-alert" role="alert">{error}</p>}
      {task?<p role="status">Calculating time spent down · {name(task.settings)}…</p>:
        !current?<p>Evaluate the selected staffing level and priority to inspect the distribution.</p>:
        <div className="frr-line">
          <span>Showing <strong>{rows[index].title}</strong>
            {choice!==index?" · Selection changed":""}</span>
          <div className="st-actions">
            <Action disabled={current.settings.crews>=causes} onClick={()=>run({...current.settings,crews:current.settings.crews+1})}>Test one more crew</Action>
            {current.settings.rule==="responsive"&&current.settings.crews!==model.crews&&
              <Action onClick={()=>apply(current.settings.crews)}>Use in repair study</Action>}
            <Action onClick={()=>saveFile("fabric1-outage-curve.json",JSON.stringify(current.data.record,null,2))}>Export curve</Action>
          </div>
        </div>}
    </div>
    {current&&!invalid&&<>
      {toggleList(panels,panel,show,"Outage report")}
      {panel==="Budget"&&<RiskPlot primary={rows[index]} compare={comparison} setting={target} change={n=>setBudget(String(n))}/>}
      {panel==="By inspection"&&<div className="frr-padded">
        <h3>Downtime accumulated at each review</h3>
        <p>Each reading uses the policy selected for the full shift. The final reading is at the end of the shift.</p>
        <History states={current.data.states} setting={target}/>
      </div>}
      {panel==="Checks"&&<div className="frr-padded fob-checks">
        <h3>Numerical checks</h3>
        <div className="fob-stats">
          <div>Clock counts <strong>{current.data.quote.terms}</strong></div>
          <div>Curve degree <strong>{current.data.record.degree}</strong></div>
          <div>Omitted probability ≤ <strong>{current.data.checks.truncation.toExponential(3)}</strong></div>
          <div>Projection residual <strong>{current.data.checks.residual.toExponential(3)}</strong></div>
          <div>Probability margin <strong>{pct(current.data.record.error)}</strong></div>
          <div>Forecast difference <strong>{current.data.checks.maxDifference.toExponential(3)}</strong></div>
        </div>
        <p>The curve area and the first interruption are compared with the separate mean forecast. The margin accounts for omitted clock counts, the measured curve residual and a numerical allowance. It excludes input uncertainty.</p>
        <div className="fob-ref"><span>Repair policy</span><code>{current.data.record.policy}</code>
          <span>Curve reference</span><code>{current.data.record.reference}</code></div>
        <label className="cloud-field">Check exported curve
          <input type="file" aria-label="Check exported curve" accept=".json,application/json"
            onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)void verify(file);}}/>
        </label>
        {note.endsWith(current.data.record.reference.slice(0,16))&&<p role="status">{note}</p>}
      </div>}
      {panel==="MLflow"?<Tracking entries={entries.map((e,i)=>({title:rows[i].title,record:e.data.record})).reverse()}
        target={target} busy={!!task}/>:<div className="frr-padded">
        <div className="frr-line">
          <h3>Staffing and priority comparisons</h3>
          <small>Last ten calculations in this view</small>
        </div>
        <Comparison rows={rows} selected={index} reference={against} setting={target} pick={pick}
          show={i=>compare(i===against?-1:i)}/>
        <p>After inspection chooses priorities to minimize the mean. A fixed rule can have a different chance of severe downtime. Compare the same horizon, rates and starting faults.</p>
      </div>}
    </>}
  </section>;
}
