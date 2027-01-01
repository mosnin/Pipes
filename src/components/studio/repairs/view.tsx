"use client";

import {calculation} from "@/components/studio/calculation";

import {useEffect,useMemo,useRef,useState} from "react";
import {canonicalJson} from "@/domain/runs/version";
import {Action} from "@/components/cloud/ui";
import {Download} from "@/components/ui/icon";
import {dispatcher,repairSchema,type RepairModel} from "@/domain/studio/repairs/model";
import {exampleRepair} from "@/domain/studio/repairs/example";
import {message,useStudio} from "../context";
import {Head,saveFile,toggleList} from "../controls";
import {useCloud} from "@/components/cloud/data";
import {RatePanel} from "./rates/view";
import {OutageStudy} from "./outage/view";
import {Editor} from "./editor";
import {States} from "./states";
import {Overview,Summary,Ledger} from "./report";
import {amount,pct,time} from "./plot";
import type {Job,Reply,Result} from "./worker";
import "./repairs.css";

const tabs=["Outages","Budgets","Rate evidence","State explorer","Activity","Compare runs"] as const;
type Tab=typeof tabs[number];
type Row=Pick<Result["record"],"digest"|"model"|"summary">;

export function Repairs({previous,keep}:{previous?:RepairModel;keep:(s:RepairModel)=>void}){
  const {a,scope}=useStudio();
  const path=scope.path;
  const initial=useMemo(()=>{
    try{return {seed:exampleRepair(a,path)};}
    catch(e){return {error:message(e)};}
  },[a,path]);
  if(!initial.seed)return <p role="alert" className="frr-padded frr-alert">{initial.error}</p>;
  return <Desk seed={initial.seed} previous={previous} keep={keep}/>;
}
function Desk({previous,keep,seed}:{previous?:RepairModel;keep:(s:RepairModel)=>void;seed:ReturnType<typeof exampleRepair>}){
  const {a,scope}=useStudio();
  const path=scope.path;
  const initial=previous??seed.model;
  const auto=!!previous||seed.example;
  const [editing,edit]=useState(!auto);
  const [model,setModel]=useState(initial);
  const [task,queue]=useState<Job|null>(auto?{model:initial}:null);
  const [review,setReview]=useState(0);
  const [state,select]=useState(0);
  const [file,result]=useState<Result>();
  const {params}=useCloud();
  const [page,visit]=useState<Tab>(()=>params.get("report")==="rates"?"Rate evidence":["outage","tracking"].includes(params.get("report")??"")?"Budgets":"Outages");
  const [error,warn]=useState("");
  const [history,remember]=useState<Row[]>([]);
  const input=useRef<HTMLInputElement>(null);
  const working=!!task&&!file;
  const r=useMemo(()=>{
    if(!file)return;
    const {study}=file,{counts,ordering}=study.index;
    return {...study,index:{...study.index,dispatch:dispatcher(counts,ordering,study.index.model.crews)}};
  },[file]);

  function run(m:RepairModel,check?:File){
    warn("");edit(false);visit("Outages");result(undefined);setModel(m);queue({model:m,check});
  }
  async function load(f:File){
    warn("");
    if(f.size>4*1024*1024)return warn("Load inputs or a policy under 4 MiB.");
    try{
      const v=JSON.parse(await f.text()),checked=v?.format==="fabric1.repair-policy.v1";
      const q=repairSchema.safeParse(checked?v.model:v);
      if(!q.success)return warn("Select a repair policy or valid study inputs. Check "+(q.error.issues[0]?.path.join(".")||"the root")+".");
      if(checked&&v.path!==path)return warn("Open the original system boundary before checking this policy.");
      run(q.data,checked?f:undefined);
    }catch{warn("Choose a JSON file containing repair inputs or a saved policy.");}
  }
  useEffect(()=>{
    if(!task)return;
    let active=true;
    const worker=calculation<Reply>(()=>new Worker(new URL("./worker.ts",import.meta.url),{type:"module"}));
    function stop(msg:string){
      queue(null);warn(msg);edit(true);
    }
    worker.onerror=reason=>{if(active)stop(reason);};
    worker.onmessage=({data}:MessageEvent<Reply>)=>{
      if(!active)return;
      if("error" in data)return stop(data.error);
      const {model,digest,summary}=data.record;
      setReview(model.reviews);select(data.study.index.initial);result(data);keep(model);
      remember(rows=>[{model,digest,summary},...rows.filter(v=>v.digest!==digest)].slice(0,12));
      queue(null);
    };
    worker.start({book:a.book,path,job:task});
    return ()=>{active=false;worker.terminate();};
  },[task,path,a.book,keep]);

  return <div className="frr-board" data-repair-study="">
    <Head title={"Repair planning · "+scope.name}
      detail="Choose a repair priority at each review to reduce expected downtime.">
      {!editing&&file&&<Action onClick={()=>edit(true)}>Edit study</Action>}
      {!working&&<Action onClick={()=>input.current?.click()}>Load or verify</Action>}
      {!editing&&file&&page!=="Budgets"&&page!=="Rate evidence"&&<Action onClick={()=>saveFile("fabric1-repair-policy.json",JSON.stringify(file.record,null,2))}><Download/>Export policy</Action>}
      <input hidden type="file" accept="application/json,.json" ref={input} onChange={e=>{
        const f=e.target.files?.[0];e.target.value="";if(f)void load(f);
      }}/>
      {working&&<Action onClick={()=>{queue(null);edit(true);}}>Cancel</Action>}
    </Head>
    {error&&<p className="frr-padded frr-alert" role="alert">{error}</p>}
    {working&&<p role="status" className="frr-padded">Checking priorities and replaying the forecast…</p>}
    {editing?<Editor model={model} cancel={file?()=>{warn("");edit(false);}:undefined} apply={m=>run(m)}/>:
    r&&file&&<>
      {file.verified!==undefined&&<p role="status" className={"frr-padded"+(file.verified?"":" frr-alert")}>
        {file.verified?"Every saved field matches this replay.":"The saved policy differs. All results below were recomputed from its inputs."}
      </p>}
      <div className="frr-padded frr-line frr-params">
        <div className="frr-parts">
          <span>{r.index.causes} causes</span><span>{r.index.states.toLocaleString("en-US")} states</span>
          <span>{r.index.model.crews} {r.index.model.crews===1?"crew":"crews"}</span>
          <span>{r.index.model.reviews===1?"One review":r.index.model.reviews+" reviews · "+time(r.index.dt)+" apart"}</span>
          <span>{time(r.index.model.hours)} horizon</span>
        </div>
        <span>{seed.example&&canonicalJson(r.index.model)===canonicalJson(seed.model)?"Synthetic rates":"Study inputs"}</span>
      </div>
      {page!=="Budgets"&&page!=="Rate evidence"&&<Summary r={r}/>}
      {toggleList(tabs,page,visit,"Repair planning")}
      {page==="Outages"&&<Overview r={r} at={review} select={setReview} inspect={s=>{select(s);visit("State explorer");}}/>}
      {page==="Budgets"&&<OutageStudy key={file.record.digest} r={r} tracking={params.get("report")==="tracking"}
        auto={seed.example&&canonicalJson(r.index.model)===canonicalJson(seed.model)}
        apply={crews=>run({...r.index.model,crews})}/>}
      {page==="Rate evidence"&&<RatePanel key={file.record.ref} index={r.index} request={file.record.ref}
        demo={seed.example&&canonicalJson(r.index.model)===canonicalJson(seed.model)} apply={model=>run(model)}/>}
      {page==="State explorer"&&<States r={r} step={Math.min(r.index.model.reviews-1,review)}
        chooseStep={setReview} state={state} select={select}/>}
      {page==="Activity"&&<Ledger r={r} digest={file.record.digest}/>}
      {page==="Compare runs"&&<div className="frr-history frr-padded">
        <div className="frr-line">
          <div><h3>Compare assumptions</h3><p>Up to 12 distinct plans at this boundary during this visit. Export a policy before leaving.</p></div>
          <div className="st-actions">
            <Action disabled={model.crews===1} onClick={()=>run({...model,crews:model.crews-1})}>Remove crew</Action>
            <Action disabled={model.crews>=r.index.causes} onClick={()=>run({...model,crews:model.crews+1})}>Add crew</Action>
            <Action disabled={model.reviews===1} onClick={()=>run({...model,reviews:1})}>One review</Action>
            <Action disabled={model.reviews>24} onClick={()=>run({...model,reviews:model.reviews*2})}>Double reviews</Action>
          </div>
        </div>
        {history.map(({model:m,summary:s,digest})=>{
          const v=s.afterInspection;
          return <div key={digest} className="frr-comparison" data-teams={m.crews} data-periods={m.reviews}>
            <div><strong>{m.crews} {m.crews===1?"crew":"crews"} · {m.reviews} {m.reviews===1?"review":"reviews"}</strong>
              <small>{time(m.hours)} · {digest.slice(0,13)}</small></div>
            <div><small>Down</small>{amount(v.minutes)} min</div>
            <div><small>At end</small>{pct(v.downAtEnd)}</div>
            <div><small>Queue</small>{amount(v.queuedPartHours)} part-h</div>
            <div><small>Busy</small>{amount(v.activeCrewHours)} crew-h</div>
            <Action disabled={digest===file.record.digest} onClick={()=>run(m)}>
              {digest===file.record.digest?"Current":"Reopen"}
            </Action>
          </div>;
        })}
        <p>Check the horizon, rates, priorities and starting counts before comparing plans. An extra crew may reduce downtime while using more labor.</p>
      </div>}
    </>}
    <div className="frr-padded frr-foot"><p>Independent exponential clocks. Repairs can be interrupted immediately at no cost. Every review sees all faults. This model cannot dispatch a crew.</p></div>
  </div>;
}
