"use client";

import {useState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Select} from "@/components/ui/select";
import {AGENT_CAPABILITIES} from "@/lib/protocol/capabilities";
import {accessProfiles, planAccess, roleFor, roles, validDesignGrant, type AccessRole, type ToolAccess} from "@/lib/protocol/access";
import type { AssignmentBook } from "../../../integrations/fabric1/assignment.mjs";
import {AssignmentPlanner} from "./AssignmentPlanner";
import {CheckRow} from "./check-row";
import "./access.css";

type Props={book:AssignmentBook;expanded?:boolean;catalog:ToolAccess[];capabilities:string[];change?:(items:string[])=>void;workflow?:string;tools?:string[];limit?:(next:string[]|undefined)=>void};
const roleKeys=Object.keys(roles) as AccessRole[];
const descriptions:Record<AccessRole,string>={
  reader:"Read systems and schema. No tools that change data.",
  designer:"Draft and evaluate systems, save assemblies and record experiments. Project runs, workflow edits and publication stay separate.",
  operator:"Read projects and run data, launch published systems and perform work. Assign only to trusted operators."
};
const views=["All","Allowed","Changes","Blocked"];
const profiles=[{value:"full",label:"All profiles"},...accessProfiles.map(p=>({value:p,label:p[0].toUpperCase()+p.slice(1)}))];
const fmt=(v:number)=>v.toLocaleString("en-US");

export function SampleAccess({catalog,book,expanded}:{catalog:ToolAccess[];book:AssignmentBook;expanded:boolean}){
  const [capabilities,change]=useState<string[]>(roles.designer.capabilities);
  const [tools,limit]=useState<string[]>();
  return <div className="cloud-pad"><AccessPlanner {...{book,expanded,catalog,capabilities,change,tools,limit}}/></div>;
}

export function AccessPlanner({book,expanded,catalog,capabilities,change,workflow,tools,limit}:Props){
  const role=roleFor(capabilities);
  const [profile,select]=useState("full");
  const [query,find]=useState("");
  const [filter,show]=useState("All");
  const plan=planAccess(catalog,capabilities,profile,workflow,tools);
  const {rows,effective,allowed,listed,bytes,allBytes,changes}=plan;
  const match=query.trim().toLowerCase().replace(/^pipes_/,"");
  const table=rows.filter(t=>(filter==="All" || (filter==="Blocked"?!!t.missing||t.excluded:!t.missing&&!t.excluded&&(filter==="Allowed"||t.effect!=="read"))) &&
    [t.name,t.effect,t.capability,t.missing].join(" ").toLowerCase().includes(match));
  // Keep a checkbox in place when editing the full list. In review mode
  // the granted tools come first, including any hidden by the profile.
  const rank=(t:typeof rows[number])=>t.missing?5:tools&&limit?Number(t.effect==="read"):
    t.excluded?4:(t.listed?0:2)+Number(t.effect==="read");
  table.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name));
  const broad=capabilities.includes("systems:write");
  const valid=validDesignGrant(capabilities,workflow)&&(!tools||tools.length>0);
  const download=()=>{
    const output={format:"fabric1.access-plan.v1",scope:workflow?"workflow":"workspace",
      capabilities:plan.capabilities,...(tools?{mcpTools:[...tools].sort()}:{}),effective,profile,descriptorBytes:bytes,fullGrantBytes:allBytes,
      listed:listed.map(t=>t.name),allowed:allowed.map(t=>t.name),changes:allowed.filter(t=>t.effect!=="read").map(t=>t.name)};
    const url=URL.createObjectURL(new Blob([JSON.stringify(output,null,2)],{type:"application/json"}));
    const link=document.createElement("a");
    link.href=url;link.download="fabric1-access-plan.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
  function update(next:string[]){
    if(tools)limit?.(planAccess(catalog,next,profile,workflow,tools).allowed.map(t=>t.name));
    change?.(next);
  }
  function pick(key:AccessRole){
    update([...roles[key].capabilities]);
    find("");show("All");
  }
  return <section className="ag-access" aria-label="Tool access">
    <AssignmentPlanner book={book} expanded={expanded} plan={plan} tools={tools} apply={change&&limit?(a=>{
      change([...a.capabilities]);limit([...a.mcpTools]);find("");show("Allowed");select("full");
    }):undefined}/>
    {change&&<>
      <div className="ag-presets" role="group" aria-label="Permission presets">
        {roleKeys.map(key=><Button type="button" key={key} size="sm" aria-pressed={role===key}
          variant={role===key?"primary":"ghost"} onClick={()=>pick(key)}>{roles[key].name}</Button>)}
      </div>
      {role&&!tools&&<p>{descriptions[role]}</p>}
      {broad&&<p role="status">systems:write includes project launch, data changes and every capability except private memory and stored secrets. Use System designer to separate design from execution.</p>}
      <details className="ag-pick" open={!role||undefined}>
        <summary>Choose capabilities <span>{plan.capabilities.length} selected · {effective.length} effective</span></summary>
        <div>{AGENT_CAPABILITIES.map(cap=><CheckRow key={cap} mono checked={capabilities.includes(cap)}
          label={<>{cap}{effective.includes(cap)&&!capabilities.includes(cap)&&<small className="ag-implied" title="Included by systems:write">Included</small>}</>} onToggle={()=>update(capabilities.includes(cap)?capabilities.filter(x=>x!==cap):[...capabilities,cap])}/>)}</div>
      </details>
      {!validDesignGrant(capabilities,workflow)&&<p role="alert">Add systems:read to design systems in this workspace.</p>}
      {effective.includes("connections:secrets")&&<p role="status">This grant can include stored credentials with an eligible step.</p>}
      {effective.includes("memory:private")&&<p role="status">Private memory access is explicitly selected.</p>}
    </>}
    <div className="ag-scope" aria-label="Scope of access">
      <span><strong>{tools?"MCP only":"REST and MCP"}</strong>
        <small>{tools?tools.length?tools.length+" selected. Other tools stay blocked across profiles.":"Choose at least one tool in the table.":
          "Includes future tools with the same permissions."}</small></span>
      {limit&&<div className="ag-buttons">
        {role==="designer"&&<Button type="button" size="xs" variant="secondary" onClick={()=>{
          limit(["evaluate_system","get_evaluation"]);find("");show("Allowed");select("full");
        }}>Evaluations only</Button>}
        {tools?<><Button type="button" size="xs" variant="secondary" onClick={()=>{limit([]);show("All");find("");}}>Clear tools</Button>
          <Button type="button" size="xs" variant="ghost" onClick={()=>{limit(undefined);show("All");}}>Remove restriction</Button></>:
          <Button type="button" size="xs" variant="secondary" onClick={()=>{
            limit(listed.map(t=>t.name));find("");show(listed.length?"Allowed":"All");
          }}>Limit to listed tools</Button>}
      </div>}
    </div>
    <div className="ag-metrics" aria-live="polite">
      <span>Allowed tools<strong>{allowed.length} / {rows.length}</strong></span>
      <span>Can change data<strong>{changes}</strong></span>
      <span>Listed in profile<strong>{listed.length}</strong></span>
      <span>Discovery bytes<strong>{fmt(bytes)}</strong></span>
    </div>
    <div className="ag-filter">
      <label>Discovery profile <Select aria-label="Discovery profile" size="sm" options={profiles} value={profile} onValueChange={select}/></label>
      <Button size="xs" variant="secondary" type="button" disabled={!capabilities.length||!valid} onClick={download}>Export access plan</Button>
    </div>
    {profile!=="full"&&<p>{fmt(allBytes-bytes)} fewer bytes than full discovery. A profile changes the list. Other allowed tools remain callable.</p>}
    <div className="ag-filter">
      <Input density="compact" aria-label="Find a tool" type="search" placeholder="Find a tool or capability" value={query} onChange={e=>find(e.target.value)}/>
      <div role="group" aria-label="Filter by access">{views.filter(v=>v!=="Allowed"||!!tools).map(v=>
        <Button key={v} size="xs" type="button" variant={v===filter?"secondary":"ghost"} aria-pressed={v===filter} onClick={()=>show(v)}>{v}</Button>
      )}</div>
    </div>
    <div className="ag-table" key={[profile,filter,match,...capabilities].join("/")} role="region" aria-label="Tool permissions" tabIndex={0}>
      <table><thead><tr><th>Tool</th><th>Effect</th><th>Access</th></tr></thead>
        <tbody>{table.map(t=><tr key={t.name}>
          <th scope="row">{tools&&limit&&!t.missing?
            <CheckRow mono label={t.name} checked={!t.excluded} onToggle={()=>{
              limit(t.excluded?[...tools,t.name]:tools.filter(n=>n!==t.name));
            }}/>:t.name}</th><td>{t.effect}</td>
          <td data-blocked={!!t.missing||t.excluded}>
            {t.missing?(t.missing==="Workspace only"?t.missing:"Needs "+t.missing):t.excluded?"Excluded":t.listed?"Listed":"Allowed · hidden"}
            <small>{t.effect}</small>
          </td>
        </tr>)}</tbody>
      </table>
      {!table.length&&<p>{match?"No matching tools.":filter==="Changes"?"No tools can change data.":filter==="Allowed"?"Choose All to add a tool.":"No tools in this group."}</p>}
    </div>
    <p>These are MCP permissions for an active grant. Workspace membership, plan, limits and each request still apply.
      Only a person can publish a version or approve work.</p>
  </section>;
}
