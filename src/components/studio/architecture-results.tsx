"use client";

import { useMemo, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import type { Family } from "@/domain/studio/format";
import { materialize, type Candidate, type Study, type Trial } from "@/domain/studio/study";
import { rankMetric } from "@/domain/studio/architecture/analysis";
import { chance } from "./fault-graph";
import { Menu,toggleList } from "./controls";
import { Motion,hasMotion } from "./joint/motion";
import { Comparison } from "./joint/comparison";
import { unitOf } from "@/domain/studio/evaluate";
import { implementationName } from "./architecture-library";
import { number, reading, useStudio } from "./context";

function screen(s:Study,c:Candidate) {
  const rows=s.trials.filter(t=>t.candidate===c.id);
  const design=rows.filter(t=>t.phase==="design" || (t.phase==="finer" && t.scenario<s.spec.design.length));
  const fine=design.filter(t=>t.phase==="finer");
  const failed=fine.filter(t=>!t.pair?.ok).length;
  const error=design.find(t=>t.error)?.error;
  const objective=s.spec.objective;
  const values=objective?design.map(t=>t.observations[objective.reading]):[];
  const value=error || !objective?undefined:objective.direction==="max"?Math.min(...values):Math.max(...values);
  const position=c.architecture!;
  const edge=s.search!.frontier.includes(c.id);
  return {id:c.id,c,position,failed,edge,error,design,fine,value,ok:!error && !failed && !!fine.length,
    reserved:rows.filter(t=>t.phase==="finer" && t.scenario>=s.spec.design.length)};
}

type Item=ReturnType<typeof screen>;
type Point={x:number;y:number;group:Item[]};
const idName=(id:number)=>id?"Design "+id:"Baseline";
const band=(v:Item)=>v.edge?"frontier":v.ok?"passing":"failed";
const coords=[0,.25,.5,.75,1];
function extent(values:number[],zero:boolean) {
  const min=Math.min(...values), max=Math.max(...values);
  const base=zero ? 0 : min;
  return {base,span:max>base ? max-base : 1};
}
function Chart({items,active,inspect,objective}:{items:Item[];active:number;inspect:(id:number)=>void;objective?:string}) {
  const {a,report,study}=useStudio();
  const risk=a.root.definition.faults;
  const [measure,plot]=useState(risk?"risk":objective?"value":"failed");
  const threshold=risk?.limit;
  const target=measure==="risk"?threshold:undefined;
  const points=new Map<string,Point>();
  for(const item of items) {
    const y=measure==="risk"?item.position.risk:measure==="value"?item.value:item.failed;
    if(y===undefined || !Number.isFinite(y)) continue;
    const x=item.position.cost;
    const key=x+" "+rankMetric(y);
    if(!points.has(key)) points.set(key,{x,y,group:[]});
    points.get(key)!.group.push(item);
  }
  const data=[...points.values()];
  const x=extent(data.map(p=>p.x),true);
  const y=extent([...data.map(p=>p.y),...(target!==undefined?[target]:[])],measure!=="value");
  const unit=measure==="value" && study?.spec.objective ? report?.readings[study.spec.objective.reading]?.unit:undefined;
  const label=(v:number)=>measure==="risk"?chance(v):number(v,true);
  const pos=(v:number)=>((v-y.base)/y.span*100)+"%";
  return <div className="st-block st-list">
    <div className="st-strip">
      <h3>Cost and {measure==="risk"?"risk":measure==="value"?"performance":"failed checks"}</h3>
      <Menu label="Vertical axis" value={measure} choose={plot} options={[
        ...(risk?[{value:"risk",label:"Failure probability"}]:[]),
        ...(objective?[{value:"value",label:"Worst "+objective+(unit?" · "+unit:"")}]:[]),
        {value:"failed",label:"Failed design pairs"}
      ]}/>
    </div>
    {data.length?<div className="arch-chart" role="group" aria-label="Installation costs and screening results">
      {coords.map(k=><div className="arch-line" key={k} style={{bottom:k*100+"%"}}>
        <small>{label(y.base+y.span*k)}</small></div>)}
      {coords.map(k=><div className="arch-guide" key={k} style={{left:k*100+"%"}}>
        <small>{number(x.span*k,true)}</small></div>)}
      {target!==undefined && <div className="arch-limit" style={{bottom:pos(target)}} title={"Maximum "+chance(target)}/>}
      {data.map(({x:fee,y:v,group})=>{
        const i=group.findIndex(c=>c.id===active);
        const next=group[(i+1)%group.length];
        const tone=group.find(c=>c.edge)??group.find(c=>c.ok)??group[0];
        const title=group.map(c=>idName(c.id)).join(", ")+" · "+fee+" units · "+label(v);
        return <SurfaceButton key={group[0].id} surface="studioDesignPoint" style={{left:fee/x.span*100+"%",bottom:pos(v)}}
          data-band={band(tone)} title={title} aria-pressed={i>=0}
          aria-label={title+(group.length>1?". Show "+idName(next.id):"")} onClick={()=>inspect(next.id)}>
            <span data-many={group.length>1}>{group.length>1?group.length:null}</span>
        </SurfaceButton>;
      })}
    </div>:<p>No measurements available for this axis.</p>}
    <div className="arch-caption"><small>Installation cost · units</small>
      <span data-band="frontier">Frontier</span><span data-band="passing">Other pass</span>
      <span data-band="failed">Failed</span>
      {target!==undefined && <small>Limit {chance(target)}</small>}
    </div>
    <small>Numbered points cycle through designs with the same values. {items.length-data.reduce((n,p)=>n+p.group.length,0)>0 && "Only measured designs appear here."}</small>
  </div>;
}

function Outcome({row,index}:{row:Trial;index:number}) {
  const {a,report,study}=useStudio();
  const m=study!.spec.objective?.reading;
  return <details>
    <summary>{index<0?"Reserved "+(-index):"Design case "+(index+1)} · {row.pair?.ok?"Passed":"Failed"}
      {m!==undefined && row.observations[m]!==undefined?" · "+reading(row.observations[m],report?.readings[m]?.unit):""}</summary>
    {row.error?<p>{row.error}</p>:<>
      <p>Half step · {row.samples} samples · {row.passed} of {row.tested} targets</p>
      {!!row.pair?.reasons.length && <p>Pair failed · {row.pair.reasons.join(", ")}</p>}
      {a.goals.map((g,i)=><div className="st-result" key={i}>
        <div>{g.name}<small>{g.variable}</small></div><span>{reading(row.observations[i],report?.readings[i]?.unit)}{row.breaches.includes(i)?" · Failed":""}</span>
      </div>)}
      {row.reserves.map((r,i)=><div className="st-result" key={i}><div>{a.book.pools?.[i]?.name??"Capacity"}</div>
        <span>{number(r.peak)} / {reading(r.limit,a.book.pools?.[i]?.unit)}</span></div>)}
    </>}
  </details>;
}

function Detail({item,family,data,inspect}:{item:Item;family:Family;data:Study;inspect:(id:number)=>void}) {
  const {a,update,report}=useStudio();
  const {position:p,id}=item;
  const chosen=id===data.selected;
  const confirmed=chosen && data.confirmed;
  const objective=data.spec.objective;
  const base=data.candidates[0].architecture!;
  const test=chosen?(confirmed?"Confirmed":"Unconfirmed"):id?"Screening only":"Original";
  const caption=confirmed ? "The selected design passed the reserved comparison at both time steps." :
    !chosen && !!id?"This design did not run on reserved conditions.":!id?"Original system, with no installation cost.":
    data.spec.validation.length?"The selection did not meet all confirmation requirements. Review the decision log before use.":"The selection has no independent validation.";
  return <>
    <div className="st-strip"><h3>{idName(id)}{chosen?" · Selected":""}</h3>
      <span data-status={confirmed?"ok":chosen?"warn":""}>{test}</span>
    </div>
    <p>{caption}</p>
    <div>
      <div className="st-result"><div>Installation cost</div><span>{p.cost} {p.cost===1?"unit":"units"}</span></div>
      {p.risk!==undefined && <div className="st-result"><div>Failure probability<small>{a.root.definition.faults?.basis}</small></div>
        <span title={String(p.risk)}>{chance(p.risk)}
          {id!==0 && base.risk!==undefined && <small>From {chance(base.risk)}</small>}</span></div>}
      {objective && <div className="st-result"><div>{a.goals[objective.reading]?.name}<small>Worst screening result</small></div>
        <span>{reading(item.value,report?.readings[objective.reading]?.unit)}</span></div>}
      <div className="st-result"><div>System instances<small>Including root</small></div>
        <span>{p.instances??"–"}{id!==0 && <small>From {base.instances??"–"}</small>}</span></div>
      <div className="st-result"><div>Design pairs passed</div><span>{item.fine.length-item.failed} / {item.fine.length}</span></div>
    </div>
    <h3>Installation plan</h3>
    <div>
      {family.slots.map((s,i)=>{
        const key=s.options[p.choices[i]-1];
        const variant=family.variants.find(v=>v.id===key);
        const installed=a.scopes.get(s.path)!.definition.name;
        return <div className="st-result" key={s.path}>
          <div>{variant?implementationName(variant):installed}<small>{s.path}</small></div>
          <span>{variant?"+"+variant.cost:"Installed"}</span>
        </div>;
      })}
      {data.spec.axes.map(({path})=>{
        const before=a.controls.get(path),after=item.c.settings[path]??before;
        return <div key={path} className="st-result">
          <div>{a.variables.get(path)?.part.name}<small>{path}</small></div>
          <span>{reading(after,unitOf(a,path))}<small>{before===after?"Installed":"From "+number(before)}</small></span>
        </div>;
      })}
    </div>
    {item.error && <p role="alert">{item.error}</p>}
    <div className="st-list">
      {item.fine.map((t,i)=><Outcome key={t.scenario} row={t} index={i}/>)}
      {item.reserved.map((t,i)=><Outcome key={t.scenario} row={t} index={-1-i}/>)}
      <small>Proposal · {p.method} · rank {p.rank}</small>
      {p.parents.map(k=><Action key={k} onClick={()=>inspect(k)}>Parent · {idName(k)}</Action>)}
    </div>
    {id!==0 && !item.error && <>
      <Action primary={confirmed} onClick={()=>update(()=>materialize(a,item.c),"Applied "+idName(id)+" to a draft. Undo restores the search library.","Map","")}>
        {confirmed?"Apply selection as draft":"Apply exploratory draft"}
      </Action>
      <small>Creates a single configuration. Save the library first to keep it in a separate version.</small>
    </>}
    {!chosen && <Action onClick={()=>inspect(data.selected)}>Return to selection</Action>}
  </>;
}

export function DesignResults({data,family}:{data:Study;family:Family}) {
  const {a}=useStudio();
  const summary=data.search!;
  const modes=hasMotion(a)?["Motion","Effects","Frontier plot"]:["Frontier plot","Effects"];
  const [mode,display]=useState(modes[0]);
  const [active,choose]=useState(data.selected);
  const [filter,show]=useState(summary.frontier.length?"frontier":"all");
  const [page,go]=useState(0);
  const panel=useRef<HTMLElement>(null);
  const table=useRef<HTMLDivElement>(null);
  const items=useMemo(()=>data.candidates.map(c=>screen(data,c)),[data]);
  const current=items[active]??items[data.selected];
  const passing=items.filter(c=>c.ok);
  const visible=filter==="all"?items:filter==="passing"?passing:filter==="failed"?items.filter(c=>!c.ok):summary.frontier.map(id=>items[id]);
  const objective=data.spec.objective?a.goals[data.spec.objective.reading]?.name:undefined;
  const risk=!!a.root.definition.faults;
  function inspect(id:number) {
    choose(id);
    panel.current?.scrollIntoView({block:"nearest"});
  }
  return <div className="st-two arch-grid">
    <div ref={table}>
      <div className="arch-counts">
        <div><small>{summary.complete?(summary.rejected?"Attempted":"All affordable"):"Partial search"}</small><strong>{items.length} / {summary.affordable}</strong></div>
        <div><small>Passed screening</small><strong>{passing.length}</strong></div>
        <div><small>On frontier</small><strong>{summary.frontier.length}</strong></div>
        <div><small>Selected</small><strong>{idName(data.selected)}</strong></div>
      </div>
      {toggleList(modes,mode,display,"Design comparison")}
      {mode==="Motion"?<Motion study={data} id={current.id}/>:mode==="Effects"?
        <Comparison data={data} id={current.id} family={family} inspect={inspect}/>:
        <Chart items={items} active={active} inspect={inspect} objective={objective}/>}

      <div className="st-block st-list">
        <div className="st-strip arch-filter">
          {["frontier","passing","failed","all"].map((k,i)=><Action key={k} aria-pressed={filter===k} onClick={()=>{show(k);go(0);}}>
            {["Frontier","Passing","Failed","All"][i]}
          </Action>)}
        </div>
        {filter==="frontier" && <p>No other passing design improves one objective without sacrificing another. Equivalent results appear once.{!summary.complete && " Better designs may remain unexplored."}</p>}
        <div className="arch-scroll">
          <div className="arch-matrix">
            <div className="arch-row"><span>Design · assignments</span><span>Cost</span><span>{risk?"Failure":"Pairs failed"}</span><span>{objective??"Changes"}</span></div>
            {visible.slice(page,page+10).map(({id,position:p,failed,ok,value})=><SurfaceButton key={id} surface="studioDesignRow"
              aria-label={"Inspect "+idName(id)} aria-pressed={active===id} onClick={()=>inspect(id)}>
              <span><strong>{idName(id)}</strong> · {ok?"Passed":"Failed"}<small>{[...p.choices.map((j,i)=>family.slots[i].options[j-1]??"installed"),...data.spec.axes.map(({path})=>path+" "+number(items[id].c.settings[path]??a.controls.get(path)))].join(" · ")}</small></span>
              <span>{p.cost}</span><span>{p.risk!==undefined?chance(p.risk):risk?"–":failed}</span>
              <span>{objective?number(value):p.changes}</span>
            </SurfaceButton>)}
          </div>
        </div>
        {!visible.length && <p>No designs in this group.</p>}
        {visible.length>10 && <div className="st-actions">
          <Action disabled={!page} onClick={()=>go(page-10)}>Previous</Action>
          <small>{page+1}–{Math.min(page+10,visible.length)} of {visible.length}</small>
          <Action disabled={page+10>=visible.length} onClick={()=>go(page+10)}>Next</Action>
        </div>}
        <small>{summary.total} possible · {summary.affordable} within budget · {summary.rejected} invalid · {data.trials.length} simulation runs</small>
      </div>
    </div>
    <aside className="st-block st-list arch-detail" ref={panel}>
      <Detail item={current} family={family} data={data} inspect={inspect}/>
      <Action className="arch-up" onClick={()=>table.current?.scrollIntoView()}>Back to comparison</Action>
    </aside>
  </div>;
}
