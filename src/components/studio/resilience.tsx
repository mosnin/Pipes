"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { Action, Progress } from "@/components/cloud/ui";
import { useCloud } from "@/components/cloud/data";
import { SurfaceButton } from "@/components/ui/button";
import { parentOf } from "@/domain/studio/format";
import { describe } from "@/domain/studio/projection";
import { screening } from "@/domain/studio/pairs";
import { warnings } from "@/domain/studio/response/run";
import { materialize, requested, type Progress as Turn, type Study, type StudyInput } from "@/domain/studio/study";
import { initialSearch, parseSearch } from "@/domain/studio/resilience/seed";
import { displacement } from "@/domain/studio/resilience/spec";
import { regressionScreen, screenRequest } from "@/domain/studio/resilience/screen";
import { screenProof } from "@/domain/studio/resilience/proof";
import { Head, Menu, saveFile, toggleList } from "./controls";
import { number, reading, useStudio } from "./context";
import { SearchSetup } from "./resilience-setup";
import { caseData, designName, scale, type TestKey, Trajectories } from "./resilience-chart";
import "./resilience.css";

const notes={
  fixed:"Only the supplied cases were tested. No additional challenges were requested.",
  clear:"Both signs of the final challenge passed at both time steps.",
  review:"A probe or clock check needs review. The selection remains unconfirmed.",
  infeasible:"No design passed every design case at both steps.",
  exhausted:"The last challenge failed at the round limit. The provisional choice is unconfirmed.",
  repeated:"The failing direction was already in the design set. Review the numerical checks."
};

function Ranking({data,compare,select}:{data:Study;compare:number;select:(i:number)=>void}) {
  const {a}=useStudio();
  const {axes,resilience:s}=data.spec;
  const ranks=screening(data)!;
  const values=data.candidates.map(c=>data.trials.filter(t=>t.candidate===c.id &&
    (t.phase==="design" || t.phase==="finer"&&t.scenario<data.spec.design.length)));
  return <section className="st-block">
    <div className="st-strip"><h3>Design comparison</h3>
      <small>{s!.priority==="peak"?"Lowest peak":s!.priority==="tail"?"Lowest tail":"Smallest change"} · Both steps</small>
    </div>
    <div className="rr-scroll">
      <table className="rr-table rr-designs">
        <thead><tr><th>Compare</th>
          {axes.map(({path})=><th key={path} title={path}>{describe(a,parentOf(path)||path)}</th>)}
          <th>Peak</th><th>Tail</th><th>Pairs</th>
        </tr></thead>
        <tbody>{ranks.map(c=>{
          const settings=data.candidates[c.id].settings;
          const rows=values[c.id];
          const peak=rows.every(x=>x.stress)?Math.max(...rows.map(x=>x.stress!.peak)):undefined;
          const tail=rows.every(x=>x.stress)?Math.max(...rows.map(x=>x.stress!.tail)):undefined;
          const chosen=c.id===data.selected;
          return <tr key={c.id} data-chosen={chosen}>
            <th>{chosen?<strong>{designName(c.id)} · Selected</strong>:
              <SurfaceButton surface="studioPick" aria-pressed={compare===c.id}
                onClick={()=>select(c.id)}>{designName(c.id)}</SurfaceButton>}</th>
            {axes.map(({path})=><td key={path} title={path}>{number(settings[path]??a.controls.get(path))}</td>)}
            <td data-warn={peak===undefined||peak>s!.limit}>{scale(peak)}</td>
            <td data-warn={tail===undefined||tail>s!.band}>{scale(tail)}</td>
            <td data-warn={c.pass<c.total}>{c.pass} / {c.total}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p>Worst values across design cases. Select a row to compare its response with {designName(data.selected).toLowerCase()}.</p>
    <details>
      <summary>Parameters and ranking</summary>
      {axes.map(({path})=><p key={path}>{path} · {describe(a,path)}</p>)}
      <p>Minimize failed pairs, calculation errors, violations and shortfalls. Then apply the selected objective and prefer a smaller relative parameter change on a tie. The reserved results never enter this ranking.</p>
    </details>
  </section>;
}

function Review({data,scenario,choose}:{data:Study;scenario:TestKey;choose:(k:TestKey)=>void}) {
  const {a}=useStudio();
  const review=data.resilience!, s=data.spec.resilience!;
  const {delta,settings,round,label}=caseData(data,scenario);
  const replay=round?.replays[scenario.negative?1:0];
  const stored=data.trials.find(t=>t.candidate===data.selected && t.phase==="finer" && t.scenario===
    (scenario.phase==="challenge"?-1:scenario.index+(scenario.phase==="design"?0:s.design.length)));
  const held=data.trials.filter(t=>t.candidate===data.selected && t.phase==="finer" && t.scenario>=s.design.length);
  const reserved=held.filter(t=>t.pair?.ok).length;
  return <aside>
    <div className="st-block st-list">
      <div className="st-strip"><h3>Search history</h3><small>{review.history.length} / {review.rounds} rounds</small></div>
      {review.history.map((r,index)=><SurfaceButton key={index} surface="studioPick"
        aria-label={"Challenge "+(index+1)+" · "+designName(r.candidate)}
        aria-pressed={scenario.phase==="challenge"&&scenario.index===index} onClick={()=>choose({phase:"challenge",index})}>
        <span>{index+1}</span><span>{designName(r.candidate)}
          <small>{r.counterexample?(r.added.length?"Added "+r.added.length+" cases":"Failed"):r.warnings.length?"Review":"Passed both signs"}</small></span>
        <span data-warn={r.counterexample}>{scale(r.peak)}</span>
      </SurfaceButton>)}
      <p>{notes[review.status]}</p>
      <div className="rr-rule"/>
      <div className="st-strip"><h3>Reserved cases</h3><small>{reserved} / {held.length} passed</small></div>
      {held.length?<div className="st-actions">
        {held.map((row,i)=><Action key={i} aria-pressed={scenario.phase==="validation"&&scenario.index===i}
          data-warn={!row.pair?.ok} onClick={()=>choose({phase:"validation",index:i})}>
          Case {i+1} · {scale(row.stress?.peak)}</Action>)}
      </div>:<p>No reserved cases. Confirmation requires a separate test.</p>}
      {!!data.comparison?.regressions.length && <p data-warn="true">Worse than baseline on {data.comparison.regressions.length} reserved cases.</p>}
      {!!data.comparison?.uncertain.length && <p data-warn="true">Baseline replay did not agree on {data.comparison.uncertain.length} reserved cases.</p>}
      {data.verification&&!data.verification.ok && <p data-warn="true">Controller verification failed or did not finish.</p>}
    </div>
    <div className="st-block">
      <div className="st-strip"><h3>{label}</h3><small>Stock change · {reading(s.at,s.timeUnit)}</small></div>
      <dl className="rr-facts">{s.sources.map((source,i)=><div key={source.path}>
        <dt title={source.path}>{describe(a,parentOf(source.path)||source.path)}{parentOf(source.path)?" · "+describe(a,source.path):""}</dt>
        <dd>{delta[i]>0?"+":""}{reading(delta[i],source.unit)}</dd>
      </div>)}
      {Object.entries(settings).map(([path,value])=><div key={path}><dt>{path}</dt><dd>{number(value)}</dd></div>)}
      </dl>
      {round&&replay?<><p>{designName(round.candidate)} · Step peaks {scale(replay.coarse.peak)} and {scale(replay.stress.peak)}. {replay.pair.ok?"Pair passed.":"Failed on "+replay.pair.reasons.join(", ")+"."}</p>
        {round.warnings.map(k=><p key={k} data-warn="true">{warnings[k]}</p>)}
      </>:stored&&<p>{designName(data.selected)} · {stored.error|| (stored.pair?.ok?"Pair passed.":"Failed on "+stored.pair?.reasons.join(", ")+".")}</p>}
      <details><summary>Targets and scales</summary>
        {s.outputs.map(o=><p key={o.path}>{o.path} · {reading(o.target,o.unit)} · Scale {number(o.scale)}</p>)}
        <p>Distance is the Euclidean length of scaled differences from the targets. Return requires staying inside the band through the end of the run.</p>
      </details>
    </div>
  </aside>;
}

function Regression({data,edit}:{data:Study;edit:()=>void}) {
  const screen=regressionScreen(data);
  return <div className="st-block st-list">
    <div className="st-strip"><h3>Minimum regression test</h3><small>Design grid only</small></div>
    {screen.cases.length?<><p>{screen.simulations} of {screen.original} runs cover the same {screen.rejected.length} rejected {screen.rejected.length===1?"design":"designs"}. A smaller case set cannot cover all recorded rejections.</p>
      {screen.cases.map(({index,necessary})=><div key={index} className="rr-necessary">
        <strong>Case {index+1}</strong><span>Removing it misses {necessary.map(designName).join(", ")}.</span>
      </div>)}
      <p>Use for an early check only. Skips validation and new challenges. Never confirms a change.</p>
    </>:<p>No design failed the initial comparison. No failing cases to repeat.</p>}
    <div className="st-actions">
      {!!screen.cases.length&&<Action onClick={edit}>Prepare test</Action>}
      <Action onClick={()=>saveFile("Screen.lean",screenProof(data),"text/plain")}>Lean proof</Action>
    </div>
    <details><summary>What the proof checks</summary>
      <p>Run <code>lean Screen.lean</code> in Lean 4.37.1. The kernel checks the smallest case count against the supplied pass and fail matrix. The proof cannot establish that simulation outputs are correct.</p>
      <p>Case indices start at zero in the file. A set bit marks a rejected design. Bit zero represents the baseline.</p>
    </details>
  </div>;
}

function Results({data,edit}:{data:Study;edit:(quick?:boolean)=>void}) {
  const {a,change,update}=useStudio();
  const s=data.spec.resilience!,r=data.resilience!;
  const [key,set]=useState<TestKey>(()=>({phase:r.history.length?"challenge":"design",index:0}));
  const [picked,pick]=useState<number>();
  const focus=caseData(data,key);
  const alternative=focus.round?.candidate;
  const compare=picked??(alternative!==undefined&&alternative!==data.selected?alternative:0);
  const choose=(k:TestKey)=>{set(k);pick(undefined);};
  const {selected}=data;
  const apply=()=>update(()=>materialize(a,data.candidates[selected]),"Applied "+designName(selected).toLowerCase()+" as a draft. Undo restores the previous system.","Map","");
  const choices=[
    ...r.history.map((_,i)=>({value:"challenge."+i,label:"Challenge "+(i+1)})),
    ...s.design.map((_,i)=>({value:"design."+i,label:(i>=r.initial?"Generated case ":"Design case ")+(i+1)})),
    ...s.validation.map((_,i)=>({value:"validation."+i,label:"Reserved "+(i+1)}))
  ];
  const families=new Set(s.validation.map(v=>JSON.stringify(displacement(s,v,true)))).size;
  const verdict=data.confirmed?"Confirmed":!data.safe?"Unresolved":!data.improved?"Keep baseline":"Unconfirmed";
  return <>
    <Head title="Resilience search" detail={data.candidates.length+" designs · "+r.simulations+" simulations · "+s.design.length+" design cases · "+s.validation.length+" reserved"}>
      <Action onClick={()=>edit()}>Edit search</Action>
      <Action onClick={()=>change("Experiment")}>Decision log</Action>
      <Action onClick={()=>change("Evidence")}>Export evidence</Action>
      {data.confirmed && <Action primary onClick={apply}>Apply as draft</Action>}
    </Head>
    <div className="rr-summary">
      <div><small>Selection</small><strong>{designName(data.selected)} <span data-confirmed={data.confirmed}>{verdict}</span></strong></div>
      <div><small>Peak limit</small><strong>{scale(s.limit)}</strong></div>
      <div><small>Recovery band</small><strong>{scale(s.band)} <span>by {reading(s.recoverBy,s.timeUnit)}</span></strong></div>
      <div><small>New cases</small><strong>{s.design.length-r.initial} <span>from {r.history.length} {r.history.length===1?"challenge":"challenges"}</span></strong></div>
      <div><small>Reserved directions</small><strong>{families} <span>across {s.validation.length} cases</span></strong></div>
    </div>
    <div className="rr-body rr-result">
      <div>
        <section className="st-block rr-chart">
          <div className="rr-tools">
            <h3>Distance from target</h3>
            <div>
              <Menu label="Replay case" options={choices} value={key.phase+"."+key.index} choose={v=>{
                const [phase,index]=v.split(".");choose({phase:phase as TestKey["phase"],index:Number(index)});
              }}/>
              {key.phase==="challenge" && toggleList(["Mix +","Mix −"] as const,key.negative?"Mix −":"Mix +",
                v=>set({...key,negative:v==="Mix −"}),"Challenge sign")}
            </div>
          </div>
          <Trajectories data={data} scenario={key} compare={compare}/>
          <p>{key.phase==="challenge"?
            focus.round?.added.length?designName(alternative!)+" failed this challenge. All "+data.candidates.length+" designs were then tested on the new cases.":
            "This challenge tested "+designName(alternative!).toLowerCase()+". The plot replays the shock for comparison.":
            key.phase==="validation"?"Only the original and selected system were tested after freezing the choice.":
            "Both systems faced these settings and stock changes during ranking."}</p>
        </section>
        <Ranking data={data} compare={compare} select={id=>{
          if(key.phase==="validation" && id!==0)set({phase:"design",index:Math.min(1,s.design.length-1)});
          pick(id);
        }}/>
      </div>
      <Review data={data} scenario={key} choose={choose}/>
    </div>
    <Regression data={data} edit={()=>edit(true)}/>
    <div className="st-block st-list">
      <div className="st-strip"><h3>Scope of this result</h3><Action onClick={()=>saveFile("fabric1-resilience.json",JSON.stringify(requested(data),null,2))}>Download request</Action></div>
      <p>{r.simulations-data.trials.length} probe and challenge runs · {data.trials.length} design and reserved runs. Largest drift in the selection {number((data.largestDrift??0)*100)}%.</p>
      <p>Confirmation covers the declared conditions and samples. It cannot guarantee performance between samples, for every disturbance or in a live deployment.</p>
    </div>
  </>;
}

export function Resilience({start,progress,stop}:{
  start:(spec:StudyInput)=>Promise<boolean>;progress?:Turn;stop:()=>void
}) {
  const {a,study,response,exercise,report,change,reportResponse}=useStudio();
  const {params}=useCloud();
  const current=study?.resilience?study:undefined;
  const [live]=useState(()=>response?.a===a&&response.context===exercise&&response.compare?response:undefined);
  const [value,setValue]=useState(()=>current&&!live?parseSearch(requested(current)):initialSearch(a,report,live?.r,exercise||undefined));
  const [edit,setup]=useState(!current||!!live);
  const [preview]=useState(()=>!!value && !live && !study && params.get("example")==="supply" &&
    params.get("view")==="resilience" && !exercise && a.book.root==="supply");
  async function run(input:NonNullable<typeof value>) {
    if(await start(input))setup(false);
  }
  const begin=useEffectEvent(()=>{
    if(live)reportResponse({...live,compare:false});
    if(preview && value)void run(value);
  });
  useEffect(()=>{const handle=window.setTimeout(begin,0);return ()=>clearTimeout(handle);},[]);
  if(!value)return <div className="st-block st-list">
    <h3>Resilience search</h3>
    <p>Choose a system with at least one stock and two or more time steps. For discrete faults use Reliability.</p>
    <div className="st-actions"><Action onClick={()=>change("Build")}>Add part</Action><Action onClick={()=>change("Reliability")}>Reliability</Action></div>
  </div>;
  return <div className="rr">
    {progress && <div className="st-block st-list">
      <div className="st-strip"><h3 role="status">{progress.phase==="validation"?"Testing frozen selection":"Comparing designs at two steps"}</h3><Action onClick={stop}>Stop</Action></div>
      <Progress label="Simulations" value={progress.index} total={progress.total}/>
      <p>{progress.index} complete · Budget up to {progress.total} runs. The search can finish early.</p>
    </div>}
    {edit||!current?<div hidden={!!progress}>
      <SearchSetup value={value} run={run} live={!!live} cancel={current?()=>setup(false):undefined}/>
    </div>:<Results data={current} edit={quick=>{setValue(parseSearch(quick?screenRequest(current):requested(current)));setup(true);}}/>}
  </div>;
}
