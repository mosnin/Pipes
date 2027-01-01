"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { PreviewPane } from "./review";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { defaultReading, type Comparison, type Entry } from "@/domain/studio/sharing/compare";
import { applySplit } from "@/domain/studio/sharing/editing";
import { storageTree, arrangement } from "@/domain/studio/sharing/partition";
import { handles } from "@/domain/studio/sharing/model";
import { join, parentOf } from "@/domain/studio/format";
import { prettyUnit } from "@/domain/studio/evaluate";
import { Field, saveFile, toggleList } from "../controls";
import { useStudio, message, number, reading as quantity } from "../context";
import { Ownership } from "./tree";
import { EditStorage } from "./editor";
import "./storage.css";

const timeSteps=["Model step","Half step"] as const;
type Resolution=typeof timeSteps[number];
function ResolutionControl({value,choose}:{value:Resolution;choose:(v:Resolution)=>void}){
  return toggleList(timeSteps,value,choose,"Integration step");
}
const delta=(n:number|undefined)=>n===undefined?"–":(n>0?"+":"")+number(n);
const status=(item:Entry)=>item.status==="measured"?"Balanced":item.status;

function Designs({data,index,choose}:{
  data:Comparison;index:string;choose:(id:string)=>void;
}){
  const {a}=useStudio();
  const selected=data.entries.find(x=>x.index===index);
  const result=selected?.result;
  const unit=prettyUnit(data.unit);
  const metric=prettyUnit(data.metric?.unit);
  const high=Math.max(...data.entries.map(t=>Math.abs(t.result?.value??0)));
  const title=data.metric?.name??"Reading";
  return <section className="ss-results" aria-label="Storage comparisons">
    <div className="ss-row ss-head">
      <h3>{data.entries.length} of {data.total} arrangements</h3>
      <small>Step {quantity(data.dt,a.book.time.unit)} · {data.simulations} runs</small>
      <SurfaceButton surface="balanceLink" onClick={()=>saveFile("storage-"+data.id.slice(3,13)+".json",JSON.stringify(data,(k,v)=>k==="detail"?undefined:v,2))}>
        Export JSON
      </SurfaceButton>
    </div>
    <div className="ss-roll">
      <table aria-label="Arrangement results" data-reading={!!data.metric}>
        <thead><tr><th>Design</th><th>Stocks</th><th className="ss-extra">Start · {unit}</th><th className={data.metric?"ss-extra":undefined}>Final · {unit}</th>
          {data.metric&&<><th title={title}><span className="ss-extra">{title}</span><span className="ss-mini">Value</span>{metric&&" · "+metric}</th><th className="ss-extra">Change</th></>}<th>Targets</th><th className="ss-extra">Inventory</th></tr></thead>
        <tbody>{data.entries.map(item=>{
          const r=item.result;
          return <tr key={item.index} data-chosen={item.index===index}>
            <th scope="row"><SurfaceButton surface="stockDesign" aria-pressed={item.index===index}
              aria-label={"Inspect design "+item.index} onClick={()=>choose(item.index)}>
              {item.index==="0"?"Current":"#"+item.index}{item.status!=="measured"&&<span className="ss-mini" title={status(item)}> !</span>}
            </SurfaceButton></th>
            <td>{item.banks}</td><td className="ss-extra">{number(r?.opening)}</td><td className={data.metric?"ss-extra":undefined}>{number(r?.closing)}</td>
            {data.metric&&<><td title={String(r?.value??"")}><div className="ss-bar">
              <span style={{width:(high?100*Math.abs(r?.value??0)/high:0)+"%"}}/>{number(r?.value)}</div></td>
              <td className="ss-extra">{delta(item.delta)}</td></>}
            <td data-warn={!!r&&r.tested!==r.passed}>{r?r.passed+"/"+r.tested:"–"}</td>
            <td className="ss-extra" data-warn={item.status!=="measured"}>{status(item)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    {selected&&<div className="ss-selection" aria-live="polite">
      <div className="ss-row">
        <b>{index==="0"?"Current arrangement":"Design "+index}</b>
        <span>{selected.banks} physical · {selected.parked} idle</span>
      </div>
      {selected.reason&&<p role="alert">{selected.reason}</p>}
      {result&&<>
        <p className="ss-mini">Storage {number(result.opening)} → {number(result.closing)} {unit} · {status(selected)}{data.metric&&" · Change "+delta(selected.delta)+" "+metric}</p>
        <p>Whole system including transit · {number(result.systemOpening)} → {number(result.systemClosing)} {unit}.
          {selected.status==="different opening"?" Opening inventory differs. No like-for-like comparison.":""}
          {result.tested>result.passed?" "+(result.tested-result.passed)+" targets missed.":""}
          {result.warnings?" "+result.warnings+" model warnings.":""}
          {result.shortages?" "+result.shortages+" capacity issues.":""}
          {result.eventsOk===false?" Scenario failed.":""}
        </p>
        {index!=="0"&&<p>Using a design changes the local draft. Idle stocks start empty. Undo restores the previous structure.</p>}
      </>}
    </div>}
  </section>;
}

function Study({stock,selected,choose,bar}:{bar:ReactNode;stock:string;selected:string;choose:(v:string)=>void}){
  const {a,exercise,scope,update}=useStudio();
  const [index,setIndex]=useState("0");
  const [from,start]=useState("0");
  const [reading,metric]=useState(defaultReading(a));
  const [time,step]=useState<typeof timeSteps[number]>("Model step");
  const [data,show]=useState<Comparison>();
  const [busy,wait]=useState(false);
  const [error,warn]=useState("");
  const task=useRef<Worker|null>(null);
  useEffect(()=>()=>{task.current?.terminate();task.current=null;},[]);
  function stop(){
    task.current?.terminate();task.current=null;wait(false);
  }
  function reset(){stop();show(undefined);warn("");setIndex("0");start("0");}
  const tree=useMemo(()=>storageTree(a,stock),[a,stock]);
  const total=String(tree.count);
  const plan=arrangement(tree,BigInt(index));
  const result=data?.entries.find(x=>x.index===index)?.result;
  const large=tree.count>BigInt(8);
  const component=parentOf(stock);
  function compare(next=from){
    stop();warn("");
    try{
      const worker=new Worker(new URL("./worker.ts",import.meta.url),{type:"module"});
      task.current=worker;wait(true);
      worker.onerror=e=>{if(worker===task.current){warn(e.message||"Could not start the simulation.");stop();}};
      worker.onmessage=({data:d}:{data:{result?:Comparison;reason?:string}})=>{
        if(worker!==task.current)return;
        stop();
        if(d.result){
          show(d.result);start(d.result.from);
          setIndex(d.result.entries.some(x=>x.index===index)?index:d.result.from);
        }else warn(d.reason??"Could not run comparison.");
      };
      worker.postMessage({book:a.book,request:{stock,from:next,reading,locations:true,finer:time==="Half step",expected:data?.id},exercise:exercise||undefined});
    }catch(e){warn(message(e));stop();}
  }
  async function install(t:Entry){
    if(!t.id||!data||t.status!=="measured"||busy)return;
    wait(true);warn("");
    try{
      const next=await applySplit(a,{stock,index:t.index,source:data.source,expected:t.id});
      update(()=>next.book,"Using storage design "+t.index,"Sharing",component||scope.path);
    }catch(e){warn(message(e));}finally{wait(false);}
  }
  const preview=data?.entries.find(t=>index!=="0"&&t.index===index);
  return <>
    <div className="ss-main">
    {bar}
    <div className="ss-row ss-caption">
      <h3>{index==="0"?"Installed stock":"Design "+index+" · preview"}</h3>
      <span>{plan.active.length} physical · {total.length<14?total:total.length+" digits in"} arrangements</span>
      {a.book.root==="grid"&&stock==="energy"&&<span>Ideal sharing within each bank · no line limits</span>}
    </div>
    {(index==="0"||result)&&<Ownership tree={tree} plan={plan} result={result} selected={selected} choose={choose}/>}
    <section className="ss-experiment" aria-label="Compare arrangements">
      <div className="ss-row">
        {a.goals.length>0&&<Select size="sm" variant="quiet" aria-label="Measurement" value={String(reading)}
          onValueChange={v=>{reset();metric(Number(v));}}
          options={a.goals.map((g,i)=>({value:String(i),label:g.name+" · "+g.variable}))}/>}
        <ResolutionControl value={time} choose={v=>{reset();step(v);}}/>
        {(large||data?.next)&&<Field label="Start at" value={from} inputMode="numeric" onChange={e=>start(e.target.value)} maxLength={511}/>}
        <div className="ss-row ss-end">
          {data?.next&&<Action disabled={busy} onClick={()=>compare(data.next)}>Next</Action>}
          {busy?<Action onClick={stop}>Cancel comparison</Action>:<Action primary onClick={()=>compare()}>Compare arrangements</Action>}
        </div>
      </div>
      {busy&&<p role="status">Checking inventory and simulating designs…</p>}
      {error&&<p role="alert">{error}</p>}
      {!data&&<p>Keep the owner or separate its children at each junction. All designs use the same demand, settings and clock. Unequal starting totals are flagged.</p>}
    </section>
    {data&&<Designs data={data} index={index} choose={setIndex}/>}
    </div>
    {preview&&data?<PreviewPane data={data} item={preview} focus={selected} close={()=>{setIndex("0");start("0");}}
      busy={busy} apply={()=>install(preview)}/>:<EditStorage selected={selected} choose={choose}/>}

  </>;
}

export function Sharing(){
  const {a,scope,change}=useStudio();
  const owners=[...(a.sharing?.byOwner.keys()??[])];
  const first=scope.definition.parts.find(p=>p.kind==="stock");
  const local=join(scope.path,first?.id??"@");
  const [owner,pick]=useState(owners.find(p=>parentOf(p)===scope.path)??a.sharing?.members.get(local)?.owner??owners[0]);
  const [selected,choose]=useState(scope.path?local:owner??local);
  const possible=useMemo(()=>[...a.scopes.values()].filter(s=>handles(a,s).length),[a]);
  const bar=<div className="ss-row ss-top">
        <h2>Shared stocks</h2>
        {owners.length>1?<Select aria-label="Physical stock" size="sm" variant="quiet" value={owner}
          options={owners.map(p=>({value:p,label:p}))} onValueChange={v=>{pick(v);choose(v);}}/>:<span>{owner}</span>}
        <SurfaceButton surface="balanceLink" onClick={()=>change("Balance")}>Material balance</SurfaceButton>
      </div>;
  return <section className="ss" aria-label="Shared stocks">
    {owner?<Study key={owner} bar={bar} stock={owner} selected={selected} choose={choose}/>:<>
      <div className="ss-main">{bar}
      <section className="ss-start">
        <h3>Connect child stocks</h3>
        <p>Use one physical quantity across multiple systems. Pair an inflow and an outflow on each child stock and select the parent that holds the opening inventory.</p>
        {possible.map(s=><SurfaceButton key={s.path} surface="studioRow" onClick={()=>choose(join(s.path,s.definition.parts.find(p=>p.kind==="stock")?.id??"@"))}>
          {s.path||s.name} · {handles(a,s).length} available
        </SurfaceButton>)}
        {!possible.length&&<Action onClick={()=>change("Build")}>Edit ports</Action>}
        <Action onClick={()=>change("Library")}>Browse example systems</Action>
      </section>
      </div>
      <EditStorage selected={selected} choose={choose}/>
    </>}
  </section>;
}
