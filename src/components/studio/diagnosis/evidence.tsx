"use client";
import {useMemo,useRef,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "@/components/cloud/ui";
import type {Request,Study} from "@/domain/studio/diagnosis/model";
import {indices,bit} from "@/domain/studio/diagnosis/choose";
import {investigate} from "@/domain/studio/diagnosis/evidence";
import {sameContent} from "@/domain/studio/composition";
import {rotatingDispatch} from "@/domain/studio/examples/handoff";
import {assemble} from "@/domain/studio/assemble";
import {prepare} from "@/domain/studio/diagnosis/model";
import {dispatchTests} from "@/domain/studio/diagnosis/sample";
import {useStudio} from "../context";
import {toggleList} from "../controls";

export const counted=(n:number,label:string)=>n+" "+label+(n===1?"":"s");
export const number=(n:number)=>String(Number(n.toPrecision(6)));
export const when=(t:Request["tests"][number],unit:string)=>t.visits.map(v=>v.mode+" "+v.duration+" "+unit).join(" → ");
type Props={r:Study;source:string;reference:string;pair:number;select:(i:number)=>void;start:()=>void;busy:boolean;apply:(q:Request)=>void};

export function Evidence({r,source,reference,pair,select,start,busy,apply}:Props){
  const {study:s,plan}=r;
  const [whole,show]=useState(false);
  const detail=useRef<HTMLElement>(null);
  const {a,notify,saved}=useStudio();
  const sample=useMemo(()=>a.book.root==="handoff"&&sameContent(a.book,assemble(rotatingDispatch()).book),[a]);
  const diagnose=useMemo(()=>sample&&sameContent(plan,prepare(a,dispatchTests()))?"dispatch":plan,[a,plan,sample]);
  const request={name:"simulate_assembly",arguments:{source:sample?"handoff":source,switching:{
    diagnose,expected:reference,show:"pair",pair,whole}}};
  const copy=async()=>{
    try{await navigator.clipboard.writeText(JSON.stringify(request));notify("Copied the agent request.");}
    catch{notify("Select the displayed request and copy it.",true);}
  };
  const {tests,designs}=plan;
  const {choice:v}=s;
  const slots=indices(v.set);
  const used=new Set(slots.map(k=>tests[k].station));
  const initials=s.names.map(n=>n[0].toUpperCase());
  const codes=new Set(initials).size===initials.length?initials:s.names.map((_,i)=>String(i+1));
  const visible=whole?tests.map((_,k)=>k):slots;
  const cost=slots.reduce((c,k)=>c+tests[k].cost,0);
  const needed=s.full?.cost;
  const row=investigate(r,pair,whole);
  const move=(i:number)=>{
    select(i);
    if(detail.current&&detail.current.parentElement!.clientWidth<840)detail.current.scrollIntoView({block:"start"});
  };
  const groupCount=new Set(designs.map(d=>d.group)).size;
  const top=Math.max(...s.curve.map(v=>v.cost),1);
  return <>
    <section className="dx-data" aria-label="Plan totals">
      <div><small>Cost · credits</small><strong>{v.cost}</strong><span>of {plan.budget} available</span></div>
      <div><small>Tests selected</small><strong>{v.size} / {tests.length}</strong><span>{counted(used.size,"station")}</span></div>
      <div><small>Design groups</small><strong>{groupCount}</strong><span>{designs.length} candidate designs</span></div>
      <div><small>Least separation</small><strong>{v.minimum} / {s.need}</strong><span>stations per pair</span></div>
      <div><Action primary disabled={busy||!v.size} onClick={start}>Check readings</Action></div>
    </section>
    {s.status!=="ready"&&<div className="dx-alert" role="status">
      <span>{s.status==="impossible"?"Even the full menu leaves a pair indistinguishable. Choose an uncovered pair and inspect All tests.":
        s.status==="over budget"?"A complete plan requires at least "+counted(s.lower!.cost,"credit")+". Some pairs remain unresolved.":
        "Numerical ranges overlap the threshold. No complete plan has been verified within budget."}</span>
      {needed!==undefined&&<Action disabled={busy} onClick={()=>apply({...plan,budget:needed})}>Use {counted(needed,"credit")}</Action>}
    </div>}
    <div className="dx-split">
      <section>
        <h3>Design pairs<small>Across groups only</small></h3>
        <div className="dx-col dx-legend"><span>Designs</span><span>Separating stations</span><span>Count</span></div>
        <div className="dx-pairs">
          {s.rows.map((q,i)=>{
            const a=designs[q.a],b=designs[q.b];
            const count=indices(q.seen).length;
            return <SurfaceButton surface="diagnosisColumn" key={i} type="button" aria-label={"Compare "+a.id+" with "+b.id}
              aria-description={count+" of "+s.need+" needed. Separating stations include "+(indices(q.seen).map(k=>s.names[k]).join(", ")||"none")+". "}
              aria-pressed={pair===i} onClick={()=>move(i)} data-covered={count>=s.need}>
              <strong>{a.id} <span> / </span>{b.id}</strong>
              <span className="dx-cells">{s.names.map((name,k)=><i key={name} title={name}
                data-separates={!!(q.seen&bit(k))} data-possible={!!(q.bound&bit(k))} data-station={name}>
                {codes[k]}
              </i>)}</span>
              <span>{count} / {s.need}</span>
            </SurfaceButton>;
          })}
        </div>
        <details className="dx-key">
          <summary>Station key and setup fees</summary>
          {s.names.map((n,i)=><div key={n}><code>{codes[i]}</code><strong>{n}</strong>
            <span>{used.has(n)?"In plan":"Unused"}</span><span>{counted(plan.fees[n]??0,"credit")}</span>
          </div>)}
          <p className="dx-note">Filled cells mark separating stations in the plan. A station counts once, even when several tests use it.</p>
        </details>
        <h3>Cost and coverage<small>Cheapest verified choices</small></h3>
        <div className="dx-curve">
          {s.curve.map(c=><SurfaceButton type="button" key={c.cost} aria-label={"Set budget to "+counted(c.cost,"credit")}
            disabled={busy} onClick={()=>apply({...plan,budget:c.cost})}
            data-active={c.pairs===v.pairs} title={indices(c.set).map(i=>tests[i].id).join(", ")}>
            <span>{counted(c.cost,"credit")}</span>
            <span className="dx-track"><i style={{width:(100*c.cost/top)+"%"}}/></span>
            <span>{c.pairs} / {counted(s.rows.length,"pair")}</span>
          </SurfaceButton>)}
        </div>
        <p className="dx-note">Choose a row to set the budget. At equal coverage, spare credits can strengthen incomplete pairs.</p>
      </section>
      <aside ref={detail}>
        <h3 className="dx-name"><span>{row.a} <span> / </span>{row.b}</span>
          <small data-outcome={row.outcome}>{row.outcome==="distinct"?"Separated":row.outcome==="confusable"?"Can agree":"Precision limit"}</small>
        </h3>
        <div className="iv-nav">
          {toggleList(["Selected","All tests"] as const,whole?"All tests":"Selected",v=>show(v==="All tests"),"Tests for this pair")}
          <small>{row.guaranteed} of {s.need} needed</small>
        </div>
        {row.outcome==="confusable"&&<p className="dx-note dx-fail">Both designs can produce one report. Common readings fit both. A missing station sends nothing. A report matching one side counts as a fault on the other.</p>}
        {row.outcome==="precision"&&<p className="dx-note dx-fail">Rounding leaves {counted(row.maximum-row.guaranteed,"station")} uncertain. Change the test or units to resolve them.</p>}
        {!visible.length&&<p className="dx-note">No tests selected. Try All tests.</p>}
        {row.actions.map(s=><div className="dx-station" key={s.station}>
          <h4>{s.station}<small>{s.action===null?(s.values.some(x=>x.result==="separate")?"Separates":""):
            s.action==="common"?"Common reading":s.action==="missing"?"Missing":"Report as "+(s.action==="left"?row.a:row.b)}</small></h4>
          {s.values.map(v=><Bands key={v.test} r={r} item={v}/>)}
        </div>)}
        <p className="dx-note">Each line shows an expected displacement with its measurement tolerance. The top line follows {row.a}. Each test uses its own scale. Only disjoint bands count.</p>
      </aside>
    </div>
    <details className="dx-trail">
      <summary>Assumptions and agent request</summary>
      <p>Tests cost {counted(cost,"credit")} plus {v.cost-cost} for setup. Checked {s.subsets.toLocaleString("en-US")} combinations. {s.tried.toLocaleString("en-US")} fit this budget.
        {s.exact?" Both cost bounds equal "+s.full!.cost+".":s.lower?" A complete plan costs at least "+s.lower.cost+".":" Even optimistic separation leaves a gap."}</p>
      <p>Reset to the same baseline for each pulse. Compare the final displacement against an undisturbed run of that design.
        Count shared failure modes as one station. No result establishes physical safety or authorizes a test.</p>
      <div className="dx-tools"><Action onClick={copy}>Copy agent request</Action>
        <small>{sample?"Uses the built-in dispatch system.":source===saved?"The agent needs access to this saved revision.":
          "Save this exact system in the agent’s workspace before using the request."} Review the plan before sharing. Observations stay private.</small>
      </div>
      <pre tabIndex={0}>{JSON.stringify(request,null,2)}</pre>
    </details>
  </>;
}

type Cell=ReturnType<typeof investigate>["actions"][number]["values"][number];
function Bands({r,item}:{r:Study;item:Cell}){
  const t=r.plan.tests[item.test];
  const a=item.left.estimate,b=item.right.estimate,e=t.tolerance;
  const lo=Math.min(a,b)-e,hi=Math.max(a,b)+e;
  const w=hi-lo;
  const width=w?Math.min(1,2*e/w):0;
  const position=(x:number)=>w?Math.min(1-width,Math.max(0,(x-e-lo)/w)):.5;
  return <details className="dx-band" data-relation={item.result}>
    <summary>
      <span><strong>{t.id}</strong><small>±{number(e)} {r.units[t.reading]}</small></span>
      <span aria-hidden className="dx-segments">{[a,b].map((x,i)=>
        <i key={i} style={{left:100*position(x)+"%",width:100*width+"%"}}/>)}</span>
      <span>{number(a)}<br/>{number(b)}</span>
    </summary>
    <p>{item.result==="separate"?"Separated":item.result==="overlap"?"Bands overlap":"Unresolved"} · {counted(t.cost,"credit")}<br/>
      {t.input} {t.pulse>0?"+":""}{t.pulse} {r.units[t.input]} → {t.reading} <br/>{when(t,r.time)}</p>
  </details>;
}
