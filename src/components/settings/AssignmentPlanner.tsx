"use client";

import {useRef,useState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import type {planAccess} from "@/lib/protocol/access";
import {assignment,canonical,finding,inventory,limits,type Inventory,type Assignment,type AssignmentBook,type AssignmentCheck} from "../../../integrations/fabric1/assignment.mjs";
import {CheckRow} from "./check-row";
import "./assignment.css";

type Props={book:AssignmentBook;expanded?:boolean;plan:ReturnType<typeof planAccess>;tools?:string[];apply?:(assignment:Assignment)=>void};
const fmt=(n:number)=>n.toLocaleString("en-US");
const label=(key:string)=>key[0].toUpperCase()+key.slice(1).replaceAll("-"," ");
const MAX_FILE=16384;
const time=(at:number)=>new Date(at).toISOString().replace("T"," ").replace(/\.\d+Z$/," UTC");

function download(plan:Assignment){
  const url=URL.createObjectURL(new Blob([JSON.stringify(plan,null,2)+"\n"],{type:"application/json"}));
  const link=document.createElement("a");
  link.href=url;
  link.download="assignment.json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

async function identify(value:unknown){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical(value)));
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
}

function CatalogCheck({book,mode,report,update,filter,show}:{
  book:AssignmentBook;mode:Assignment["mode"];report?:Inventory;update:(r?:Inventory)=>void;filter:boolean;show:(v:boolean)=>void
}){
  const file=useRef<HTMLInputElement>(null);
  const sequence=useRef(0);
  const [error,invalid]=useState(false);
  function clear(){
    sequence.current++;invalid(false);update();show(false);
  }
  async function inspect(data:File){
    clear();
    const id=sequence.current;
    try{
      if(data.size>MAX_FILE)throw Error();
      const result=inventory(book,JSON.parse(await data.text()),await identify(book));
      if(sequence.current!==id)return;
      if(!result)throw Error();
      update(result);
    }catch{if(sequence.current===id)invalid(true);}
  }
  return <details className="as-catalog">
    <summary>Compare an installation{report?" · "+report[mode]+" of "+report.skills+" skills":""}</summary>
    <input ref={file} hidden type="file" aria-label="Catalog report" accept=".json,application/json" onChange={e=>{
      const data=e.target.files?.[0];e.target.value="";if(data)void inspect(data);
    }}/>
    {!report&&<><p>Use the downloaded kit to compare tool names and effects with a saved public manifest, or check definitions through your account. Only load the local report.</p>
      <code>node client.mjs manifest &lt; admetos-app.json &gt; installation.json</code>
      <code>FABRIC_PROFILE=full node client.mjs coverage &gt; coverage.json</code>
    </>}
    <div className="ag-buttons">
      <Button type="button" size="xs" variant="secondary" onClick={()=>file.current?.click()}>Load catalog report</Button>
      {report&&<Button type="button" size="xs" variant="ghost" onClick={clear}>Remove report</Button>}
    </div>
    {error&&<p role="alert">Use a catalog report from this kit.</p>}
    {report&&<div className="as-report">
      <strong>{report.source} · {report.matched} of {report.required} {report.source==="Manifest"?"declarations":"definitions"} match</strong>
      <p>{report.read} skills with read tools listed · {report.task} with every tool listed · {report.changed.length} changed</p>
      <p>{report.source==="Manifest"?"Compares names and effects only. Inputs and access remain unknown.":"Compares visible definitions. Membership, limits and approval still apply."}</p>
      <p>Unsigned report · {time(report.checkedAt)}</p>
      <CheckRow label="Only matching skills" checked={filter} onToggle={()=>show(!filter)}/>
    </div>}
  </details>;
}

function Check({value}:{value:Assignment}){
  const file=useRef<HTMLInputElement>(null);
  const sequence=useRef(0);
  const [record,set]=useState<AssignmentCheck|"invalid">();
  async function inspect(data:File){
    const id=++sequence.current;
    set(undefined);
    try {
      if(data.size>MAX_FILE)throw Error();
      const hash=await identify(value);
      const report=finding(value,JSON.parse(await data.text()),hash);
      if(id===sequence.current)set(report??"invalid");
    }catch {if(id===sequence.current)set("invalid");}
  }
  return <details className="as-check">
    <summary>Check a connection</summary>
    <p>Run this in the downloaded kit with the intended account. Load only the resulting report here. Keep credentials in your terminal.</p>
    <code>node client.mjs check &lt; assignment.json &gt; check.json</code>
    <input hidden ref={file} type="file" aria-label="Assignment report" accept=".json,application/json" onChange={e=>{
      const data=e.target.files?.[0];e.target.value="";if(data)void inspect(data);
    }}/>
    <Button type="button" size="xs" variant="secondary" onClick={()=>file.current?.click()}>Load check.json</Button>
    {record==="invalid"?<p role="alert">Use the check for these exact skills, mode and kit version.</p>:record&&
      <div aria-live="polite" className="as-report">
        <strong>{record.connection} · {record.status==="blocked"?"Blocked":"Definitions match"}</strong>
        <p>{record.matched} of {record.required} matched · {record.requests} {record.requests===1?"request":"requests"} · {fmt(record.resultBytes)} result bytes</p>
        {!!record.missing.length&&<p>Unavailable or restricted · {record.missing.join(", ")}</p>}
        {!!record.changed.length&&<p>Changed definitions · {record.changed.join(", ")}</p>}
        {record.extra===undefined?<p>Only requested definitions checked. Admetos controls access separately.</p>:
          record.extra>0?<p>Direct grant lists {record.extra} extra. Choose a narrower grant.</p>:<p>No other tools listed.</p>}
        <p>Checked {time(record.checkedAt)} · Unsigned. This cannot authorize a call.</p>
      </div>}
  </details>;
}

function Summary({value,plan,tools,book,apply,report}:Props&{value:Assignment;report?:Inventory}){
  const absent=value.mcpTools.filter(t=>report?.missing.includes(t));
  const changed=value.mcpTools.filter(t=>report?.changed.includes(t));
  const allowed=plan.allowed.map(row=>row.name);
  const missing=value.mcpTools.filter(t=>!allowed.includes(t));
  const extra=allowed.filter(t=>!value.mcpTools.includes(t));
  const aligned=!!tools&&!missing.length&&!extra.length&&tools.length===allowed.length&&
    canonical([...plan.capabilities].sort())===canonical(value.capabilities);
  const byteLabel=fmt(value.descriptorBytes);
  return <div className="as-result">
    <div className="as-line"><strong>{value.mcpTools.length} {value.mcpTools.length===1?"tool":"tools"} · {value.changes.length} can change data</strong><span>{byteLabel} bytes</span></div>
    <div className="as-tools">{value.mcpTools.map(k=><div key={k}>
      <code>{k}</code><span>{book.tools[k].effect}</span>
      <small>{missing.includes(k)?"Missing":"In grant"}</small>
    </div>)}</div>
    <code>{value.capabilities.join(" · ")}</code>
    {value.capabilities.includes("systems:write")&&<p role="status">A tool needs broad write access. Retain the exact MCP restriction.</p>}
    {!!value.omitted.length&&<details>
      <summary>{value.omitted.length} {value.omitted.length===1?"change excluded":"changes excluded"}</summary>
      <code>{value.omitted.join(", ")}</code>
    </details>}
    {report&&<div className="as-observation" aria-live="polite">
      {absent.length>0&&<p>Missing from {report.source} · {absent.join(", ")}</p>}
      {changed.length>0&&<p>Changed in {report.source} · {changed.join(", ")}</p>}
      {!absent.length&&!changed.length&&<p>{report.source} · All required {report.source==="Manifest"?"declarations":"definitions"} match</p>}
    </div>}
    <p aria-live="polite">{aligned?"Matches the selected MCP grant.":<>Grant comparison · {missing.length} missing · {extra.length} extra{!tools?" · REST enabled":""}{!missing.length&&!extra.length&&tools?" · Check capabilities":""}</>}</p>
    <div className="ag-buttons">
      {apply&&<Button type="button" variant="primary" size="sm" disabled={aligned} onClick={()=>apply(value)}>Use exact tools</Button>}
      <Button type="button" variant="secondary" size="sm" onClick={()=>download(value)}>Export assignment</Button>
    </div>
    <Check key={[value.mode,...value.skills].join("/")} value={value}/>
  </div>;
}

export function AssignmentPlanner(props:Props){
  const {book,expanded}=props;
  const [open,toggle]=useState(!!expanded);
  const [skills,pick]=useState<string[]>(expanded?["verify-handoffs","check-stability"]:[]);
  const [mode,change]=useState<"read"|"task">("read");
  const [query,find]=useState("");
  const keys=Object.keys(book.skills);
  const match=query.toLowerCase().trim().replaceAll("-"," ");
  const [report,update]=useState<Inventory>();
  const [filter,show]=useState(false);
  const visible=keys.filter(k=>{
    if(!report||!filter)return true;
    const entry=assignment(book,{mode,skills:[k]});
    return !("error" in entry)&&entry.mcpTools.every(name=>!report.changed.includes(name)&&!report.missing.includes(name));
  }).filter(key=>[key.replaceAll("-"," "),book.skills[key].description,...book.skills[key].tools].join(" ").toLowerCase().includes(match))
    .sort((a,b)=>a.localeCompare(b));
  const proposal=assignment(book,{mode,skills});
  return <section aria-label="Skill assignment" className="as-panel">
    <div className="as-line">
      <div className="ag-buttons"><Button type="button" size="sm" variant="secondary" aria-expanded={open} onClick={()=>toggle(!open)}>
        {open?"Hide assignment":"Build from skills"}
      </Button>
      <span>{skills.length?skills.length+" selected":keys.length+" skills"}</span></div>
      {open&&<div className="ag-buttons" role="group" aria-label="Assignment mode">
          {(["read","task"] as const).map(m=><Button key={m} type="button" size="xs" aria-pressed={mode===m}
            variant={m===mode?"primary":"ghost"} onClick={()=>change(m)}>{m==="read"?"Read only":"All steps"}</Button>)}
        </div>}
    </div>
    {open&&<>
      <p>{mode==="read"?"Inspect the available evidence. Steps that change data stay excluded.":"Include every tool declared by each skill. Review changes and approval requirements."}</p>
      <CatalogCheck book={book} report={report} update={update} filter={filter} show={show} mode={mode}/>
      <div className="as-grid">
        <div className="as-list">
          <div className="as-line"><Input type="search" aria-label="Find a skill" density="compact" placeholder="Find a skill or tool" value={query} onChange={e=>find(e.target.value)}/>
            {!!skills.length&&<Button type="button" variant="ghost" size="xs" onClick={()=>{pick([]);find("");}}>Clear</Button>}</div>
          <div className="as-options" role="group" aria-label="Included skills" key={match}>
            {visible.map(k=><CheckRow key={k} label={label(k)} checked={skills.includes(k)}
              onToggle={()=>pick(skills.includes(k)?skills.filter(v=>v!==k):[...skills,k])}/>)}
            {!visible.length&&<p>No matching skills.</p>}
          </div>
          {!!skills.length&&<div className="as-chosen">{skills.map(k=>
            <Button type="button" key={k} title={book.skills[k].description} aria-label={"Remove "+label(k)} variant="secondary" size="xs"
              onClick={()=>pick(skills.filter(v=>v!==k))}>{label(k)} ×</Button>)}</div>}
          {!!skills.length&&<p>{book.skills[skills.at(-1)!].description}</p>}
        </div>
        {!skills.length?<p>Select up to {limits.skills} skills for one agent. Keep separate roles on separate grants.</p>:
          "error" in proposal?<p role="alert">{proposal.error==="no_read_step"?"No read step in "+proposal.skills?.map(label).join(", ")+". Remove this skill or review All steps.":
            "Split work into smaller assignments of up to "+limits.skills+" skills and "+limits.tools+" tools."}</p>:
          <Summary {...props} value={proposal} report={report}/>}
      </div>
    </>}
  </section>;
}
