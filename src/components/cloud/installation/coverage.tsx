"use client";

import {useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Select} from "@/components/ui/select";
import {Action,CloudLink,Filter} from "../ui";
import {names} from "@/domain/product/contracts/evidence";
import type {Impact,Mode,Unit} from "@/domain/product/contracts/impact";

const keyMatch=(s:string,raw:string)=>s.toLowerCase().replaceAll(/[-_]/g," ").includes(raw.toLowerCase().trim().replaceAll(/[-_]/g," "));
const good=(status:string)=>["Declared","Observed"].includes(status);

export function Scope({mode,change}:{mode:Mode;change:(mode:Mode)=>void}){
  return <div className="fci-tabs" role="group" aria-label="Skill scope">
    <SurfaceButton aria-pressed={mode==="task"} onClick={()=>change("task")}>Full skill</SurfaceButton>
    <SurfaceButton aria-pressed={mode==="read"} onClick={()=>change("read")}>Reading only</SurfaceButton>
  </div>;
}

export function Coverage({impact,area,mode,change,required,toggle,plan}:{
  impact:Impact;area:boolean;mode:Mode;change:(v:Mode)=>void;required:string[];toggle:(s:string)=>void;plan:()=>void;
}){
  const [filter,search]=useState("");
  const [status,choose]=useState("all");
  const [focus,open]=useState("");
  const units=area?impact.areas:mode==="read"?impact.read:impact.work;
  const gaps=(row:Unit)=>row.changed.length+row.missing.length;
  const filtered=units.filter(r=>
    (status==="all"||(status==="gaps"&&gaps(r))||(status==="covered"&&good(r.status))||
      (status==="unchecked"&&r.status==="Unverified")||(status==="pinned"&&required.includes(r.name)))&&
    keyMatch([r.name,r.label,r.group,...r.required].join(" "),filter)
  ).sort((a,b)=>gaps(b)-gaps(a)||a.label.localeCompare(b.label));
  const current=filtered.find(r=>r.name===focus)??filtered[0];
  return <>
    <div className="fci-bar">
      {!area&&<Scope mode={mode} change={change}/>}
      <Filter label={area?"Find area or tool":"Find skill or tool"} value={filter} change={search}/>
      <Select aria-label="Coverage status" size="sm" value={status} onValueChange={choose} options={[
        {value:"all",label:"All ("+units.length+")"},{value:"gaps",label:"Missing or changed"},
        {value:"covered",label:"Complete tool set"},{value:"unchecked",label:"Unverified"},
        ...area?[]:[{value:"pinned",label:"Required in plan"}]]}/>
      <small>{filtered.length} shown</small>
      {!area&&<Action onClick={plan}>Review plan · {required.length} pinned</Action>}
    </div>
    {current?<div className="fci-split">
      <div className="fci-table" role="group" aria-label={area?"Product areas":"Skill coverage"}>
        <div><span>{area?"Area":"Skill"}</span><span>Present</span><span>State</span></div>
        <div className="fci-scroll">
          {filtered.map(v=><SurfaceButton key={v.name} aria-pressed={v.name===current.name}
            data-row={v.name} onClick={()=>open(v.name)}>
            <span>{v.label}{!area&&required.includes(v.name)&&<small> · Pinned</small>}</span>
            <span>{v.status==="Unverified"?"–":(v.required.length-gaps(v))+" / "+v.required.length}</span>
            <span data-signal={v.status}>{v.status}</span>
          </SurfaceButton>)}
        </div>
      </div>
      <section className="fci-aside" aria-label="Selected requirements">
        <div><small>{area?current.group:mode==="task"?"All required operations":"Read operations"}</small><h3>{current.label}</h3></div>
        {area?<CloudLink className="ref" href={"/map?view=product&area="+current.name}>Open area</CloudLink>:
          <div className="cloud-actions">
            <Action disabled={!required.includes(current.name)&&required.length>=8} onClick={()=>toggle(current.name)}>
              {required.includes(current.name)?"Unpin skill":"Require in plan"}
            </Action>
            <a className="ref" href={"https://docs.admetos.si/skills/"+current.name+"/SKILL.md"} target="_blank" rel="noreferrer">Read skill</a>
          </div>}
        {!current.required.length?<p>No direct tools in this scope. No coverage can be inferred.</p>:
          <div className="fci-required">{current.required.map(t=>{
            const row=impact.tools.find(v=>v.name===t)!;
            return <div key={t}><span>{t}<small>{row.effect} · {row.requires.join(", ")}</small></span>
              <span data-signal={row.status}>{row.status}</span></div>;
          })}</div>}
        {!!current.omitted.length&&<p>Excluded in read mode · {current.omitted.join(", ")}</p>}
        <p>Counts test the listed tool dependencies. Check permission, installation data and a scoped call separately.</p>
      </section>
    </div>:<p className="fci-pad">No entries match the current filters.</p>}
  </>;
}

export function Details({impact}:{impact:Impact}){
  const [active,pick]=useState("tools");
  const [filter,search]=useState("");
  const section=impact.sections.find(v=>v.key===active)!;
  const list=section.entries.filter(v=>keyMatch(v.name,filter)).sort((a,b)=>
    Number(a.status==="Declared")-Number(b.status==="Declared")||a.name.localeCompare(b.name));
  const rows=new Map(impact.tools.map(v=>[v.name,v]));
  return <div className="fci-pair">
    <section className="fci-pad fci-contracts" aria-label="Contract sections">
      <h3>Matched declarations</h3>
      {impact.sections.map(s=>
        <SurfaceButton key={s.key} aria-pressed={s.key===active} data-contract={s.key} onClick={()=>{pick(s.key);search("");}}>
          <span>{s.title}</span><span>{s.count} / {s.total}</span>
          <span className="fci-track"><i style={{width:100*s.count/s.total+"%"}}/></span>
          {s.drift&&s.count===s.total&&<small>Review structure</small>}
        </SurfaceButton>)}
      <p>Unknown identifiers are counted and never shown. Only names and effects are compared for declared tools. An agent listing checks its descriptors separately.</p>
    </section>
    <section className="fci-pad fci-records">
      <div className="fci-line">
        <h3>{section.title}</h3><Filter label="Search declarations" value={filter} change={search}/>
      </div>
      <div className="fci-list-counts"><span>{section.missing.length} missing</span><span>{section.changed.length} changed</span>
        <span>{section.extra} extra</span><span>{section.repeated} duplicate</span>{section.reordered&&<span>Order differs</span>}</div>
      <div className="fci-record-list">{list.map(v=>{
        const t=section.key==="tools"?rows.get(v.name):null;
        return <div key={v.name}>
          <div className="fci-line"><span>{v.name}</span><span data-signal={v.status}>{v.status}</span></div>
          {t&&<details><summary>{t.effect} · {t.affectedWork} skills · discovery {t.seen.toLowerCase()}</summary>
            <p>{t.skills.length?t.skills.join(", "):"No skill references this operation."}</p>
            {!!t.lastGap.length&&<p>Only missing or changed tool for {t.lastGap.join(", ")}</p>}
          </details>}
        </div>;
      })}</div>
      <small>{list.length} of {names[section.key].length} entries</small>
    </section>
  </div>;
}
