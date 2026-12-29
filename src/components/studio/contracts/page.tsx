"use client";

import {useRef,useState} from "react";
import {Action,Jump} from "@/components/cloud/ui";
import type {Proof} from "@/domain/studio/contracts/proof";
import {useStudio} from "../context";
import {Head,saveFile} from "../controls";
import {useContracts,type Controller} from "./control";
import {captions} from "./format";
import {Body} from "./outline";
import {Refinement} from "./track";
import {EditContracts} from "./editor";
import "./contracts.css";

function difference(before:Proof,after:Proof){
  const active=before.checks.find(x=>x.status===before.status);
  if(!active)return;
  const row=after.checks.find(x=>x.scope===active.scope&&x.part===active.part&&x.role===active.role&&x.rule.id===active.rule.id);
  if(!row||row.rule.name!==active.rule.name||row.rule.unit!==active.rule.unit)return;
  return <small>{row.rule.name} · Contract maximum {active.boundary?.value??"Held"} → {row.boundary?.value??"Held"} {row.rule.unit}</small>;
}

function Trial({c,apply}:{c:Controller;apply:()=>void}){
  const {trial,current,title}=c;
  if(!trial)return null;
  const imported=title==="Imported report";
  return <section className="st-block pc-preview" aria-label="Change preview">
    <div><h3>{title} · Preview</h3>
      <p>{imported?"Recomputed from file. Opening this model replaces the current draft.":current?
        captions[current.proof.status]+" → "+captions[trial.proof.status]+". The current model is unchanged.":"The current model is unchanged."}</p>
      {current&&!imported&&difference(current.proof,trial.proof)}
    </div>
    <div className="st-actions">
      <Action onClick={c.reset}>Discard preview</Action>
      <Action primary disabled={c.busy} onClick={apply}>{imported?"Open model":"Use in model"}</Action>
    </div>
  </section>;
}

export function ContractPage(){
  const {a,change,update,load}=useStudio();
  const c=useContracts(a.book);
  const file=useRef<HTMLInputElement>(null);
  const [editor,edit]=useState<typeof a.book>();
  const editing=editor===a.book;
  const {current,trial,busy,error}=c;
  const sheet=trial??current;
  const back=()=>document.querySelector<HTMLElement>(".pc-scroll")?.scrollTo({top:0});
  function apply(){
    if(!trial||busy)return;
    if(c.title==="Imported report"){
      load(trial.book);change("Contracts");
    }else if(!update(()=>trial.book,c.title??"Updated port contracts","Contracts",""))return;
    edit(undefined);c.reset();back();
  }
  function save(){
    if(!sheet)return;
    const {book,proof:report,refinement}=sheet;
    saveFile("fabric1-contracts.json",JSON.stringify({format:report.format,book,report,expected:report.expected,refinement}));
  }
  function open(f?:File){
    if(!f)return;
    back();
    void c.run(async()=>{
      if(f.size>3*1024*1024)throw Error("Choose a contract report up to 3 MiB.");
      return {text:await f.text()};
    },"Imported report");
  }
  const refine=(n:number)=>{
    if(!current||busy)return;
    back();
    void c.run({book:a.book,edit:{expected:current.proof.expected,refine:n}},"Refined contracts");
  };
  const run=(id:string)=>{
    if(!current||trial||busy)return;
    back();
    void c.run({book:a.book,edit:{expected:current.proof.expected,proposal:id}},"Proposed rule");
  };
  return <div className="st-scroll pc-scroll" aria-label="Port contracts" role="region" aria-busy={busy}>
    <Head title="Port contracts" detail={(sheet?.proof.nodes[0].name??a.root.name)+" · Static affine model"}>
      <Action onClick={()=>change("Structure")}>Structure</Action>
      {!trial&&!editing&&<>
        <Action disabled={busy} onClick={()=>edit(a.book)}>Edit contracts</Action>
        {current?.example&&<Action disabled={busy} onClick={()=>void c.run({book:a.book,gear:true},"South gearbox · 15% heat")}>Test gearbox</Action>}
        <Action disabled={busy} onClick={()=>file.current?.click()}>Open report</Action>
        <input hidden type="file" accept=".json,application/json" aria-label="Contract report" ref={file}
          onChange={e=>{open(e.target.files?.[0]);e.target.value="";}}/>
      </>}
      {sheet&&(!editing||trial)&&<Action disabled={busy} onClick={save}>Export report</Action>}
    </Head>
    {busy&&<div className="st-block pc-line" role="status">Checking every installed copy…<Action onClick={c.cancel}>Cancel</Action></div>}
    {error&&<div className="st-block pc-line" role="alert">{error}
      {sheet&&<Action onClick={c.reset}>Dismiss</Action>}</div>}
    {trial&&<Trial c={c} apply={apply}/>}
    {trial?.refinement&&<Refinement track={trial.refinement.track}
      retry={busy||c.title==="Imported report"||!current?undefined:refine}/>}
    {editing&&<div hidden={!!trial}><EditContracts c={c} close={()=>{edit(undefined);void c.run({book:a.book});}}/></div>}
    {sheet&&(!editing||trial)?<Body key={sheet.proof.expected+(trial?"trial":"")} proof={sheet.proof}
      tryRule={trial||busy?undefined:run} refine={trial||busy?undefined:refine}/>:!busy&&!editing&&<section className="st-block st-list">
        <h3>Check what each subsystem promises</h3>
        <p>Expose information ports and define their input and output ranges at each level. Use a feed-forward model with instantaneous linear equations and constant offsets. Each definition needs at least one output.</p>
        <div className="st-actions">
          <Jump primary href="/studio?example=powertrain&view=contracts">Open twin powertrain</Jump>
          <Action onClick={()=>void c.run({book:a.book})}>Check again</Action>
          <Action onClick={()=>change("Build")}>Edit system</Action>
        </div>
      </section>}
  </div>;
}
