"use client";

import { useRef,useState } from "react";
import { Action, CloudLink } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { ArrowLeft, ArrowRight, Download } from "@/components/ui/icon";
import { occurrences, type Request } from "@/domain/studio/interfaces/model";
import { bytes } from "@/domain/studio/interfaces/record";
import { signal, signals } from "@/domain/studio/interfaces/machine";
import { useStudio } from "../context";
import { Head, Menu, saveFile, toggleList } from "../controls";
import { useComparison } from "./use-comparison";
import { headline, Trace, Walk, causes } from "./trace";
import { Observer } from "./observer";
import { Review } from "./review";
import "./interfaces.css";

type Session=ReturnType<typeof useComparison>;
function Alternatives({data,change,busy}: Session) {
  if(!data)return null;
  const {report:r,catalog:c}=data;
  const count=c.rows.length;
  return <aside className="if-others">
    {c.total>0&&<>
      <div className="if-strip"><h3>At this level</h3><span>{c.total} {c.total===1?"alternative":"alternatives"}</span></div>
      {c.rows.map(({path,name,match:m,issue})=>{
        const id=m?.event;
        return <SurfaceButton key={path} surface="studioRow" className="if-row"
          aria-pressed={r.request.candidate===path} disabled={!!busy} onClick={()=>change({candidate:path},c.offset)}>
          <span><strong>{name}</strong><small>{path}</small></span>
          <span data-verdict={m?.status??"incomplete"}>
            {m?.status==="refines"?"Pass":m?.cause?causes[m.cause]:"Incomplete"}
            <small>{id?(signal(id)?signals[id]:id):issue??m?.reason??m?.pairs+" pairs"}</small>
          </span>
        </SurfaceButton>;
      })}
      {c.total>count&&<div className="if-strip">
        <Action disabled={!c.offset||!!busy} aria-label="First alternatives" onClick={()=>change({})}><ArrowLeft/></Action>
        <span>{c.offset+1}–{c.offset+count} of {c.total}</span>
        <Action disabled={c.offset+count===c.total||!!busy} aria-label="More alternatives" onClick={()=>change({},c.offset+count)}><ArrowRight/></Action>
      </div>}
    </>}
    <div className="st-block st-list">
      <h3>{r.request.relation==="peer"?"Peer agreement":"Caller guarantees"}</h3>
      <p>{r.request.relation==="peer"?"Check both directions. Shared actions must stay possible and keep the same guaranteed availability.":
        "Keep every guaranteed input. The candidate may accept more inputs or offer fewer replies, as long as it adds no unexpected behavior."}</p>
      <p>{r.request.visibility==="boundary"?"Track outside inputs and public replies. Private steps may hide a refusal, a delay or an endless cycle.":
        "Treat all internal events as visible replies, including events below the boundary."}</p>
      <p>These checks cover discrete events. They leave timing, physical limits and throughput open.</p>
    </div>
  </aside>;
}
const root="@";
const options = (items:readonly string[][])=>items.map(([value,label])=>({value,label}));
type Page="Paths"|"Choices"|"Diagram"|"Review";
export function InterfaceView(){
  const {a,change:visit}=useStudio();
  const session=useComparison();
  const {plan,data,busy,issue,warn,change,cancel,run}=session;
  const [tab,go]=useState<Page>("Paths");
  const input=useRef<HTMLInputElement>(null);
  const live=!!busy;
  const paths=occurrences(a).map(o=>({value:o.path||root,label:o.name+(o.path?" · "+o.path:" · Root")}));
  const r=data?.report, file=data?.file;
  const active=tab==="Paths"&&!r?.example?"Choices":tab;
  const select=(patch:Partial<Request>)=>{go("Paths");change(patch);};
  if(!plan)return <div className="st-block st-list"><h2>Compare interfaces</h2>
    <p>Add a state machine to compare two systems, or open the five request desks to test private preparation and cancellation.</p>
    <div className="st-actions"><Action onClick={()=>visit("States")}>Add machine</Action>
      <CloudLink href="/studio?example=desks&view=interfaces">Request desks</CloudLink></div></div>;
  return <div className="if-board" aria-busy={live}>
    <Head title="Compare interfaces">
      <input hidden ref={input} type="file" accept=".json" aria-label="Interface evidence" disabled={live}
        onChange={async e=>{
          const f=e.target.files?.[0];e.target.value="";
          if(!f||live)return;
          if(f.size>bytes)return warn("Choose a comparison file up to 3 MiB.");
          try{const raw=await f.text();go("Paths");run({kind:"restore",raw});}
          catch{warn("Could not read this comparison file.");}
        }}/>
      <Action disabled={live} onClick={()=>input.current?.click()}>Check file</Action>
      <Action disabled={!file||live} onClick={()=>file&&saveFile("interface-"+file.expected.slice(4,14)+".json",JSON.stringify(file))}>
        <Download/>Export evidence</Action>
      {busy&&<Action onClick={cancel}>Stop</Action>}
    </Head>
    <div className="if-plan">
      <Menu label="Reference" value={plan.reference||root} options={paths} disabled={live}
        choose={v=>select({reference:v===root?"":v})}/>
      <Menu label="Candidate" value={plan.candidate||root} options={paths} disabled={live}
        choose={v=>select({candidate:v===root?"":v})}/>
      <Menu label="Contract" value={plan.relation} disabled={live}
        options={options([["peer","Peer"],["service","Caller"]])}
        choose={v=>select({relation:v==="peer"?"peer":"service"})}/>
      <Menu label="Visibility" value={plan.visibility} disabled={live}
        options={options([["boundary","Boundary"],["expanded","All events"]])}
        choose={v=>select({visibility:v==="boundary"?"boundary":"expanded"})}/>
    </div>
    {issue&&<p className="st-block" role="alert">{issue}</p>}
    {!live&&!data&&<div className="st-block"><Action onClick={()=>change({})}>Compare again</Action></div>}
    {busy&&<p className="st-block" role="status">{busy==="copy"?"Rechecking the draft…":"Checking events and containing systems…"}</p>}
    {data&&r&&<>
      <div className="if-bar">
        <strong data-verdict={r.result.status} role="status">{headline(r)}</strong>
        <span>{r.result.pairs.length} pairs · {r.result.metrics.arcs} shared steps</span>
        {toggleList<Page>(r.example?["Paths","Choices","Diagram","Review"]:["Choices","Diagram","Review"],active,go,"Interface results")}
      </div>
      {r.result.status==="incomplete"&&<p className="st-block">Stopped at {r.result.reason}. No compatibility conclusion.</p>}
      <div className="if-layout">
        <div className="if-detail" key={JSON.stringify(r.request)}>
          {active==="Paths"&&r.example&&<Trace report={r} w={r.example} inspect={()=>go("Choices")}/>}
          {active==="Choices"&&<Walk report={r}/>}
          {active==="Diagram"&&<Observer key={file?.expected} report={r}/>}
          {active==="Review"&&<Review data={data} busy={live} copy={()=>{
            if(file)run({kind:"copy",plan:r.request,expected:file.expected});
          }}/>}
        </div>
        <Alternatives {...session} change={(p,n)=>{go("Paths");change(p,n);}}/>
      </div>
    </>}
  </div>;
}
