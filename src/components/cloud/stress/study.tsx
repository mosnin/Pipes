"use client";

import {useEffect,useMemo,useState} from "react";
import {Input} from "@/components/ui/input";
import {Select} from "@/components/ui/select";
import {linkToStudy,comparisonCount,comparisonQuery} from "./study-form";
import {ReplayCase} from "./replay-case";
import {pathsOf} from "@/domain/cloud/paths";
import {assess,defaultLimits,describeDecision,evidence,type Limits,type StressEvidence} from "@/domain/cloud/stress/assess";
import {checkMix,type Triple} from "@/domain/cloud/stress/geometry";
import type {Workload} from "@/domain/cloud/stress/trials";
import type {Report,Version} from "@/domain/cloud/records";
import {useAction,useCloud} from "../data";
import {Action,CloudTitle,Jump,Measures,Modes,Notice,Section,cost,duration,percent,short} from "../ui";
import {RegimeDiagram} from "./triangle";
import "./stress.css";

type Props={source:Version;entry:Report;edit:boolean};
const limitText=(n:number|null)=>n===null?"None":n===100?"All mixes":n+" pp";
const mixText=(m:Triple)=>m.join(" / ");
const name=(m:string)=>m[0].toUpperCase()+m.slice(1);
const display=(n:number)=>n.toLocaleString("en-US");
const clamp=(n:number)=>Math.max(0,Math.min(100,Math.round(n)));
const setting=(v:Workload["current"])=>v.parallelism+" parallel · "+v.attempts+" attempts";
const reportLink=(report:string)=>"/evaluations?report="+encodeURIComponent(report);

function initial(params:URLSearchParams):Limits {
  const mix=params.get("mix")?.split(",").map(Number) as Triple;
  const shift=Number(params.get("shift"));
  if(params.get("mix")&&params.get("shift"))try{
    checkMix(mix,shift);return {mix,shift};
  }catch{ /* A draft is always verified independently of the link. */ }
  return defaultLimits();
}

export function ChallengeSource({value:v}:{value?:StressEvidence}){
  if(!v)return null;
  const url=reportLink(v.report)+"&view=stress&mix="+v.mix.join(",")+"&shift="+v.shift+comparisonQuery(v.comparisons)+"&expected="+v.expected;
  return <div className="mix-proof">
    <div><strong>Parent proposal checked</strong><small>Source mix {mixText(v.mix)} · {v.shift} pp shift · {percent(v.proposed.least)} lower bound · {v.paths} {v.paths===1?"path":"paths"}</small></div>
    <Jump href={url}>Recheck source study</Jump>
  </div>;
}

export function StressStudy({source,entry,edit}:Props){
  const {params}=useCloud();
  const comparisons=comparisonCount(params)??source.stress?.comparisons;
  const [data,set]=useState<{study?:Workload;error?:string}>();
  const [count,retry]=useState(0);
  useEffect(()=>{
    if(Number.isNaN(comparisons))return;
    let active=true;
    let worker:Worker|undefined;
    const done=(data:{study?:Workload;error?:string})=>{
      if(active)set(data);
      worker?.terminate();
    };
    try{
      worker=new Worker(new URL("./stress-worker.ts",import.meta.url),{type:"module"});
      worker.onmessage=({data})=>done(data);
      worker.onerror=()=>done({error:"The simulation worker could not run in this browser."});
      worker.postMessage({source:{id:source.id,plan:source.plan},report:entry,comparisons});
    }catch{
      queueMicrotask(()=>done({error:"This browser could not open the study worker."}));
    }
    return ()=>{active=false;worker?.terminate();};
  },[source.id,source.plan,entry,count,comparisons]);
  if(Number.isNaN(comparisons))return <Notice>Use a comparison count between 2 and 64.</Notice>;
  if(!data?.study)return <>
    <CloudTitle title={source.plan.name} subline="Operating range">
      <Jump href={reportLink(entry.id)}>Scheduling report</Jump>
    </CloudTitle>
    <div className="cloud-pad">{data?.error?<><Notice>{data.error}</Notice>
      <Action onClick={()=>{set(undefined);retry(i=>i+1);}}>Try again</Action></>:<p role="status">Testing all paths under three service conditions…</p>}</div>
  </>;
  return <Panel {...{source,entry,edit}} study={data.study}/>;
}

type Side="current"|"proposed";
function Panel({source,entry,edit,study}:Props&{study:Workload}){
  const {params,go}=useCloud(),{submit,busy,error,clear}=useAction();
  const [limits,set]=useState<Limits>(()=>({...initial(params),comparisons:study.comparisons}));
  const {mix,shift}=limits;
  const [side,select]=useState<Side>("proposed");
  const [pick,focus]=useState<number>();
  const [problem,note]=useState("");
  const [working,save]=useState(false);
  const [fingerprint,stamp]=useState("");
  const expected=params.get("expected");
  const selected=useMemo(()=>assess(study,limits),[study,limits]);
  const routes=useMemo(()=>pathsOf(source.plan),[source.plan]);
  const f=selected[side],path=pick??f.binding.path;
  const row=f.rows[path-1],conditions=study.paths[path-1].cells;
  const labels=routes.map(({decisions},i)=>({value:String(i+1),label:"Path "+(i+1)+(decisions.length?" · "+decisions.map(d=>d.route).join(" / "):"")}));
  const target=study.target;
  const update=(next:Limits)=>{
    set({...next,comparisons:study.comparisons});clear();focus(undefined);note("");
  };
  function adjust(i:number,v:number){
    const next:Triple=[...mix];
    next[i]=clamp(v);
    const other=i===1?2:1;
    next[other]=Math.min(next[other],100-next[i]);
    next[0]=100-next[1]-next[2];
    update({mix:next,shift});
  }
  useEffect(()=>{
    let alive=true;
    if(expected)void evidence(study,initial(params)).then(r=>{if(alive)stamp(r.expected);})
      .catch(()=>{if(alive)stamp("unavailable");});
    return ()=>{alive=false;};
  },[expected,params,study]);
  const mismatch=!!expected&&fingerprint!==expected;
  const saved=initial(params);
  const exploring=mixText(saved.mix)!==mixText(mix)||shift!==saved.shift;
  async function finish(method:"file"|"candidate"){
    save(true);note("");
    try{
      const proof=await evidence(study,limits);
      if(method==="candidate"){
        const next=await submit("refine",{report:entry.id,stress:{mix,shift,expected:proof.expected,...(study.comparisons?{comparisons:study.comparisons}:{})}});
        if(next)go(reportLink(next.evaluation.id));
      }else{
        const file={format:"fabric1.operating-range.v1",kind:"simulation",proof,study,
          regions:{current:selected.current.safe,proposed:selected.proposed.safe},
          axes:["normal","slow","outage"],sampling:"Paired task draws within each path and across service conditions."};
        const link=document.createElement("a");
        const url=URL.createObjectURL(new Blob([JSON.stringify(file,null,2)],{type:"application/json"}));
        link.href=url;link.download="fabric1-range-"+short(entry.id)+".json";link.click();
        setTimeout(()=>URL.revokeObjectURL(url),2000);
      }
    }catch(e){note(e instanceof Error?e.message:"Could not prepare the evidence.");}
    finally{save(false);}
  }
  const status=f.missed?"Target missed":f.supported!==selected.paths?"More evidence needed":"Target supported";
  const margin=limitText(f.limit);
  const failures=conditions.filter(t=>t.incident);
  const incident=failures.find(t=>t.losses)??failures.sort((a,b)=>a.proposed.lower-b.proposed.lower)[0];
  const series=f.binding.worst;
  const settings=study[side];
  return <>
    <CloudTitle title={source.plan.name} subline={"Operating range / Simulation / "+short(source.id)+" / "+source.plan.policy.deadlineMs/1000+" s deadline"}>
      <Jump href={reportLink(entry.id)}>Scheduling report</Jump>
      <Jump href={"/systems?version="+source.id}>Open version</Jump>
      <Jump href={linkToStudy(entry.id,limits)}>Agent study</Jump>
      <Jump href={linkToStudy(entry.id,limits).replace("view=agent","view=batch")}>Study batch</Jump>
      <Action disabled={working} onClick={()=>finish("file")}>Export study</Action>
    </CloudTitle>
    {study.comparisons&&<div className="mix-proof"><strong>Batch evidence</strong>
      <span>5% error allowance shared across {study.comparisons} comparisons. This report divides its share among {study.cells} conditions.</span>
    </div>}
    {expected&&<div className="mix-proof" role="status">
      <span>{!fingerprint?"Rechecking the saved range…":mismatch?"The saved study did not match. Review the original evaluation.":exploring?"Exploring a different range. The source study is unchanged.":"Saved study reproduced"}</span>
      <Action onClick={()=>update(initial(params))}>Restore saved range</Action>
    </div>}
    <Measures values={[
      ["Reliability target",percent(target),"On every path"],
      ["Lowest estimate",percent(f.sample.min.rate),"Simulated success"],
      ["95% lower bound",percent(series.rate),"Path "+f.binding.path+" · adverse mix"],
      ["Supported shift",margin,"From this starting mix"],
      ["Paired losses",display(selected.losses),display(study.paths.length*study.trials*3)+" comparisons"]
    ]}/>
    <div className="mix-layout">
      <Section title="Service mix" actions={study.changed?<Modes<Side> label="Schedule" choices={[["current","Current"],["proposed","Proposed"]]}
        value={side} onSelect={v=>{select(v);focus(undefined);}}/>:<span className="quiet">Same policy</span>}>
        <div className="mix-body">
          <div className="mix-chart">
            <RegimeDiagram mix={mix} shift={shift} frontier={f} change={m=>update({mix:m,shift})}/>
            <div className="mix-key">
              <span data-swatch="supported">Supported</span><span data-swatch="observed">Estimate</span>
              <span data-swatch="range">Test range</span><span data-swatch="worst">Adverse mix</span>
            </div>
          </div>
          <div className="mix-controls">
            <div className="mix-inputs">
              <label>Slow (%)<Input type="number" min={0} max={100} density="compact" value={mix[1]} onChange={e=>adjust(1,Number(e.target.value))}/></label>
              <label>Outage (%)<Input type="number" min={0} max={100} density="compact" value={mix[2]} onChange={e=>adjust(2,Number(e.target.value))}/></label>
              <label>Shift (pp)<Input type="number" min={0} max={100} density="compact" value={shift} onChange={e=>update({mix,shift:clamp(Number(e.target.value))})}/></label>
            </div>
            <div className="mix-actions"><Action onClick={()=>update(defaultLimits())}>Reset</Action>
              <Action disabled={f.limit===null} onClick={()=>update({mix,shift:f.limit??0})}>Use supported shift</Action>
              <Action onClick={()=>update({mix,shift:100})}>All mixes</Action>
            </div>
          </div>
          <p>Drag the point or edit the percentages. Normal service takes the remainder. The test moves up to {shift} percentage {shift===1?"point":"points"} (pp) between conditions.</p>
        </div>
      </Section>
      <Section title={status} actions={<span className="quiet">{f.supported} / {selected.paths} paths supported</span>}>
        <div className="mix-body" aria-label="Path evidence" role="region">
          <div className="mix-summary">
            <div><strong>{side==="current"?"Current schedule":"Proposed schedule"}</strong><small>{setting(settings)}</small></div>
            <div><strong>Path {f.binding.path} limits the range</strong><small>{percent(f.nominal)} at the starting mix · {percent(series.rate)} at the adverse mix</small></div>
          </div>
          <table className="mix-table" aria-label="Least favorable mix">
            <thead><tr><th>Condition</th><th>Starting</th><th>Adverse</th><th>Change</th></tr></thead>
            <tbody>{["Normal","Slow","Outage"].map((k,i)=>{
              const n=series.weights[i],change=n-mix[i];
              return <tr key={k}><th scope="row">{k}</th><td>{mix[i]}%</td><td>{n}%</td>
                <td>{change>0?"+":""}{change} pp</td></tr>;
            })}</tbody>
          </table>
          <div className="mix-path">
            <div className="mix-actions">
              <Select aria-label="Inspect path" size="sm" options={labels} value={String(path)}
                onValueChange={v=>focus(Number(v))}/>
              {path!==f.binding.path&&<Action onClick={()=>focus(undefined)}>Limiting path</Action>}
            </div>
            <p>Path {path} · {percent(row.worst.rate)} lower bound · {cost(row.costPerSuccess)} per simulated success at this path’s adverse mix.</p>
          </div>
          <table className="mix-table" aria-label="Simulated outcomes by condition">
            <thead><tr><th>Condition</th><th>Passes</th><th>Lower</th><th>P95</th></tr></thead>
            <tbody>{conditions.map(c=><tr key={c.profile}><th scope="row">{name(c.profile)}</th><td>{c[side].passed} / {study.trials}</td>
              <td>{percent(c[side].lower)}</td><td>{duration(c[side].p95Ms)}</td></tr>)}</tbody>
          </table>
        </div>
      </Section>
    </div>
    {incident&&<ReplayCase key={path} source={source} study={study} path={path} first={incident}/>}
    <Section title="Proposed change">
      <div className="mix-body">
        <div className="mix-decision">
          <div><strong>{describeDecision(selected.verdict)}</strong>
            <small>{setting(study.current)} → {setting(study.proposed)} · {selected.gains} gains · {selected.losses} losses</small>
          </div>
          {edit&&source.state!=="retired"&&<Action primary disabled={working||!!busy||mismatch||selected.verdict!=="review"}
            onClick={()=>finish("candidate")}>Create checked draft</Action>}
        </div>
        {(error||problem)&&<Notice>{error||problem}</Notice>}
        <details className="mix-example"><summary>How this was tested</summary>
          <p>The two policies use matching task draws on each path. Each condition has {study.trials} trials per path. Slow service doubles time. Outages multiply task failure probabilities by 2.5.</p>
          <p>The solid area meets the target on every path using one-sided binomial lower bounds, corrected across {study.cells} distinct tests. The estimate uses the simulated proportions. The shaded test range can include any mix within the shift, measured by total variation distance.</p>
          <p>Confidence assumes independent trials within each condition and a fixed pair of schedules. Repeated policy selection, inaccurate task inputs and real service behavior can change the result.</p>
          <p>A checked draft also needs the original holdout to pass and no new paired loss in any condition. It requires a fresh evaluation and a separate release decision.</p>
        </details>
      </div>
    </Section>
  </>;
}
