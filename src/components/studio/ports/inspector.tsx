"use client";

import { Select } from "@/components/ui/select";
import {useState} from "react";
import {Segmented} from "@/components/ui/segmented";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "../../cloud/ui";
import {checks,describe,meets,type PortStudy,type Rule,type Request} from "@/domain/studio/ports/study";
import {names,outcomes,relation} from "./matrix";

export type Side="inside"|"outside";
type Section="path"|"rules"|"ports";
export type Props={
  matrix?:()=>void;v:PortStudy;tab:Section;setTab:(s:Section)=>void;side:Side;follow:(s:Side)=>void;
  apply:(choice:Partial<Request>)=>void;highlight:(rank?:number)=>void;marked?:number;show:(rank?:number)=>void;
};
const tabs=[{value:"path" as const,label:"Path"},{value:"rules" as const,label:"Rules"},{value:"ports" as const,label:"Bindings"}];
const sides=[{value:"outside" as const,label:"Via host"},{value:"inside" as const,label:"Local"}];
const ruleNames:Record<Rule["expect"],string>={
  inside:"Require local path",through:"Require host path",either:"Require any path",neither:"Forbid all paths",
  "no-return":"Forbid host path",same:"Require same binding",separate:"Require distinct bindings"
};
const phase={inside:"Inside",exit:"Exit",outside:"In host",return:"Return"};

function Rules({v,apply}:Pick<Props,"v"|"apply">){
  const [expect,change]=useState<Rule["expect"]>("no-return");
  const {settings:{rules},summary:s,selected,copies}=v;
  const {from,to}=s;
  const added=rules.some(r=>r.from===from&&r.to===to&&r.expect===expect);
  const result=meets(selected.pair,expect);
  return <>
    <div className="ports-edit">
      <label htmlFor="ports-check">For every {s.definition} in scope</label>
      <Select size="sm" id="ports-check" value={expect}
        onValueChange={choice=>change(choice as Rule["expect"])}
        options={checks.map(k=>({value:k,label:ruleNames[k]}))} />
      <div className="sx-row">
        <small>This copy · <span data-status={result}>{outcomes[result]}</span></small>
        <Action onClick={()=>apply({rules:[...rules,{from,to,expect}],first:0})}
          disabled={added||rules.length===64}>{added?"Already added":"Add rule"}</Action>
      </div>
    </div>
    {!!rules.length&&<div className="ports-list">
      {rules.map((r,i)=>{
        const key=r.from+"/"+r.to+"/"+r.expect;
        const verdict=selected.verdicts[i];
        const count=copies.filter(c=>c.verdicts[i]==="pass").length;
        return <div className="ports-rule" key={key}>
          <SurfaceButton onClick={()=>apply({fromPort:r.from,toPort:r.to})} aria-pressed={r.from===from&&r.to===to}>
            <strong>{r.from} → {r.to}</strong>
            <span>{ruleNames[r.expect]}</span>
            <small><span data-status={verdict}>{outcomes[verdict]}</span> here · {count}/{copies.length} pass on page</small>
          </SurfaceButton>
          <Action aria-label={"Remove "+ruleNames[r.expect]+" for "+r.from+" to "+r.to}
            onClick={()=>apply({rules:rules.filter(o=>o!==r),first:0})}>Remove</Action>
        </div>;
      })}
    </div>}
    {!s.complete&&<p>Only this page and the selected copy have been checked. Visit all pages before drawing a conclusion.</p>}
    <p>Host paths touch at least one wire beyond this component. Shared storage can place an endpoint in the host.</p>
  </>;
}

function BindingList({v,apply}:Pick<Props,"v"|"apply">){
  return <div className="ports-list">{v.ports.map(p=>
    <div key={p.id} className="ports-pin">
      <div className="sx-row"><strong>{p.id}</strong><small>{names[p.kind]}{p.unit?" · "+p.unit:""}</small></div>
      <span>{p.name} · {p.declared}</span>
      {p.owner&&<small>{p.local?"Reads":"Routed at"} {p.owner}</small>}
      <div className="sx-actions">
        <Action aria-pressed={p===v.from} onClick={()=>apply({fromPort:p.id})}>From</Action>
        <Action aria-pressed={p===v.to} onClick={()=>apply({toPort:p.id})}>To</Action>
      </div>
    </div>)}</div>;
}

function Path({v,side,follow,show,highlight,marked,matrix}:Props){
  const t=side==="inside"?v.trace?.inner:v.trace?.outer;
  const [more,expand]=useState(32);
  const [limit,include]=useState(16);
  if(!t)return <p>A physical binding is outside this scope. Choose a wider boundary to trace its connections.</p>;
  const n=t.steps.length;
  const via=side==="outside";
  const exits=t.steps.filter(s=>s.phase==="exit").length;
  const cut=t.barrier;
  const width=v.net.graph.size;
  return <>
    <div className="sx-row">
      <Segmented<Side> size="sm" label="Witness type" value={side} onValueChange={follow} options={sides}/>
      {matrix?<SurfaceButton surface="structureText" onClick={matrix}>Show matrix</SurfaceButton>:
        !!n&&<SurfaceButton surface="structureText" onClick={()=>show()}>Show map</SurfaceButton>}
    </div>
    {n?<div className="sx-name">
      <strong>{n} {n===1?"wire":"wires"} · {via?"Via "+(t.limit||"root"):v.part.name}</strong>
      {via&&<span>{exits} {exits===1?"exit":"exits"} · {t.excursions} {t.excursions===1?"entry":"entries"} · {v.summary.level} up</span>}
      {via&&<small>No closer boundary has this path.</small>}
    </div>:<p>No {via?"host":"local"} path within {t.limit||"the full system"}. {t.seen} reachable states checked.</p>}
    {!!n&&<div className="ports-list">
      {t.steps.slice(0,more).map((e,i)=><SurfaceButton key={i} surface="portStep" data-phase={e.phase}
        onPointerEnter={ev=>{if(ev.pointerType!=="touch")highlight(e.rank);}} onPointerLeave={()=>highlight()}
        onFocus={()=>highlight(e.rank)} onBlur={()=>highlight()} aria-pressed={marked===e.rank}
        onClick={()=>show(e.rank)}>
        <span>{i+1} · {!v.from.local&&e.phase==="return"?"Enter":phase[e.phase]}<small>Wire {e.rank} · {e.kind}</small></span>
        <strong>{e.from} → {e.to}</strong>
      </SurfaceButton>)}
      {n>more&&<Action onClick={()=>expand(more+32)}>More wires</Action>}
    </div>}
    {cut&&<details className="ports-exclusion">
      <summary>Exclusion evidence · {cut.states.length} states</summary>
      <p>{cut.states.length?"This set contains every eligible first step and its successors":"No wire can start this path"} within {v.net.chain[cut.cap].path||"root"}.
        {" "}It excludes {v.to.effective} {via?"via a host":"on a local path"}.</p>
      {cut.states.slice(0,limit).map(id=><div key={id}>
        <span>{v.index.items[v.root.id+id%width].path}</span>
        <small>{id>=width?"Via host":"Local"}</small>
      </div>)}
      {cut.states.length>limit&&<Action onClick={()=>include(limit+32)}>More states</Action>}
    </details>}
  </>;
}
export function PortInspector(props:Props){
  const {v,tab,setTab,apply}=props;
  const {summary:s}=v;
  return <aside className="sx-aside" tabIndex={-1} aria-label="Port detail">
    <div className="ports-pair">
      {([v.from,v.to] as const).map((p,i)=><label key={i}>
        {i?"To":"From"}
        <Select size="sm" value={p.id}
          onValueChange={choice=>apply(i?{toPort:choice}:{fromPort:choice})}
          options={v.ports.map(q=>({value:q.id,label:q.id}))} />
      </label>)}
    </div>
    <div className="ports-result" aria-live="polite">
      <div className="sx-row">
        <strong data-type={s.selected}>{relation[describe(v.selected.pair)]}</strong>
        <SurfaceButton surface="structureText" onClick={()=>setTab("rules")} data-status={s.status}>
          {s.rules?(s.copies>1?"Family · ":"")+s.rules+" "+(s.rules===1?"rule":"rules")+" · "+outcomes[s.status]:"Add rule"}
        </SurfaceButton>
      </div>
      <span>{v.from.effective} → {v.to.effective}</span>
      {s.same&&<small>Same binding · Identity alone adds no path.</small>}
      {!!s.rules&&s.copies>1&&<small>This copy · <span data-status={v.selected.status}>{outcomes[v.selected.status]}</span> · {s.checked} of {s.copies} on page</small>}
    </div>
    <Segmented<Section> size="sm" value={tab} label="Inspect ports" onValueChange={setTab} options={tabs}/>
    {tab==="rules"?<Rules {...props}/>:tab==="ports"?<BindingList {...props}/>:<Path {...props}
      key={JSON.stringify([s.scope,s.focus,s.from,s.to,s.direction,props.side])}/>}
  </aside>;
}
