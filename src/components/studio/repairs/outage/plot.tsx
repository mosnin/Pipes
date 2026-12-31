"use client";

import { Input } from "@/components/ui/input";
import {useMemo} from "react";
import {budgetCurve,type OutageBody} from "../../../../../integrations/fabric1/outages.mjs";
import {summarize,type Target} from "@/domain/studio/repairs/outage/report";
import {SurfaceButton} from "@/components/ui/button";
import {amount,pct} from "../plot";

const xTicks=[0,25,50,75,100];
function interval(low:number,high:number){
  if(low===high)return pct(low);
  for(let n=2;n<=7;n++){
    const a=(low*100).toFixed(n),b=(high*100).toFixed(n);
    if(a!==b)return a+"% to "+b+"%";
  }
  return pct(low)+" (width under 0.0000001 percentage point)";
}
const minutes=(value:number)=>amount(value)+" min";
const compact=(value:number)=>Number(value.toPrecision(3)).toString();
export const statusText={within:"Within limit",over:"Over limit",unresolved:"Needs review"};

type Line={data:OutageBody;title:string};
export function RiskPlot({primary,compare,setting,change}:{
  primary:Line;compare?:Line;setting:Target;change:(minutes:number)=>void;
}){
  const {budget,allowed,level}=setting;
  const {risk,tail,mean,uninterrupted,entirelyDown}=summarize(primary.data,setting);
  const current=useMemo(()=>budgetCurve(primary.data),[primary.data]);
  const other=useMemo(()=>compare?budgetCurve(compare.data):undefined,[compare]);
  const {horizon}=current;
  const high=Math.max(current.survival(0),other?.survival(0)??0,allowed);
  const top=Math.min(1,Math.max(.01,high<=.1?Math.ceil(high*100)/100:Math.ceil(high*10)/10));
  const x=(minutes:number)=>100*minutes/horizon;
  const y=(p:number)=>100*(1-p/top);
  function points(fn:typeof current){
    // Preserve a potential mass at the horizon as a vertical drop.
    const samples=Array.from({length:160},(_,i)=>[i*.625,y(fn.survival(i*horizon/160))]);
    return [...samples,[100,y(fn.entirelyDown)],[100,100]].map(v=>v.join(",")).join(" ");
  }
  const cursor=x(budget);
  const reference=other?.risk(budget,allowed);
  return <div className="frr-two fob-visual">
    <section className="frr-plot" aria-label="Chance of exceeding a budget">
      <div className="frr-line">
        <h3>Chance of exceeding the budget</h3>
        <strong data-status={risk.status}>{statusText[risk.status]}</strong>
      </div>
      <div className="frr-key">
        <span>{primary.title} <strong data-risk="chosen">{pct(risk.chance)}</strong></span>
        {compare&&reference&&<span>{compare.title} <strong data-risk="reference">{pct(reference.chance)}</strong></span>}
        <span>Limit {pct(allowed)}</span>
      </div>
      <div className="frr-chart fob-chart">
        <div className="frr-axis" aria-hidden>{xTicks.map(t=>
          <span key={t} style={{top:t+"%"}}>{compact(top*(100-t))}%</span>)}</div>
        <div className="frr-grid">
          <svg viewBox="0 0 100 100" role="img" preserveAspectRatio="none" data-top={top} data-horizon={horizon}
            aria-label={"Probability of more than "+minutes(budget)+" down is "+pct(risk.chance)+
              (reference?", compared with "+pct(reference.chance):"")+". Limit "+pct(allowed)+"."}
            onClick={e=>{
              const {x,width}=e.currentTarget.getBoundingClientRect();
              const fraction=Math.max(0,Math.min(1,(e.clientX-x)/width));
              change(Math.min(horizon,Math.round(fraction*horizon*100)/100));
            }}>
            {xTicks.map(v=><line key={v} x1={0} x2={100} y1={v} y2={v}/>)}
            <line className="frr-target" x1={0} x2={100} y1={y(allowed)} y2={y(allowed)}/>
            <line className="frr-cursor" x1={cursor} x2={cursor} y1={0} y2={100}/>
            {other&&<polyline data-series="fixed" points={points(other)}/>}
            <polyline data-series="chosen" points={points(current)}/>
          </svg>
          {reference&&<i style={{left:cursor+"%",top:y(reference.chance)+"%"}}/>}
          <i className="fob-dot" style={{left:cursor+"%",top:y(risk.chance)+"%"}}/>
          <div className="frr-hours">{xTicks.map(j=>
            <span key={j} style={{left:j+"%"}}>{compact(horizon*j/100)}</span>)}</div>
        </div>
      </div>
      <div className="frr-range">
        <label htmlFor="fob-budget">Minutes down</label>
        <Input density="compact" id="fob-budget" type="range" aria-label="Budget on chart" min={0} max={horizon}
          step="any" value={budget} aria-valuetext={minutes(budget)}
          onChange={e=>change(Math.min(horizon,Math.round(Number(e.target.value)*100)/100))}/>
        <span>{minutes(budget)}</span>
      </div>
      <p>Choose any point on the curve. The budget counts all downtime over {minutes(horizon)}, including separate interruptions.</p>
    </section>
    <section className="frr-pane fob-severe" aria-label="Severe incidents">
      <h3>Severe incidents</h3>
      <dl>
        <div><dt>Mean downtime</dt><dd data-risk="mean">{minutes(mean)}</dd></div>
        <div><dt>Mean when over budget</dt><dd data-risk="conditional">{risk.conditional===null?"Unresolved":minutes(risk.conditional)}</dd></div>
        <div><dt>Mean excess per shift</dt><dd data-risk="above">{minutes(risk.above)}</dd></div>
        <div><dt>Percentile {Number((100*level).toFixed(3))}</dt><dd data-risk="quantile">{minutes(tail.minutes)}</dd></div>
        <div><dt>Mean of worst {compact(100*(1-level))}%</dt><dd data-risk="worst">{minutes(tail.worst)}</dd></div>
        <div><dt>No interruption</dt><dd data-risk="unbroken">{pct(uninterrupted)}</dd></div>
        <div><dt>Down the whole shift</dt><dd data-risk="all">{pct(entirelyDown)}</dd></div>
      </dl>
      <small>Exceedance range {interval(risk.low,risk.high)}. Numerical approximation only. Check rates and real staffing separately.</small>
      {reference&&<p data-difference>Difference from {compare!.title} · {amount(100*(risk.chance-reference.chance))} percentage points.</p>}
    </section>
  </div>;
}

export function History({states,setting}:{states:OutageBody[];setting:Target}){
  return <div className="fob-history" role="table" aria-label="Exposure by inspection">
    <div role="row"><span role="columnheader">Elapsed min</span><span role="columnheader">Mean min</span>
      <span role="columnheader">Over budget</span><span role="columnheader">P{Number((100*setting.level).toFixed(3))} min</span></div>
    {states.map((s,i)=>{
      const result=summarize(s,setting);
      return <div role="row" data-inspection={i+1} key={i}>
        <span role="cell">{compact(s.horizon)}</span><span role="cell">{amount(result.mean)}</span>
        <span role="cell" data-status={result.risk.status}>{pct(result.risk.chance)}</span>
        <span role="cell">{amount(result.tail.minutes)}</span>
      </div>;
    })}
  </div>;
}

export function Comparison({rows,setting,pick,show,selected,reference}:{
  rows:Line[];setting:Target;pick:(i:number)=>void;show:(i:number)=>void;selected:number;reference:number;
}){
  return <div className="fob-list" role="group" aria-label="Evaluated curves">
    <div><span>Study</span><span>Mean min</span><span>Exceeds</span><span>Compare</span></div>
    {rows.map(({data,title},i)=>{
      const {risk,mean}=summarize(data,setting);
      return <div key={i}>
        <SurfaceButton aria-label={"Inspect "+title} aria-pressed={selected===i} onClick={()=>pick(i)}>
          <span>{title}</span>
          <span>{amount(mean)}</span>
          <span data-status={risk.status}>{pct(risk.chance)}</span>
        </SurfaceButton>
        <SurfaceButton aria-label={"Compare with "+title} disabled={selected===i} aria-pressed={reference===i}
          onClick={()=>show(i)}>{i===selected?"Shown":i===reference?"Pinned":"Pin"}</SurfaceButton>
      </div>;
    })}
  </div>;
}
