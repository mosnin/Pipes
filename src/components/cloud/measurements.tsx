"use client";

import {useState} from "react";
import type {Task,Plan} from "@/domain/cloud/plan";
import type {Command,Project,WorkState} from "@/domain/cloud/runtime";
import {ticketFor,type Observation,type Measurement} from "@/domain/cloud/measurement";
import type {MeasurementOrigin} from "@/domain/cloud/measurement-plan";
import type {Decision} from "@/domain/studio/decision/simulate";
import {Input,Textarea} from "@/components/ui/input";
import {Action,CloudLink,InputGroup,short} from "./ui";
import {useCloud} from "./data";
import "./measurements.css";

const unit=(x:number,u:string)=>String(x)+(u?" "+u:"");
const count=(n:number)=>n+(n===1?" credit":" credits");
function observation(w:WorkState) {
  if(w.trial && w.evidence && w.result) {
    try{return JSON.parse(w.result) as Observation;}catch{return;}
  }
}
export function EvidenceReading({work}:{work:WorkState}) {
  const row=observation(work);
  if(!row)return <p className="whitespace-pre-wrap">{work.result??"Awaiting result"}</p>;
  return <div className="obs-readout">
    <strong>{unit(row.value,row.unit)} at {unit(row.at,row.timeUnit)}</strong>
    <small>Trial {row.trial} · Evidence {row.evidence}</small>
    <small>{work.route?"Remaining models "+work.route.slice(1).split("_").map(n=>"M"+n).join(", "):"No compatible model"}</small>
  </div>;
}
export function MeasurementRequest({value:t}:{value:Measurement}) {
  const settings=Object.entries(t.settings).map(([path,value])=>path+" "+value).join(" · ");
  return <div className="obs-readout">
    <small>Observation · {count(t.cost)}</small>
    <strong>{t.path} at {unit(t.at,t.timeUnit)} · ± {unit(t.tolerance,t.unit)}</strong>
    <small>{settings || "Installed settings"}</small>
  </div>;
}
type InputProps={
  project:Project;task:Task;act:(command:Command)=>Promise<void>;
  busy:boolean;running:boolean;
};
export function MeasurementForm({project,task,act,busy,running}:InputProps) {
  const t=task.measurement!,taskId=task.id,attempt=project.work[taskId].attempt;
  const {guest}=useCloud();
  const [value,type]=useState("");
  const [trial,name]=useState(""),[ref,setRef]=useState("");
  const [dollars,charge]=useState("0");
  const [failure,toggle]=useState(false),[reason,explain]=useState("");
  const costMicros=Math.round(Number(dollars)*1e6);
  const ticket=ticketFor(project.id,task.id,attempt);
  const valid=dollars!=="" && Number.isSafeInteger(costMicros) && costMicros>=0 && costMicros<=task.costMicros &&
    (failure?reason.trim().length>0:!!(trial.trim()&&ref.trim()&&value.trim())&&Number.isFinite(Number(value)));
  return <form className="cloud-form" onSubmit={e=>{
    e.preventDefault();
    if(!valid || busy)return;
    const result=failure?reason.trim():JSON.stringify({
      ticket,trial:trial.trim(),evidence:ref.trim(),at:t.at,unit:t.unit,timeUnit:t.timeUnit,value:Number(value)
    });
    void act({op:"report",taskId,attempt,result,success:!failure,costMicros});
  }}>
    {failure?<InputGroup label="Reason">
      <Textarea aria-label="Reason" value={reason} maxLength={2048} rows={3} density="compact" required onChange={e=>explain(e.target.value)}/>
    </InputGroup>:<>
      <small>{guest?"Sample only. Use fictional references.":"Check the trial conditions and original evidence before submitting."} Fabric1 calculates the route.</small>
      <InputGroup label={"Reading · "+(t.unit||"unitless")}>
        <Input aria-label="Measurement value" density="compact" required type="number" step="any" value={value} onChange={e=>type(e.target.value)}/>
      </InputGroup>
      <InputGroup label="Independent trial ID">
        <Input aria-label="Independent trial ID" density="compact" maxLength={96} required value={trial} onChange={e=>name(e.target.value)}/>
      </InputGroup>
      <InputGroup label="Evidence reference" description="Use a new ID for each trial and record. Letters, digits, dots, dashes and underscores only.">
        <Input aria-label="Evidence reference" density="compact" maxLength={96} required value={ref} onChange={e=>setRef(e.target.value)}/>
      </InputGroup>
    </>}
    <InputGroup label="Actual cost (USD)">
      <Input aria-label="Actual cost (USD)" density="compact" required type="number" min={0} max={task.costMicros/1e6} step={.000001} value={dollars} onChange={e=>charge(e.target.value)}/>
    </InputGroup>
    <div className="cloud-actions">
      <Action type="submit" primary disabled={!valid||busy}>{failure?"Report failure":"Submit reading"}</Action>
      <Action disabled={busy} onClick={()=>toggle(!failure)}>{failure?"Back to reading":"No reading"}</Action>
      {running && <Action disabled={busy} onClick={()=>act({op:"renew",taskId,attempt,leaseSeconds:300})}>Renew lease</Action>}
    </div>
  </form>;
}

function download(origin:MeasurementOrigin,spec:Decision) {
  const record={format:"fabric1.decision.v1",source:origin.source,spec,readings:[]};
  const href=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:"application/json"}));
  const a=document.createElement("a");
  a.href=href;a.download="fabric1-measurements.json";a.click();
  setTimeout(()=>URL.revokeObjectURL(href),1000);
}

// The project records the original trial references. A plan download is
// intentionally empty of those readings and starts a fresh comparison.
export function MeasurementSource({origin:r,plan,spec,project}:{
  origin:MeasurementOrigin;plan:Plan;spec?:Decision;project?:Project
}) {
  const {guest}=useCloud();
  const readings=project?plan.tasks.flatMap(t=>{
    const work=project.work[t.id];
    return t.measurement && work.trial?[{work,t:t.measurement}]:[];
  }):[];
  const used=readings.reduce((sum,x)=>sum+x.t.cost,0);
  return <section aria-label="Measurement plan" className="study-origin">
    <div className="cloud-bar">
      <div className="cloud-actions">
        <strong>Measurement plan</strong><small>{r.models} models · {r.branches} paths</small>
        <small>{project?used+" / "+count(r.limit):"At most "+count(r.credits)}</small>
      </div>
      <div className="cloud-actions">
        <CloudLink className="ref" href={"/studio?id="+r.source}>Source system</CloudLink>
        {r.study && <CloudLink className="ref" href={"/studio?study="+r.study}>Calibration</CloudLink>}
        {spec && <Action onClick={()=>download(r,spec)}>Export measurements</Action>}
      </div>
    </div>
    {readings.length>0 && <div className="obs-trail">
      {readings.map(({work,t})=><div key={work.trial}>
        <span>T{t.test+1} · {t.path}</span>
        <EvidenceReading work={work}/>
        <small>{count(t.cost)}</small>
      </div>)}
    </div>}
    <div className="study-conditions">
      <details>
        <summary>Evidence requirements</summary>
        {guest && <p>This sample uses simulated receipts. No equipment or external data sources are connected.</p>}
        <p>Each observation must come from an independently reset trial. Verify the evidence reference, units and settings. A final review records a finding only.</p>
        <p>Each path uses up to {r.depth} tests. The adaptive plan costs at most {count(r.credits)}.
          {r.fixed!==undefined?" A fixed panel costs "+count(r.fixed)+".":" No fixed panel works for every model."}
          {" "}Worker charges are tracked separately.</p>
        <p>{r.trials} simulations · {r.choices} actions · Plan <code title={r.plan}>{short(r.plan)}</code> · Intervals <code title={r.matrix}>{short(r.matrix)}</code></p>
        {spec && <p>Open the source system, choose Checks, Decisions and Replay file to inspect the exported plan. It includes settings and omits project readings.</p>}
      </details>
    </div>
  </section>;
}
