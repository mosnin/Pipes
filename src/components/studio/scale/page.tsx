"use client";

import {useRef,useState} from "react";
import {Action,canEdit} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {useShell} from "@/components/shell/preferences";
import {assemble,type Assembly} from "@/domain/studio/assemble";
import {pack,repriced,type Report} from "@/domain/studio/scale/receipt";
import {prettyUnit} from "@/domain/studio/evaluate";
import {Head,Field,saveFile,toggleList} from "../controls";
import {message,useStudio} from "../context";
import {useScale} from "./control";
import type {Check} from "./worker";
import {Inputs,type Run} from "./inputs";
import {Conditions} from "./conditions";
import {Diagnosis} from "./diagnosis";
import type {Book} from "@/domain/studio/format";
import {amount,change,Costs,Demand,Hierarchy,Outcome,pct} from "./profiles";
import "../propagation/propagation.css";
import "./scale.css";

export function JointCapacity(){
  const {a}=useStudio();
  const [stamp,set]=useState({a,n:0});
  if(stamp.a!==a)set({a,n:stamp.n+1});
  return <Review key={stamp.n} a={a}/>;
}

function Replay({s,check,play,id,set}:{s:Report;check?:Check;play:(id:string)=>void;id:string;set:(x:string)=>void}){
  return <div className="st-block rg-witness">
    <div className="pg-line"><h3>Check one combination</h3></div>
    <small>Run the full system at both time steps with the limits shown here. IDs start at zero.</small>
    <div className="rg-signal">
      <Field label="Combination ID" inputMode="numeric" maxLength={25} value={id} onChange={e=>set(e.target.value)}/>
      <Action disabled={!/^(0|[1-9][0-9]*)$/.test(id)||BigInt(id)>=BigInt(s.quote.total)} onClick={()=>play(id)}>Replay case</Action>
    </div>
    {check&&<div className="rg-focus" role="status">
      <div className="pg-line"><b>Combination #{check.id}</b>
        <b data-grade={check.flag==="fit"?"ok":"over"}>{check.flag==="local"?"Local miss":check.flag==="held"?"Over capacity":
          check.flag==="fit"?"Within limits":"Unresolved"}</b></div>
      {check.conditions?.map(v=><div className="pg-line" data-condition={v.id} key={v.id}>
        <span>{v.id}</span><b>{v.state}</b>
      </div>)}
      {check.issue&&<span>{check.issue}</span>}
      <small>{check.checks} checks · {check.flags} flags across both steps</small>
      {check.pools.map((p,i)=><div key={p.id} className="pg-line">
        <span>{s.pools[i].name}</span>
        <span data-grade={p.fits?undefined:"over"}>{amount(p.peak)} / {amount(p.limit)} {prettyUnit(s.pools[i].unit)}</span>
      </div>)}
      <details><summary>Layouts · {check.installed.length}</summary>
        {check.installed.map(t=><div key={t.path} className="pg-line">
          <span>{t.path||"Root"}</span><span>{t.load?"Load "+t.load:"Nominal"} · #{t.rank}</span>
        </div>)}
      </details>
    </div>}
  </div>;
}

function Meters({s}:{s:Report}){
  const r=s.root;
  return <div className="st-block rg-pools">
    <div className="pg-line"><h3>Shared resources</h3><small>{s.changed?"Proposed":"Current"} limits</small></div>
    {!s.pools.length&&<p>This model has no shared resource pools. Local checks still apply.</p>}
    {s.pools.map(v=><div key={v.id} className="rg-resource">
      <div className="pg-line"><b>{v.name}</b>
        <span>{v.limit!==v.proposed&&<small>{amount(v.limit)} → </small>}{amount(v.proposed)} {prettyUnit(v.unit)}</span>
      </div>
      <small>{v.peak===null?"No passing loads":amount(v.peak)+" "+prettyUnit(v.unit)+" peak"} · {pct(v.excess,r.eligible)} exceed this limit</small>
      <small>{amount(v.only)} blocked here alone</small>
    </div>)}
  </div>;
}

function Proof({s}:{s:Report}){
  const [state,set]=useState("");
  async function download(){
    try{
      set("Preparing source");
      const {jointProof}=await import("@/domain/studio/scale/lean");
      const source=jointProof(s);
      saveFile("JointCapacity.lean",source,"text/plain");
      set("");
    }catch(e){set(message(e));}
  }
  return <div className="rg-focus">
    <div className="pg-line"><b>Independent check</b>
      <Action disabled={state==="Preparing source"} onClick={download}>Lean proof</Action>
    </div>
    <small>Verify counts across {s.groups.length} groups and {s.buckets.length} demand totals.
      {s.investment?" Check that no affordable increase admits more cases or matches this result for less.":""}</small>
    {s.coupling&&<small>Recompute {s.coupling.evidence.masks.length} condition joins from the local counts and shared labels at each boundary.</small>}
    {s.trace&&<small>The count proof excludes measurement analysis. See Diagnosis for the separate panel check.</small>}
    <small>Run the file with Lean 4. The proof takes the simulated demands as inputs. It cannot validate the physical model.</small>
    {state&&<small role="status">{state}</small>}
  </div>;
}

const tabs=["Systems","Conditions","Diagnosis","Demand","Costs","Method"] as const;
function Results({book,s,run,play,check,save,busy}:{book:Book;s:Report;run?:Run;play:(id:string)=>void;check?:Check;save?:()=>void;busy:boolean}){
  const {params}=useCloud();
  const [tab,choose]=useState<typeof tabs[number]>(s.trace||!s.coupling&&!s.changed&&!s.investment&&params.get("panel")==="diagnosis"?"Diagnosis":s.coupling||!s.changed&&!s.investment&&params.get("panel")==="conditions"?"Conditions":s.investment?"Costs":"Systems");
  const [review,set]=useState(false);
  const r=s.root,f=s.investment;
  const target=useRef<HTMLDivElement>(null),settings=useRef<HTMLDivElement>(null);
  const [selection,select]=useState(r.held.first??r.local.first??r.fit.first??"0");
  function at(id:string){
    select(id);
    play(id);
    target.current?.scrollIntoView({block:"nearest"});
  }
  return <>
    <div className="rg-score" role="status">
      <div><small>{s.coupling||s.quote.observed?"Selected combinations":"Combinations"}</small><b>{amount(r.selected)}</b></div>
      <div><small>Pass locally</small><b>{amount(r.eligible)}</b></div>
      <div><small>Within all limits</small><b>{amount(r.fit.count)}</b></div>
      <div><small>Share of local passes</small><b>{pct(r.fit.count,r.eligible)}</b></div>
    </div>
    <div className="rg-status pg-line">
      <span>{s.quote.replays} local cases · {s.quote.models} distinct {s.quote.models===1?"model":"models"} · {s.quote.instances} installations</span>
      {s.result==="outside"?<b data-grade="over">{s.coupling?"No loads match these conditions":"No loads match these readings"}</b>:
        s.result==="unresolved"?<b data-grade="over">Some cases could not be checked</b>:
        s.changed?<b data-grade={BigInt(s.delta)<0n?"over":"ok"}>{change(s.delta)} fit versus current</b>:
        s.coupling?<small>{s.quote.drivers} shared {s.quote.drivers===1?"condition":"conditions"} · {amount(r.held.count)} over capacity</small>:
        <small>Counts assume no likelihoods</small>}
      {run&&<div className="rg-jump"><Action onClick={()=>{
        settings.current?.scrollIntoView({block:"start"});
        settings.current?.querySelector<HTMLElement>("button, input")?.focus({preventScroll:true});
      }}>Edit conditions</Action></div>}
    </div>
    <div className="rg-columns">
      <div>
        <div className="st-block rg-nav">{toggleList(tabs,tab,choose,"Joint results")}</div>
        {tab==="Diagnosis"?<Diagnosis book={book} s={s} run={run} play={at}/>:tab==="Conditions"?<Conditions book={book} s={s} run={run} play={at}/>:tab==="Systems"?<Hierarchy s={s}/>:tab==="Demand"?<Demand s={s} play={at}/>:tab==="Costs"?
          <Costs s={s} compare={run?limits=>run({limits,...(s.request.observed?{observed:s.request.observed}:{}),...(s.request.drivers?{drivers:s.request.drivers}:{})}):undefined}/>:
          <div className="st-block rg-method">
            <h3>How the count works</h3>
            <Proof s={s}/>
            <p>Each distinct local model runs at two time steps. Copies can choose different loads. The study keeps connected parts together and splits only containers with independent children.</p>
            <p>Matching pool demands share a row. Their counts multiply across independent copies. Concurrent demands add. An exclusive group takes the largest child demand. The group’s own reservation is added once.</p>
            {s.coupling&&<p>The shared conditions keep combinations with matching states. Once a condition has no members outside the group, the study can combine counts without keeping that label.</p>}
            <p>Counts cover the declared loads and fixed sensor errors. A passing combination does not predict how often these loads occur or authorize real operation.</p>
            <small>{amount(s.quote.total)} total combinations · {s.quote.observed} filtered readings · {s.joins} pairs tested · {r.states} totals</small>
            <small>Reservation engine · {s.engine==="pion-wasm"?"Pion WebAssembly":s.engine==="typescript"?"TypeScript":"No pools"}</small>
            {s.models.map((m,i)=><details key={i}><summary>Model {i+1} · {m.paths.length} copies · {m.count} cases</summary>
              {m.paths.map(path=><div key={path}>{path||"Root"}</div>)}
            </details>)}
            <small>{s.expected}</small>
          </div>}
        <Outcome s={s} play={at}/>
      </div>
      <div ref={settings}>
        {run&&<Inputs s={s} run={run} busy={busy}/>}
        {s.changed&&<div className="rg-proposal st-block">
          <div className="pg-line"><h3>Proposed limits</h3>{f&&<span>Cost {amount(f.selected.cost)} / {amount(f.budget)}</span>}</div>
          <small>{amount(s.baseline.count)} fit before the change. Pool limits do not fix local misses.</small>
          {s.coupling?<><small>Recheck these limits without shared conditions or readings before changing the draft.</small>
            {run&&<Action onClick={()=>run({limits:Object.fromEntries(s.pools.map(p=>[p.id,p.proposed]))})}>Recheck all loads</Action>}</>:
            s.quote.observed>0?<small>Clear the readings before reviewing a draft.</small>:
            save&&!review?<Action onClick={()=>set(true)}>Review limits</Action>:
            save&&<>{s.pools.filter(p=>p.limit!==p.proposed).map(p=><div key={p.id} className="pg-line"><span>{p.name}</span>
              <span>{amount(p.limit)} → {amount(p.proposed)} {prettyUnit(p.unit)}</span></div>)}
              <small>Changes pool limits only in this draft. No resource is purchased or allocated.</small>
              <div className="st-actions"><Action onClick={()=>set(false)}>Cancel</Action><Action primary disabled={busy} onClick={save}>Apply to draft</Action></div>
            </>}
        </div>}
        <Meters s={s}/>
        <div ref={target}><Replay s={s} id={selection} set={select} check={check} play={play}/></div>
      </div>
    </div>
  </>;
}

function Review({a}:{a:Assembly}){
  const {load,change,notify,update}=useStudio();
  const {guest}=useCloud(),{role}=useShell();
  const editable=guest||canEdit(role);
  const enabled=a.book.definitions.some(d=>d.modes);
  const {current,trial,pending,error,run,discard,check}=useScale(a,enabled);
  const file=useRef<HTMLInputElement>(null),root=useRef<HTMLDivElement>(null);
  const sheet=trial??current;
  function download(){
    if(!sheet||pending)return;
    try{saveFile("fabric1-scale-"+sheet.report.expected.slice(3,13)+".json",pack(assemble(sheet.book),sheet.report));}
    catch(e){notify(message(e),true);}
  }
  function compare(q:Parameters<typeof run>[0]){
    if(!pending){void run(q);if(root.current)root.current.scrollTop=0;}
  }
  function play(id:string){if(sheet&&!pending)void run({},undefined,{sheet,id});}
  function apply(){
    if(editable&&current&&!trial&&!pending)
      update(()=>repriced(a,current.report),"Revised pool limits","Scale","");
  }
  return <div className="st-scroll pg rg" role="region" aria-label="Joint capacity" ref={root} aria-busy={!!pending}>
    <Head title="Joint capacity" detail="Test shared resources across repeated subsystems.">
      <Action onClick={()=>change("Modes")}>Installed modes</Action>
      {!trial&&<>
        <Action disabled={!!pending} onClick={()=>file.current?.click()} aria-label="Open capacity study">Open</Action>
        <input hidden type="file" ref={file} accept=".json,application/json" aria-label="Capacity study file"
          onChange={e=>{
            const next=e.target.files?.[0];e.target.value="";
            if(next&&!pending)void run({},next);
          }}/>
      </>}
      {sheet&&<Action disabled={!!pending} onClick={download} aria-label="Export capacity study">Export</Action>}
    </Head>
    {pending&&<div className="st-block pg-line rg-pending" role="status">{pending}<Action onClick={discard}>Cancel</Action></div>}
    {error&&<div className="st-block" ref={el=>{el?.scrollIntoView({block:"nearest"});}} role="alert">{error} {sheet&&"The last report is still available."}</div>}
    {trial&&<div className="st-block pg-line pg-preview">
      <div><h3>Replayed study</h3><small>Open the source model to compare new limits. Undo restores the previous draft.</small></div>
      <div className="st-actions"><Action disabled={!!pending} onClick={discard}>Discard preview</Action>
        {editable&&<Action primary disabled={!!pending} onClick={()=>{load(trial.book);change("Scale");discard();}}>Open model</Action>}</div>
    </div>}
    {!sheet&&!pending&&<div className="st-block st-list">
      {enabled?<Action onClick={()=>compare({})}>Retry study</Action>:
        <><h3>No installed modes</h3><p>Keep a plan in Wiring before comparing capacities. A shared limit is optional.</p></>}
      <a href="https://docs.admetos.si/pipes/lab#/studio?example=region&view=scale" target="_blank" rel="noopener noreferrer">Open the regional model in a new tab</a>
    </div>}
    {current&&<div hidden={!!trial} inert={!!pending}>
      <Results book={current.book} key={current.report.expected} s={current.report} run={compare} play={play} check={trial?undefined:check}
        busy={!!pending} save={editable?apply:undefined}/>
    </div>}
    {trial&&<div inert={!!pending}>
      <Results book={trial.book} key={"t:"+trial.report.expected} s={trial.report} play={play} check={check} busy={!!pending}/>
    </div>}
  </div>;
}
