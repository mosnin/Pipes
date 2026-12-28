"use client";

import {useMemo,useState} from "react";
import useSWR from "swr";
import type {Overview} from "@/domain/cloud/overview";
import type {Version,Report,VersionInfo} from "@/domain/cloud/records";
import type {Limits} from "@/domain/cloud/stress/assess";
import {inventory,librarySources,batchFrom,type Candidate} from "@/domain/cloud/stress/library";
import type {Batch} from "../../../../integrations/fabric1/batch.mjs";
import {Input,Textarea} from "@/components/ui/input";
import {workspaceHeaders} from "@/lib/workspace-request";
import {Action,Filter,InputGroup,Jump,Modes,Notice,Section,short} from "../ui";
import {useCloud} from "../data";
import {StudyLimits} from "./study-form";

export type BatchProps={data:Overview;source?:Version;report?:Report};
type Menu="tree"|"library"|"json";
type Header=Pick<VersionInfo,"id"|"name"|"evaluationId"|"state">;
const matches=(c:Candidate,query:string)=>[c.name,c.version,c.report,c.state,...c.paths.map(p=>p.path)]
  .some(s=>s?.toLocaleLowerCase().includes(query.toLocaleLowerCase()));

function Sources({items,selection,change,fresh,edit}:{
  items:Candidate[];selection:string[];change:(ids:string[])=>void;fresh:boolean;edit:boolean
}){
  const [query,set]=useState("");
  const rows=items.filter(c=>matches(c,query.trim()));
  const eligible=rows.filter(c=>c.report||edit);
  const taken=selection.filter(id=>!eligible.some(c=>c.version===id));
  return <>
    <div className="batch-tools">
      <Filter label="Find a version or path" value={query} change={set}/>
      <div className="cloud-actions">
        <Action disabled={!eligible.length||taken.length+eligible.length>32}
          onClick={()=>change([...taken,...eligible.map(c=>c.version)])}>{query?"Select matches":"Select all"}</Action>
        <Action disabled={!selection.length} onClick={()=>change([])}>Clear</Action>
      </div>
    </div>
    <div role="group" aria-label="System versions" className="batch-pick">
      {rows.map(item=>{
        const {name,version,paths,report,state}=item;
        const checked=selection.includes(version);
        return <label key={version} data-picked={checked}>
          <Input density="compact" type="checkbox" checked={checked}
            aria-label={name+" "+short(version)} disabled={(!checked&&selection.length>=32)||(!edit&&!report)}
            onChange={()=>change(checked?selection.filter(v=>v!==version):[...selection,version])}/>
          <span><strong>{name}</strong>
            <small>{short(version)} · {state??"Outside recent versions"} · {report&&!fresh?"Report "+short(report):edit?"New report":"Report required"}</small>
            {item.role==="assembly"&&<small>Whole system</small>}
            {!!paths.length&&<small>{paths.map(p=>p.path+(p.adapted?" (adapted)":"")).join(" · ")}</small>}
          </span>
          <span className="batch-id">{item.id}</span>
        </label>;
      })}
      {!rows.length&&<div className="handoff-content"><p>{query?"No versions match.":"No versions available yet."}</p></div>}
    </div>
  </>;
}

export function useBatchForm({data,source,report}:BatchProps,range:Limits,edit:boolean){
  const {read,guest}=useCloud();
  const workspace=data.workspace.id;
  // Freeze the visible catalogue while reviewing the assignment. A live
  // update must never replace the selected report or reorder a pending run.
  const [catalog]=useState(()=>({versions:data.versions,reports:data.reports}));
  const [tree]=useState(()=>source&&report?inventory(source,report,catalog.versions):[]);
  const [library]=useState(()=>librarySources(catalog.versions,catalog.reports));
  const missing=tree.filter(c=>!c.state).map(c=>c.version);
  const extra=useSWR(missing.length&&tree.length<=32?["batch-releases",workspace,report?.id,missing]:null,async()=>{
    const headers:Header[]=[];
    for(let start=0;start<missing.length;start+=4){
      await Promise.all(missing.slice(start,start+4).map(async id=>{
        if(!guest&&workspaceHeaders()["X-Fabric-Workspace"]!==workspace)throw new Error("check_workspace");
        const v=await read("/api/cloud?version="+encodeURIComponent(id)) as Version;
        if(v.id!==id)throw new Error("check_version");
        headers.push({id,state:v.state,evaluationId:v.evaluationId,name:v.plan.name});
      }));
    }
    return headers;
  },{shouldRetryOnError:false,revalidateOnFocus:false,revalidateOnReconnect:false,revalidateIfStale:false});
  const resolved=extra.data&&source&&report?inventory(source,report,[...catalog.versions,...extra.data]):tree;
  const [mode,select]=useState<Menu>(source?"tree":"library");
  const [limits,adjust]=useState(range);
  const [selected,pick]=useState<string[]>();
  const [fresh,evaluate]=useState(false);
  const [raw,text]=useState("");
  const [error,note]=useState("");
  const [reading,busy]=useState(false);
  const input=useMemo(()=>{try{return JSON.parse(raw) as unknown;}catch{return;}},[raw]);
  const candidates=mode==="tree"?resolved:library;
  const ids=selected??(mode==="tree"&&resolved.length<=32?
    resolved.filter(i=>i.report).map(i=>i.version):[]);
  const items=candidates.filter(i=>ids.includes(i.version));
  const assignment=mode==="json"?input:batchFrom(items,limits,fresh);
  const loading=reading||mode==="tree"&&extra.isLoading;
  function show(other:Menu){
    select(other);pick(undefined);evaluate(false);
  }
  function load(value:Batch){
    text(JSON.stringify(value));show("json");note("");
  }
  async function readFile(file:File){
    busy(true);text("");note("");
    try{
      if(file.size>524288)throw new Error();
      const data=await file.text();JSON.parse(data);text(data);
    }catch{note("Use a JSON batch up to 512 KiB.");}
    finally{busy(false);}
  }
  const choices:[Menu,string][]=[["library","Workspace"],["json","JSON"]];
  if(source)choices.unshift(["tree","Assembly"]);
  const fields=<>
    <Section title="Study sources" actions={mode!=="json"&&<small>{items.length} of {candidates.length} selected</small>}>
      <div className="handoff-content">
        <Modes<Menu> label="Study sources" choices={choices} value={mode} onSelect={show}/>
        {mode==="tree"&&<>
          <p>Check the whole system and each original version on its own. Repeated versions count once. Local adaptations run only in the whole system.</p>
          {extra.error&&<Notice>Some releases could not be read. Check access and review each missing report.</Notice>}
          {extra.isLoading&&<p role="status">Reading pinned releases…</p>}
        </>}
        {mode==="library"&&<p>Choose recent versions. Each uses its review report or the latest listed report when available.</p>}
        {mode!=="json"&&candidates.length>32&&<Notice role="status">Choose up to 32 versions. Larger sets require separate study plans.</Notice>}
        {mode==="json"&&<>
          <InputGroup label="Import batch">
            <Input type="file" density="compact" accept="application/json,.json" disabled={reading}
              onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)void readFile(file);}}/>
          </InputGroup>
          <InputGroup label="Batch JSON" description="Inspect each goal, component and version. You control all permissions here.">
            <Textarea rows={13} density="code" spellCheck={false} value={raw} disabled={reading} maxLength={524288}
              onChange={e=>{text(e.target.value);note("");}}/>
          </InputGroup>
          {error&&<Notice>{error}</Notice>}
        </>}
      </div>
      {mode!=="json"&&<>
        <Sources key={mode} items={candidates} selection={ids} change={pick} fresh={fresh} edit={edit}/>
        <div className="handoff-content">
          {edit&&<Modes label="Scheduling reports" choices={[["reuse","Use saved reports"],["new","Evaluate all"]]}
            value={fresh?"new":"reuse"} onSelect={v=>evaluate(v==="new")}/>}
          {edit&&(fresh||items.some(i=>!i.report))&&<p>New reports use 256 trials, balanced scheduling and seed 73231. Use JSON for custom settings.</p>}
          {report&&<div className="cloud-actions"><Jump href={"/evaluations?report="+report.id}>Source report</Jump>
            <Jump href={"/systems?version="+report.version}>Inspect system</Jump></div>}
        </div>
      </>}
    </Section>
    {mode!=="json"&&<StudyLimits limits={limits} adjust={adjust} range={range}/>}
  </>;
  const labels=new Map([...library,...resolved].map(c=>[c.version,c]));
  return {fields,assignment,loading,load,labels,mode,empty:mode==="json"?!raw:!items.length};
}
