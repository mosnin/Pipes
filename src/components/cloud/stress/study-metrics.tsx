"use client";

import {useMemo} from "react";
import type {StudyResult} from "../../../../integrations/fabric1/study.mjs";
import type {BatchResult} from "../../../../integrations/fabric1/batch.mjs";
import {schedulingMetrics} from "../../../../integrations/fabric1/metrics.mjs";

const methods=["Design","Compose","Evaluate","Read evidence","Retest"];
const count=(n:number)=>n.toLocaleString("en-US");
const time=(ms:number)=>ms<1000?ms+" ms":(ms/1000).toFixed(2)+" s";

export function StudyMetrics({result}:{result:StudyResult|BatchResult}){
  const record=useMemo(()=>{
    try{return schedulingMetrics(result);}
    catch{return;}
  },[result]);
  if(!record)return null;
  const readings=record.rows.flatMap(r=>r.readings);
  const steps=record.rows.flatMap(r=>r.steps);
  const samples=readings.reduce((n,r)=>n+r.trials*r.rows.length*3,0);
  const rows=methods.map((method,key)=>{
    const calls=steps.filter(([k])=>k===key);
    return {method,calls:calls.length,failed:calls.filter(([,ok])=>!ok).length,total:calls.reduce((n,s)=>n+s[2],0)};
  }).filter(r=>r.calls);
  return <details className="mix-example study-metrics">
    <summary>Timing and MLflow evidence</summary>
    <div className="handoff-content">
      <div className="handoff-facts">
        <div><small>Tool calls</small><strong>{record.calls}</strong></div>
        <div><small>Assessments</small><strong>{readings.length}</strong></div>
        <div><small>Path cases</small><strong>{count(samples)}</strong></div>
      </div>
      <table aria-label="Observed call times"><thead><tr>
        <th>Operation</th><th>Calls</th><th>Failed</th><th>Time</th>
      </tr></thead>
      <tbody>{rows.map(r=><tr key={r.method}>
        <th scope="row">{r.method}</th><td>{r.calls}</td><td>{r.failed}</td><td>{time(r.total)}</td>
      </tr>)}</tbody></table>
      <p>Time sums measured calls. Parallel calls can overlap. Case duration and cost in the file are simulated. A held result can follow a successful call.</p>
      <div className="cloud-actions">
        <a className="cloud-action" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(record))}
          download="fabric1-schedule-metrics.json">Download MLflow evidence</a>
      </div>
      <p>Only numbered results, policy settings, service mix and measurements leave this view when you download. Treat these as private. No data goes to a tracker automatically.</p>
      <code className="handoff-command">python import_studies.py fabric1-schedule-metrics.json --check</code>
    </div>
  </details>;
}
