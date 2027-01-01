"use client";
import {useState} from "react";
import type {Proof} from "@/domain/studio/reach/record";
import type {Search} from "@/domain/studio/reach/search";
import {Action} from "@/components/cloud/ui";
import {Field,Menu} from "../controls";
import {Pages} from "../merge/shared";
import {at,format,status,time,tone} from "./format";

type View={p:Proof;exact:boolean};
const reasons={budget:"Trial budget reached",work_limit:"Calculation budget reached",verified:"Setting verified",exhausted:"Grid exhausted"};
export function SearchGrid({p,exact,search,test,busy,edit}:View&{
  search?:(s:Search)=>void;test?:()=>void;busy:boolean;edit?:()=>void;
}){
  const [steps,divide]=useState<Search["divisions"]>(p.search?.divisions??64);
  const [cap,allow]=useState(String(p.search?.budget??Math.min(8,p.budget)));
  const run=p.run,choice=run?.pick;
  const active=p.status!=="within"&&p.status!=="unrated"&&p.plan.options.length>0;
  const ok=/^[1-9][0-9]{0,2}$/.test(cap)&&+cap<=128;
  const current=steps===p.search?.divisions&&+cap===p.search?.budget;
  return <>
    <div className="st-block st-list">
      <div className="pg-line">
        <h3>Change one setting</h3>{edit&&<Action onClick={edit}>Edit load plan</Action>}
      </div>
      {!active?<p>{p.status==="within"?"Every monitored state already satisfies its limit.":p.status==="unrated"?
        "Add at least one limit to the load plan.":"Add at least one setting and endpoint to the load plan."}</p>:<>
        <p>Test {p.plan.options.length} setting ranges from the smallest fraction upward. Each trial checks the whole system. Fractions measure distance to the endpoint.</p>
        <div className="lh-form">
          <Menu label="Divisions per range" value={String(steps)} disabled={!search||busy} options={["4","8","16","32","64"]}
            choose={v=>divide(Number(v) as Search["divisions"])}/>
          <Field label="Trial budget" type="number" min={1} max={128} step={1} disabled={!search||busy}
            value={cap} onChange={e=>allow(e.target.value)}/>
          {search&&<Action primary disabled={busy||!ok} onClick={()=>search({divisions:steps,budget:+cap})}>Find setting</Action>}
        </div>
        <small>{ok?"Up to "+Math.min(p.budget,+cap,steps*p.plan.options.length)+" trials on this grid. Search stops at the first verified setting.":"Enter a budget from 1 to 128."}</small>
      </>}
      {!run&&active&&p.plan.options.map(o=><div key={o.path} className="pg-line"><b>{o.path}</b><span>Endpoint {o.to}</span></div>)}
    </div>
    {run&&p.search&&<div className="st-block st-list">
      <div className="pg-line"><h3>{reasons[run.stop]}</h3>
        <small>{run.rows.length} trials · {p.search.divisions} divisions · budget {p.search.budget}</small></div>
      {!current&&<p data-pg="warn">The controls changed. These results use the previous search.</p>}
      {choice&&<div className="pg-line">
        <div><b>{choice.path} · {choice.from} → {choice.value}</b>
          <p>{run.least?"Smallest verified fraction on this grid. All smaller changes breached a limit.":
            "This change passed. A smaller change may also work."}</p>
        </div>
        {test&&<Action primary disabled={busy||!current} onClick={test}>Preview setting</Action>}
      </div>}
      {!choice&&<p>No verified change in the tested trials. Larger budgets or other ranges may give different results.</p>}
      <Pages rows={run.rows} unit="trials" show={list=>list.map(row=>
        <div className="lh-trial" key={row.id}>
          <div><b>{row.path}</b><small>{row.tick}/{p.search!.divisions} toward {row.to}</small></div>
          <div><small>Trial value</small>{row.value??"—"}</div>
          <div data-pg={tone(row.status)}>{status[row.status]}
            {row.first!==undefined&&<small>{p.coordinates[row.first].path} by {time(p,row.by)} {p.unit}</small>}
            {row.reason&&<small>{row.reason}</small>}</div>
        </div>)}/>
      {choice?.peak&&<Forecast p={p} values={choice.peak} exact={exact}/>}
    </div>}
  </>;
}
export function Forecast({p,exact,values}:View&{values:(string|undefined)[]}){
  return <div>
    <h3>All-time upper bounds</h3>
    <Pages rows={p.states} unit="forecasts" show={rows=>rows.map(r=>
      <div className="pg-forecast" key={r.i}>
        <b>{p.coordinates[r.i].path}</b>
        <div><small>Current</small>{format(r.peak,exact)}</div>
        <div><small>Candidate</small>{format(values[r.i],exact)}</div>
        <div><small>Limit</small>{format(r.limit,exact)}</div>
      </div>)}/>
  </div>;
}

export function Method({p,exact}:View){
  const target=p.coordinates[p.grid.target];
  return <>
    <div className="st-block st-list">
      <h3>Signed response</h3>
      <p>Both runs start at zero deviation from the same nominal trajectory. Each bounded rate can change independently. These are absolute deviations in each state’s own units.</p>
      <p>The lower bound uses a specific sequence of signed rates. The upper bound includes changes between grid points. Different target states can need different inputs.</p>
      <div className="pg-stats">
        <div><small>Cells</small><b>{p.grid.count}</b></div>
        <div><small>Step · {p.unit}</small><b>{at(p,1)}</b></div>
        <div><small>Horizon · {p.unit}</small><b>{at(p,p.grid.count)}</b></div>
        <div><small>End norm bound</small><b>{format(p.q,exact)}</b></div>
      </div>
      <p>{p.tail?"The end norm is below one. A geometric bound covers every later interval.":"The end norm does not prove contraction. Results stop at the horizon."}
        {" "}The calculation rounds outward with {p.kernel.bits} fractional bits and Taylor order {p.kernel.order}.</p>
      <small>System · {p.source}</small>
      <small>Report · {p.expected}</small>
    </div>
    <div className="st-block">
      <h3>Inputs to {target.path}</h3>
      <p>Each row bounds a separate rate’s contribution to the varying peak through {at(p,p.grid.count)} {p.unit}.</p>
      <Pages rows={p.contributions} unit="rates" show={rows=>rows.map(row=>
        <div className="pg-forecast" key={row.j}>
          <b>{p.coordinates[row.j].path}</b>
          <div><small>Rate limit</small>{format(p.states[row.j].rate,exact)}</div>
          <div><small>Lower</small>{format(row.low,exact)}</div><div><small>Upper</small>{format(row.high,exact)}</div>
        </div>)}/>
    </div>
    <div className="st-block">
      <h3>Final deviations</h3>
      <p>All coordinates at {at(p,p.path.stop)} {p.unit} for the input chosen for {target.path}.</p>
      <Pages rows={p.states} unit="coordinates" show={rows=>rows.map(r=><div className="pg-forecast" key={r.i}>
        <b>{p.coordinates[r.i].path}</b><div><small>Lower</small>{format(p.path.final[r.i].low,exact)}</div>
        <div><small>Upper</small>{format(p.path.final[r.i].high,exact)}</div>
        <div><small>Unit</small>{p.coordinates[r.i].unit}</div>
      </div>)}/>
    </div>
  </>;
}
