"use client";

import {useMemo,useState} from "react";
import type {Overview} from "@/domain/cloud/overview";
import type {Report} from "@/domain/cloud/records";
import {objectives,type Objective} from "@/domain/cloud/evaluation";
import {policySchema} from "@/domain/cloud/plan";
import {defaultLimits,type Limits as Range} from "@/domain/cloud/stress/assess";
import {checkMix,type Triple} from "@/domain/cloud/stress/geometry";
import {Components} from "../design";
import {Limits} from "../composer";
import {Action,InputGroup,Jump,Modes,Notice,Section,short,time} from "../ui";
import {Input,Textarea} from "@/components/ui/input";
import {Select} from "@/components/ui/select";
import type {StudyRequest} from "../../../../integrations/fabric1/study.mjs";

export type Start="report"|"version"|"design"|"json";
const defaultSeed=73231;
export const comparisonQuery=(count?:number)=>count?"&comparisons="+count:"";
export function comparisonCount(params:URLSearchParams){
  if(!params.has("comparisons"))return undefined;
  const n=params.get("comparisons")??"";
  return /^\d{1,2}$/.test(n)&&Number(n)>=2&&Number(n)<=64?Number(n):NaN;
}
export function linkToStudy(id:string,{mix,shift,comparisons}:Range){
  return "/evaluations?report="+encodeURIComponent(id)+"&view=agent&mix="+mix.join(",")+"&shift="+shift+comparisonQuery(comparisons);
}
export function fromLink(params:URLSearchParams):Range|undefined{
  const comparisons=comparisonCount(params);
  if(Number.isNaN(comparisons))return;
  if(!params.has("mix")&&!params.has("shift"))return {...defaultLimits(),comparisons};
  const mix=params.get("mix")?.split(",").map(s=>/^\d{1,3}$/.test(s)?Number(s):NaN) as Triple;
  const shift=params.get("shift");
  if(!shift||!/^\d{1,3}$/.test(shift))return;
  try{checkMix(mix,Number(shift));return {mix,shift:Number(shift),comparisons};}
  catch{return;}
}
export function StudyLimits({limits,adjust,range}:{limits:Range;adjust:(value:Range)=>void;range:Range}){
  function update(i:1|2,value:number){
    const mix:Triple=[...limits.mix];
    mix[i]=Math.max(0,Math.min(100,Math.round(value)));
    const j=i===1?2:1;
    mix[j]=Math.min(100-mix[i],mix[j]);
    mix[0]=100-mix[1]-mix[2];
    adjust({...limits,mix});
  }
  return <Section title="Operating range" actions={<Action onClick={()=>adjust({...defaultLimits(),comparisons:range.comparisons})}>Reset range</Action>}>
      <div className="cloud-form cloud-pad">
        <div className="mix-inputs">
          <label>Slow (%)<Input type="number" min={0} max={100} density="compact" value={limits.mix[1]} onChange={e=>update(1,Number(e.target.value))}/></label>
          <label>Outage (%)<Input type="number" min={0} max={100} density="compact" value={limits.mix[2]} onChange={e=>update(2,Number(e.target.value))}/></label>
          <label>Shift (pp)<Input type="number" min={0} max={100} density="compact" value={limits.shift} onChange={e=>adjust({...limits,shift:Number(e.target.value)})}/></label>
        </div>
        <small>Normal service accounts for {limits.mix[0]}%. The shift is the maximum share that may move between conditions, in percentage points.</small>
      </div>
    </Section>;
}
export function useStudyForm(data:Overview,report:Report|undefined,range:Range,edit:boolean){
  const [mode,select]=useState<Start>(report||!edit?"report":"version");
  const [id,reportId]=useState(report?.id??data.reports[0]?.id??"");
  const [version,versionId]=useState(report?.version??data.versions.find(v=>v.state!=="retired")?.id??"");
  const [options,settings]=useState({trials:256,seed:defaultSeed,objective:"balanced" as Objective});
  const [policy,configure]=useState(()=>policySchema.parse({}));
  const [limits,adjust]=useState(range);
  const [name,setName]=useState("");
  const [goal,setGoal]=useState("");
  const [checks,setChecks]=useState("");
  const [systems,pick]=useState<string[]>([]);
  const [raw,text]=useState("");
  const [importError,note]=useState("");
  const [loading,busy]=useState(false);
  const imported=useMemo(()=>{
    if(!raw)return;
    try{return JSON.parse(raw) as unknown;}
    catch{return;}
  },[raw]);
  const entry=report?.id===id?report:data.reports.find(r=>r.id===id);
  const candidates=data.versions.filter(v=>v.state!=="retired");
  const library=candidates.filter(v=>v.state==="published");
  const reportOptions=data.reports.map(r=>({value:r.id,label:(data.versions.find(v=>v.id===r.version)?.name??short(r.version))+" · "+time(r.createdAt)+" · "+short(r.id)}));
  if(report&&!reportOptions.some(r=>r.value===report.id))
    reportOptions.unshift({value:report.id,label:"Scheduling report · "+short(report.id)});
  const instructions=checks.split("\n").map(i=>i.trim()).filter(Boolean);
  const design={name:name.trim(),goal:goal.trim(),systems,policy,...(instructions.length?{checks:instructions}:{})};
  const input:unknown=mode==="json"?imported:{
    format:"fabric1.study.v1",...limits,
    ...(mode==="report"?{source:{report:id,version:entry?.version}}:
      {source:mode==="version"?{version}:{design},options})
  };
  async function read(file:File){
    busy(true);note("");text("");
    try{
      if(file.size>256*1024)throw new Error();
      text((await file.text()).trim());
    }catch{note("Open a study request of at most 256 KB.");}
    finally{busy(false);}
  }
  function load(request:StudyRequest){
    text(JSON.stringify(request,null,2));select("json");note("");
  }
  const choices:[Start,string][]=[["report","Report"],["json","JSON"]];
  if(edit)choices.unshift(["design","Goal"],["version","Version"]);
  const fields=<div>
    <Section title="Starting point">
      <div className="cloud-form cloud-pad">
        <Modes<Start> label="Start from" choices={choices} value={mode} onSelect={select}/>
        {mode==="design"&&<>
          <InputGroup label="Name"><Input density="compact" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></InputGroup>
          <InputGroup label="Goal"><Textarea density="compact" rows={3} maxLength={1200} value={goal} onChange={e=>setGoal(e.target.value)}/></InputGroup>
          <Components label="Reuse published systems" chosen={systems} change={pick}
            options={library.map(v=>({label:v.name+" · "+short(v.id),value:v.id}))}/>
          <InputGroup label="Independent checks" description="One per line. Leave empty for suggested checks.">
            <Textarea density="compact" rows={3} maxLength={3000} value={checks} onChange={e=>setChecks(e.target.value)}/>
          </InputGroup>
          <details className="mix-example"><summary>Design limits</summary>
            <Limits policy={policy} change={p=>configure({...policy,...p})}/>
          </details>
        </>}
        {mode==="version"&&<>
          <InputGroup label="System version">
            <Select aria-label="System version" size="sm" options={candidates.map(v=>({value:v.id,label:v.name+" · "+short(v.id)}))}
              value={version} disabled={!candidates.length} placeholder="Choose a version" onValueChange={versionId}/>
          </InputGroup>
          {!candidates.length&&<Jump href="/systems?design=1">Build from a goal</Jump>}
          {version&&<div className="cloud-actions"><Jump href={"/systems?version="+version}>Inspect version</Jump></div>}
        </>}
        {mode==="report"&&<>
          <InputGroup label="Scheduling report">
            <Select aria-label="Scheduling report" size="sm" disabled={!reportOptions.length} options={reportOptions}
              placeholder="Choose a report" value={id} onValueChange={reportId}/>
          </InputGroup>
          {entry?<div className="cloud-actions">
            <Jump href={"/evaluations?report="+entry.id}>Read report</Jump>
            <Jump href={"/systems?version="+entry.version}>Inspect version</Jump>
          </div>:<small>No reports yet. Evaluate a system first.</small>}
        </>}
        {mode==="json"&&<>
          <InputGroup label="Request or checkpoint">
            <Input density="compact" type="file" accept="application/json,.json" disabled={loading} onChange={e=>{
              const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)void read(file);
            }}/>
          </InputGroup>
          <InputGroup label="Study JSON" description="Review all inputs before running. Import only a request or a saved checkpoint.">
            <Textarea density="code" rows={12} spellCheck={false} disabled={loading} value={raw} maxLength={262144}
              onChange={e=>{text(e.target.value);note("");}}/>
          </InputGroup>
          {importError&&<Notice>{importError}</Notice>}
        </>}
      </div>
    </Section>
    {(mode==="design"||mode==="version")&&<Section title="Scheduling experiment">
      <div className="cloud-form cloud-pad">
        <InputGroup label="Objective">
          <Select aria-label="Objective" size="sm" value={options.objective}
            options={objectives.map(v=>({value:v,label:v[0].toUpperCase()+v.slice(1)}))}
            onValueChange={v=>settings({...options,objective:v as Objective})}/>
        </InputGroup>
        <div className="cloud-duo">
          <InputGroup label="Trials"><Input density="compact" type="number" min={48} max={384} value={options.trials}
            onChange={e=>settings({...options,trials:Number(e.target.value)})}/></InputGroup>
          <InputGroup label="Seed"><Input density="compact" type="number" min={0} max={4294967295} value={options.seed}
            onChange={e=>settings({...options,seed:Number(e.target.value)})}/></InputGroup>
        </div>
        <small>Use 48–384 trials and the seed agreed before the study. The stress test uses separate cases.</small>
      </div>
    </Section>}
    {mode!=="json"&&<StudyLimits limits={limits} adjust={adjust} range={range}/>}
  </div>;
  return {input,mode,fields,load,loading,empty:mode==="json"&&!raw,limits};
}
