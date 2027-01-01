"use client";

import {useMemo} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Switch} from "@/components/motion/switch";
import type {AssignmentBook} from "../../../../integrations/fabric1/assignment.mjs";
import {portfolio,type Objective} from "@/domain/product/contracts/portfolio";
import {explainBundle,type Impact} from "@/domain/product/contracts/impact";
import {Action} from "../ui";
import {Scope} from "./coverage";

export function Plan({impact,book,request,update,skills}:{
  book:AssignmentBook;impact:Impact;request:Objective;update:(request:Objective)=>void;skills:()=>void;
}){
  const {mode,required,includeChanges,limit}=request;
  const set=(change:Partial<Objective>)=>update({...request,...change});
  const overview=useMemo(()=>portfolio(impact,book,{required,mode,includeChanges,limit:12}),
    [book,impact,required,mode,includeChanges]);
  const result=useMemo(()=>overview.exact&&overview.bestAt?.[limit]?
    {...overview,best:overview.bestAt[limit],upper:overview.bestAt[limit]!.adds.length}:
    portfolio(impact,book,{required,mode,includeChanges,limit}),
    [book,impact,required,mode,includeChanges,limit,overview]);
  const {dependencies,empty,covered,gaps}=explainBundle(required,impact,mode);
  const {best,blocked,baseline}=result;
  const max=overview.best?.adds.length||1;
  const show=mode==="task"?"complete skills":"reading sets";
  const rows=mode==="task"?impact.work:impact.read;
  return <>
    <div className="fci-bar">
      <Scope mode={mode} change={mode=>set({mode})}/>
      <div className="cloud-actions">
        <Switch ariaLabel="Include operations with side effects" disabled={mode==="read"}
          checked={mode==="task"&&includeChanges} onCheckedChange={includeChanges=>set({includeChanges})}/>
        <span>Include writes and external operations</span>
      </div>
      <Action onClick={skills}>{required.length?"Edit required skills":"Choose required skills"}</Action>
    </div>
    {!!required.length&&<div className="fci-pins" aria-label="Required skills" role="group">
      {required.map(name=><Action key={name} aria-label={"Remove "+name}
        onClick={()=>set({required:required.filter(v=>v!==name)})}>{name} ×</Action>)}
      <span>{covered} of {dependencies.length} tools present · {gaps.length} to review
        {empty.length?" · No tools for "+empty.join(", "):""}</span>
    </div>}
    <div className="fci-summary">
      <section className="fci-pad fci-options" aria-label="Coverage by limit">
        <div className="fci-line">
          <h3>Tool definitions to review</h3>
          <span>{limit} allowed</span>
        </div>
        <div className="fci-chart" role="group" aria-label="Maximum definitions">
          {Array.from({length:13},(_,limitAt)=>{
            const item=overview.bestAt?.[limitAt];
            const count=item?.adds.length;
            const desc=limitAt+" definitions · "+(count===undefined?"requirements unmet":
              "+"+count+" "+show+(overview.exact?"":" found"));
            return <SurfaceButton key={limitAt} aria-label={desc} title={desc}
              aria-pressed={limitAt===limit} data-limit={limitAt} data-count={count??"-"}
              onClick={()=>set({limit:limitAt})}>
              <span>{count===undefined?"–":"+"+count}</span>
              <span className="fci-stick"><i style={{height:100*(count??0)/max+"%"}}/></span>
              <span>{limitAt}</span>
            </SurfaceButton>;
          })}
        </div>
        <p>Extra {show} by budget. Choose a column to see which definitions to review. A dash marks an unmet requirement.</p>
        {overview.best&&!overview.exact&&<p>Search limit reached for this chart. Each bar is a feasible lower bound. Select a limit to run a narrower search.</p>}
      </section>
      <section className="fci-pad fci-outcome" aria-label="Suggested review">
        {blocked?<><h3>Requirements unmet</h3><p role="status">{blocked}</p>
          {!!result.needed.length&&<p>Required definitions · {result.needed.join(", ")}</p>}</>:best&&<>
          <div className="fci-line"><h3>{result.exact?"Optimal for this limit":"Partial search"}</h3>
            <small>{best.definitions.length} of {limit} used</small></div>
          <div className="fci-outcome-count" role="status" data-adds={best.adds.length}>
            <strong>{baseline} → {baseline+best.adds.length}</strong><span>{show}</span>
          </div>
          {!result.exact&&<p>At most {result.upper} extra {show} are possible by the current bound.</p>}
          <p>{best.definitions.length?(
            best.changes+" with side effects · "+best.bytes.toLocaleString("en-US")+" B of tool descriptions"
          ):"No additional tool set fits this selection and improves coverage."}</p>
          <small>Assumes the reviewed tools become available. Existing writes can still be required by a full skill.</small>
        </>}
      </section>
    </div>
    {best&&!!best.definitions.length&&<div className="fci-pair">
      <section className="fci-pad" aria-label="Definitions to review">
        <div className="fci-line"><h3>Review these definitions</h3><small>Skills affected in plan</small></div>
        <div className="fci-definitions">{best.definitions.map(name=>{
          const row=impact.tools.find(t=>t.name===name)!;
          const uses=rows.filter(v=>best.adds.includes(v.name)&&v.required.includes(name));
          return <details key={name} data-definition={name}>
            <summary><span>{name}</span><small>{row.effect}</small><span>{uses.length}</span></summary>
            <p>Declaration · {row.declared} / Discovery · {row.seen}</p>
            <p>Requires {row.requires.join(", ")||"a valid connection"}</p>
            <p>{uses.map(v=>v.name).join(", ")}</p>
          </details>;
        })}</div>
      </section>
      <section className="fci-pad" aria-label="Additional skills">
        <h3>Newly covered · {best.adds.length}</h3>
        <div className="fci-added">
          {best.adds.map(s=><a key={s} className="ref" target="_blank" rel="noreferrer"
            href={"https://docs.admetos.si/skills/"+s+"/SKILL.md"}>{s}</a>)}
        </div>
      </section>
    </div>}
    <details className="fci-pad fci-foot">
      <summary>How this recommendation works</summary>
      <p>Meet required skills first. Maximize additional {show}. Break ties by fewer operations with side effects, fewer definitions, fewer descriptor bytes, then tool name. Reading sets omit tools that can change data or contact another service.</p>
      <p>One missing tool can affect many skills. Counts can overlap. A missing discovery entry might indicate an intentional grant restriction. Review the operator and organization policy before making changes. This page cannot issue grants or deploy software.</p>
      {result.best&&<small>{result.states} search states · {result.work} comparisons</small>}
    </details>
  </>;
}
