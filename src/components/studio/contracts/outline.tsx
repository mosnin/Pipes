"use client";

import {useState} from "react";
import type {Proof,Observation,Section} from "@/domain/studio/contracts/proof";
import {Action,Filter} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {Menu,toggleList} from "../controls";
import {Pages} from "../merge/shared";
import {captions,formula} from "./format";
import {Refine} from "./track";
import {Evidence} from "./evidence";

const issue=(s:Observation)=>s.status!=="verified";
const keyOf=(n:Section)=>n.path||":root";
const depth=(n:Section)=>n.path?n.path.split(".").length:0;
const titleOf=(p:Proof,r:Observation)=>(r.part!==r.scope?(p.nodes.find(n=>n.path===r.part)?.name??r.part)+" · ":"")+r.rule.name;
function Tree({proof:p,node,visit}:{proof:Proof;node:Section;visit:(s:string)=>void}){
  return <>
    <nav className="pc-tree" aria-label="Subsystems">
      <h3>System · {p.nodes.length}</h3>
      {p.nodes.map(n=>{
        const cases=p.checks.filter(r=>r.scope===n.path);
        const failures=cases.filter(issue).length;
        return <SurfaceButton type="button" key={n.path} title={(n.path||"Root")+" · "+captions[n.status]}
          aria-label={(n.path||"Root")+" · "+n.name} aria-pressed={node.path===n.path}
          onClick={()=>visit(n.path)} data-mark={!!failures||undefined}
          style={{paddingInlineStart:10+Math.min(depth(n),5)*14}}>
          <span>{n.name}<small>{n.path||"Root"}</small></span>
          <span>{n.count-failures}/{n.count}</span>
        </SurfaceButton>;
      })}
      <small>Checks passed at each level</small>
    </nav>
    <div className="pc-mobile">
      <Menu label="System" options={p.nodes.map(n=>({label:n.name+" · "+(n.path||"Root")+" · "+captions[n.status],value:keyOf(n)}))}
        value={keyOf(node)} choose={s=>visit(s===":root"?"":s)}/>
    </div>
  </>;
}
function Ports({node:n,proof:p,visit}:{node:Section;proof:Proof;visit:(s:string)=>void}){
  const related=p.nodes.filter(x=>x.definition===n.definition);
  return <section className="st-block st-list" aria-label="Port equations">
    <h3>{n.name} · {n.definition}</h3>
    <small>Inputs use root coordinates. Output equations use this component’s own inputs.</small>
    {(["inputs","outputs"] as const).map(side=><div key={side} className="pc-port">
      <h3>{side==="inputs"?"Inputs":"Outputs"}</h3>
      {n[side].length?n[side].map(a=><div className="pc-proofrow" key={a.id}>
        <span>{a.name}<code>{a.id} = {formula((side==="inputs"?n.bindings:n.response)[a.id])}</code>
          <small>{a.path}</small></span>
        <span>{a.lo} to {a.hi} {a.unit}</span>
      </div>):<p>None</p>}
    </div>)}
    <h3>Occurrences · {related.length}</h3>
    <Pages rows={related} unit="copies" show={rows=><div className="st-actions">
      {rows.map(copy=><Action key={copy.path} disabled={copy===n}
        onClick={()=>visit(copy.path)}>{copy.path||"Root"}</Action>)}
    </div>}/>
  </section>;
}

function Checks({proof:p,open}:{proof:Proof;open:(r:Observation)=>void}){
  const [filter,find]=useState("");
  const [failed,hold]=useState(p.status!=="verified");
  const cases=p.checks.filter(r=>(!failed||issue(r))&&[r.id,r.scope||"Root",r.part,titleOf(p,r),captions[r.status],r.rule.unit]
    .join(" ").toLowerCase().includes(filter.trim().toLowerCase()));
  return <section className="st-block st-list" aria-label="All checks">
    <div className="pc-line"><Filter label="Filter checks" value={filter} change={find}/>
      <Action aria-pressed={failed} onClick={()=>hold(!failed)}>{failed?"Show all":"Issues only"}</Action></div>
    <p>{cases.length} of {p.checks.length} checks · {p.counts.violation} installed failures · {p.counts.local} local failures · {p.counts.gap} gaps · {p.counts.blocked} held</p>
    <Pages key={filter+failed} rows={cases} unit="checks" show={rows=><div>
      {rows.map(r=><SurfaceButton key={r.id} type="button" className="pc-source pc-check"
        onClick={()=>open(r)} data-mark={issue(r)||undefined}>
        <span>{titleOf(p,r)}<small>{r.scope||"Root"} · {r.id}</small></span>
        <span>{captions[r.status]}</span>
      </SurfaceButton>)}
    </div>}/>
  </section>;
}

export function Body({proof:p,tryRule,refine}:{proof:Proof;tryRule?:(id:string)=>void;refine?:(n:number)=>void}){
  const [id,pick]=useState("");
  const [tab,select]=useState<"Check"|"Ports"|"All checks">("Check");
  const row=p.checks.find(c=>c.id===id)??(p.status==="verified"?p.checks.filter(c=>c.scope===""&&c.role==="provides").at(-1):p.checks.find(c=>c.status===p.status))??p.checks[0];
  const node=p.nodes.find(n=>n.path===row.scope)!;
  const local=p.checks.filter(r=>r.scope===row.scope);
  function focus(){document.querySelector<HTMLElement>(".pc-scroll")?.scrollTo({top:0});}
  function visit(path:string){
    const cases=p.checks.filter(r=>r.scope===path);
    pick((cases.find(issue)??cases[0]).id);if(tab==="All checks")select("Check");focus();
  }
  return <>
    <div className="pc-summary" aria-label="System result" role="group">
      <span data-mark={p.status!=="verified"||undefined}>{captions[p.status]} · {p.counts.verified}/{p.checks.length}</span>
      <span>Installed system <b>{p.installed?"Pass":"Fail"}</b></span>
      <span>Local equations <b>{p.direct?"Pass":"Fail"}</b></span>
      <span>Port contracts <b>{p.composed?"Pass":p.status==="gap"?p.counts.gap+(p.counts.gap===1?" gap":" gaps"):"Unproved"}</b></span>
    </div>
    <div className="pc-layout">
      <Tree proof={p} node={node} visit={visit}/>
      <div className="pc-main">
        {toggleList(["Check","Ports","All checks"] as const,tab,select,"Port analysis")}
        {tab==="Ports"?<Ports node={node} proof={p} visit={visit}/>:tab==="All checks"?<Checks proof={p}
          open={r=>{pick(r.id);select("Check");focus();}}/>:<>
          <div className="pc-picker"><Menu label={"Check in "+node.name} value={row.id} choose={pick}
            options={local.map(r=>({value:r.id,label:titleOf(p,r)+" · "+captions[r.status]}))}/></div>
          <Evidence key={row.id} proof={p} row={row} node={node} visit={visit} tryRule={tryRule} refine={refine? <Refine run={refine}/>:undefined}/>
        </>}
        <div className="st-block st-list pc-meta">
          <small>{p.totals.solves} exact optimizations · {p.totals.pivots} pivots · {p.totals.operations.toLocaleString("en-US")} operations</small>
          <small title={p.expected}>Report {p.expected.slice(3,15)} · Source {p.source.slice(3,15)}</small>
          <small>Checks instantaneous affine equations and declared ranges. Time evolution, sampling and hardware behavior are outside this result.</small>
        </div>
      </div>
    </div>
  </>;
}
