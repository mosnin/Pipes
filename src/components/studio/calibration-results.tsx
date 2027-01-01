"use client";

import { useMemo, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { compareSignals, fitFacts } from "@/domain/studio/calibration/profile";
import { materialize, type Study } from "@/domain/studio/study";
import { describe } from "@/domain/studio/projection";
import { unitOf } from "@/domain/studio/evaluate";
import { number, reading, useStudio } from "./context";
import { Menu, saveFile } from "./controls";
import { TracePlot } from "./calibration-chart";

const setName=(id:number)=>id?"Set "+id:"Baseline";
function Grid({data,current,pick}:{data:Study;current:number;pick:(id:number)=>void}) {
  const {a}=useStudio();
  const {spec,candidates,fit}=data;
  const axis=spec.axes.map(x=>x.path);
  function label(k:string,i:number) {return number(candidates[i].settings[k]??a.controls.get(k));}
  return <div className="st-block st-list">
    <div className="st-strip"><h3>Parameter sets</h3><small>{fit!.admissible.length} inside all design limits</small></div>
    <div className="fit-grid" style={{"--fit-axes":axis.length} as React.CSSProperties}>
      <div className="fit-row"><span>Set</span>
        {axis.map(path=><span key={path} title={path}>{describe(a,path)}</span>)}
        <span>RMSE</span><span>Passed</span></div>
      {fit!.rows.map(cell=><SurfaceButton key={cell.id} surface="studioFitCell"
        aria-label={"Inspect "+setName(cell.id)} aria-pressed={current===cell.id} onClick={()=>pick(cell.id)}>
        <span>{setName(cell.id)}{cell.id===data.selected?" · Selected":""}</span>
        {axis.map(path=><span key={path}>{label(path,cell.id)}</span>)}
        <span>{number(cell.rmse)}</span>
        <span data-status={cell.passed===spec.design.length?"pass":""}>{cell.passed} / {spec.design.length}</span>
      </SurfaceButton>)}
    </div>
    <small>Worst design RMSE in units of each signal’s tolerance. A passing condition needs both time steps, stable predictions and all model checks.</small>
  </div>;
}

export function FitResults({data}:{data:Study}) {
  const {a,update,change}=useStudio();
  const fit=data.fit!,{spec,selected,trials}=data;
  const metrics=fitFacts(fit,selected);
  const c=spec.calibration!;
  const main=useRef<HTMLDivElement>(null);
  const side=useRef<HTMLElement>(null);
  const [id,choose]=useState(selected);
  const [batch,setBatch]=useState(spec.validation.length?spec.design.length:0);
  const [index,observe]=useState(0);
  const [step,resolution]=useState("finer");
  const chosen=id===selected;
  const showHoldout=chosen || !id;
  const cases=[...spec.design,...(showHoldout?spec.validation:[])];
  const trace=batch>=cases.length?0:batch;
  const reserved=trace>=spec.design.length;
  const scenario=trace-(reserved?spec.design.length:0);
  const fine=step==="finer";
  const sample=(k:number)=>trials.find(t=>t.candidate===k && t.phase===(fine?"finer":reserved?"validation":"design") && t.scenario===(fine?trace:scenario))!;
  const row=sample(id),original=sample(0);
  const signals=useMemo(()=>compareSignals(spec,row),[spec,row]);
  const baseline=useMemo(()=>compareSignals(spec,original),[spec,original]);
  const sensor=signals[index];
  const candidate=data.candidates[id];
  const confirmed=data.confirmed && chosen;
  const title=setName(id)+(chosen?" · Selected":"");
  const status=confirmed?"Confirmed":chosen?"Unconfirmed":id?"Design only":"Original";
  const flag=confirmed?"pass":chosen?"fail":"";
  const preview=fit.rows[id];
  const pick=(id:number)=>{
    choose(id);
    if(id!==selected && id && reserved)setBatch(0);
    main.current?.scrollIntoView({block:"start"});
  };
  const names=cases.map((settings,k)=>({value:String(k),label:
    (k>=spec.design.length?"Reserved "+(k-spec.design.length+1):"Design "+(k+1))+" · "+
    (Object.entries(settings).map(([path,x])=>path+" "+number(x)).join(", ")||"Original conditions")}));
  const sampleName=reserved?"Reserved "+(scenario+1):"Design "+(scenario+1);
  function download() {
    const lines=["case,time,observed,predicted,residual,residual_in_tolerances,pass",
      ...sensor.samples.map(v=>[(reserved?"V":"D")+(scenario+1),v.time,v.observed,v.prediction,v.error,v.standard,Number(v.ok)].join(","))];
    saveFile("fabric1-set-"+id+"-signal-"+(index+1)+"-"+step+".csv",lines.join("\n"),"text/csv");
  }
  return <div className="st-two fit-layout" ref={main} tabIndex={-1}>
    <div className="fit-left">
      <div className="fit-counts">
        <div><small>Design readings</small><strong>{fit.training}</strong></div>
        <div><small>Reserved readings</small><strong>{fit.reserved}</strong></div>
        <div><small>Sets in tolerance</small><strong>{fit.admissible.length} / {fit.rows.length}</strong></div>
        <div><small>Same choice in folds</small><strong>{metrics.folds?metrics.stable+" / "+metrics.folds:"–"}</strong></div>
      </div>
      <div className="st-block st-list">
        <div className="fit-compact st-strip">
          <h3>{title}</h3><span data-status={flag}>{status}</span>
          <Action onClick={()=>{side.current?.focus({preventScroll:true});side.current?.scrollIntoView({block:"start"});}}>View metrics</Action>
        </div>
        <div className="fit-controls">
          <Menu label="Trace" value={String(trace)} options={names} choose={x=>setBatch(Number(x))}/>
          <Menu label="Measured signal" value={String(index)} options={c.channels.map(({path,unit},k)=>({
            value:String(k),label:describe(a,path)+" · "+(unit||"unitless")}))} choose={x=>observe(Number(x))}/>
          <Menu label="Time step" value={step} options={[{value:"finer",label:"Half step"},{value:"original",label:"Original"}]} choose={resolution}/>
        </div>
        {sensor?<TracePlot sensor={sensor} original={id?baseline[index]:undefined} timeUnit={c.timeUnit} key={trace+"-"+id+"-"+index+"-"+step}/>:
          <p role="alert">{row.error??"No prediction was recorded for this signal."}</p>}
        {sensor && <div className="st-strip"><small>{sensor.path} · {sensor.samples.length} readings</small>
          <Action onClick={download}>Export residuals</Action></div>}
      </div>
      <Grid data={data} current={id} pick={pick}/>
      <div className="st-block st-list">
        <h3>What the data can distinguish</h3>
        {fit.ranges.map(x=><div className="st-result" key={x.path}><div>{describe(a,x.path)}<small>{x.path}</small></div>
          <span>{x.min===x.max?number(x.min):number(x.min)+" – "+number(x.max)}<small>{x.distinct} distinct</small></span></div>)}
        <p>{!metrics.admissible?"No parameter set passed all design conditions.":metrics.admissible===1?
          "One tested set passed. Finer grids and unmeasured operating conditions could change that result.":
          "Several settings satisfy the same tolerances. The ranges describe this tested grid. They are not confidence intervals."}</p>
        {metrics.admissible>0 && metrics.admissible<=12 && <Action onClick={()=>change("Decisions")}>Plan measurements</Action>}
        <h3>Leave one design trace out</h3>
        {!metrics.folds?<p>Add another design condition to test whether the choice depends on a single trace.</p>:<>
          {fit.folds.map(f=><div className="st-result" key={f.leftOut}>
            <div>Omit D{f.leftOut+1}<small>Refitted · {setName(f.selected)}</small></div>
            <span data-status={f.transferred?"pass":"fail"}>{f.transferred?"Passed omitted case":"Failed omitted case"}</span>
          </div>)}
          <small>Each fit here uses the remaining design traces only. These are sensitivity checks. Reserved signals stay separate.</small>
        </>}
      </div>
    </div>
    <aside ref={side} tabIndex={-1} aria-label="Calibration metrics" className="st-block st-list fit-side">
      <div className="st-strip"><h3>{title}</h3>
        <span data-status={flag}>{status}</span>
        <div className="fit-compact"><Action onClick={()=>{
          main.current?.focus({preventScroll:true});main.current?.scrollIntoView({block:"start"});
        }}>Back to trace</Action></div>
      </div>
      {!showHoldout && <p>The selected parameters and original alone were compared on reserved traces.</p>}
      {chosen && !!data.comparison?.repeatedTraces?.length && <p role="alert">Repeated readings in {data.comparison.repeatedTraces.map(i=>"V"+(i+1)).join(", ")}. Use fresh traces for confirmation.</p>}
      {chosen && !confirmed && <p>{!id?"The original settings ranked first.":!spec.validation.length?"Reserve separate traces for confirmation.":
        "At least one requirement for confirmation failed. Inspect the decision log before use."}</p>}
      <div>{spec.axes.map(({path})=><div key={path} className="st-result">
        <div>{describe(a,path)}<small>{path}</small></div>
        <span>{reading(candidate.settings[path]??a.controls.get(path),unitOf(a,path))}{!!id && <small>From {number(a.controls.get(path))}</small>}</span>
      </div>)}</div>
      {sensor && <>
        <div className="st-strip"><h3>{sampleName}</h3><span data-status={row.complete?"pass":"fail"}>{row.complete?"Targets met":"Missed target"}</span></div>
        <small>{sensor.path} · {fine?"Half step":"Original step"}</small>
        <div>
          <div className="st-result"><div>Root mean square error</div><span>{reading(sensor.rmse,sensor.unit)}</span></div>
          <div className="st-result"><div>Mean absolute error</div><span>{reading(sensor.mae,sensor.unit)}</span></div>
          <div className="st-result"><div>Bias<small>Observed minus predicted</small></div><span>{reading(sensor.bias,sensor.unit)}</span></div>
          <div className="st-result"><div>Largest error</div><span>{reading(sensor.peak,sensor.unit)}</span></div>
          <div className="st-result"><div>Outside tolerance</div><span>{sensor.samples.filter(x=>!x.ok).length} / {sensor.samples.length}</span></div>
        </div></>}
      <h3>All signals</h3>
      <div>
        <div className="st-result"><div>Worst design RMSE<small>Normalized</small></div><span>{number(preview.rmse)}</span></div>
        <div className="st-result"><div>Peak design error<small>As a share of tolerance</small></div>
          <span>{preview.peak===undefined?"–":number(100*preview.peak)+"%"}</span></div>
        <div className="st-result"><div>Design pairs passed</div><span>{preview.passed} / {spec.design.length}</span></div>
        {row.pair?.signal && <div className="st-result"><div>Prediction drift<small>Fraction of tolerance</small></div>
          <span>{number(row.pair.signal.drift*100)}%</span></div>}
      </div>
      {!chosen && <Action onClick={()=>pick(selected)}>Return to selection</Action>}
      {!!id && !preview.errors && <Action primary={confirmed} onClick={()=>update(()=>materialize(a,candidate),
        "Applied fitted settings. Undo restores the original model.","Map","")}>
        {confirmed?"Apply fitted values":"Apply exploratory settings"}</Action>}
      <small>Changes affect only the model draft. Confirmation concerns this comparison and the supplied measurements.</small>
    </aside>
  </div>;
}
