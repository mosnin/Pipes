"use client";

import {useEffect,useRef,useState} from "react";
import {useAction,useCloud} from "@/components/cloud/data";
import {Action,canEdit} from "@/components/cloud/ui";
import {useShell} from "@/components/shell/preferences";
import {planDigest} from "@/domain/cloud/measurement-plan";
import {canonicalJson} from "@/domain/runs/version";
import {fromFit,type Decision} from "@/domain/studio/decision/simulate";
import type {StudyRecord} from "@/domain/studio/release";
import {message,useStudio} from "./context";

function compatible(record:StudyRecord|undefined,saved:string|undefined,spec:Decision) {
  if(!saved || !record?.study.fit || record.release!==saved)return;
  try{
    if(canonicalJson(fromFit(record.study))===canonicalJson(spec.worlds))return record.id;
  }catch{return;}
}

export function DispatchButton({open,toggle}:{open:boolean;toggle:()=>void}) {
  const {role}=useShell(),{guest}=useCloud();
  if(!guest&&!canEdit(role))return null;
  return <Action primary={!open} aria-expanded={open} onClick={toggle}>{open?"Close setup":"Create system"}</Action>;
}

export function DispatchDecision({spec,readings}:{spec:Decision;readings:number}){
  const {save,saved,dirty,record}=useStudio();
  const {go,guest}=useCloud();
  const {submit,error,busy}=useAction();
  const [issue,warn]=useState("");
  const [check,setCheck]=useState(true);
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const study=compatible(record,saved,spec);
  async function create(){
    if(!saved||dirty||busy)return;
    try{
      warn("");
      const basis=check?study:undefined;
      const expected=await planDigest(saved,spec,basis);
      if(!mounted.current)return;
      const {worlds:_worlds,...rest}=spec;
      const draft=await submit("measurements",{request:{
        source:saved,expected,...(basis?{spec:rest,study:basis}:{spec})
      }});
      if(mounted.current && draft)go("/systems?version="+draft.id);
    }catch(e){warn(message(e));}
  }
  return <section className="st-block st-list dm-handoff" aria-label="Create measurement system">
    <h3>Turn the plan into a team project</h3>
    <p>Start from all {spec.worlds.length} models. Each observer reports one existing reading with an independent trial and evidence reference.
      Fabric1 selects the next task. A person reviews the evidence.</p>
    {readings>0 && <p>{readings===1?"The reading in this session will stay here.":"All "+readings+" readings in this session stay here."} Each project needs fresh evidence.</p>}
    <small>{guest?"Sample workspace. Save the source and rehearse in this tab.":"Save the source for your workspace."} The new system is a draft. Review worker costs and time estimates before publishing.</small>
    {study && <div className="st-actions"><Action aria-pressed={check} onClick={()=>setCheck(!check)}>
      {check?"Using saved calibration":"Use saved calibration"}</Action><small>Recheck every model against this study.</small></div>}
    {saved && !dirty?<Action key="create" primary onClick={create} disabled={!!busy}>{busy?"Rechecking…":"Draft measurement system"}</Action>:
      <Action key="save" onClick={()=>save("")}>Save source</Action>}
    {(issue||error) && <p role="alert">{issue||error}</p>}
  </section>;
}
