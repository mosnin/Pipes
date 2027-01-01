"use client";
import { useEffect, useRef, useState } from "react";
import { useCloud,useAction } from "@/components/cloud/data";
import { Action,canEdit } from "@/components/cloud/ui";
import { useShell } from "@/components/shell/preferences";
import type { Ready } from "./worker";
import { label } from "./compare";
import { Field } from "../controls";
import { message,useStudio } from "../context";
import { fraction } from "../invariance/display";

export function HandOff({data,exact,draft,busy,keep}:{data:Ready;exact:boolean;draft:boolean;busy:boolean;keep:()=>void}){
  const {result:s,file}=data;
  const {dirty,saved,save}=useStudio();
  const {go,guest}=useCloud();
  const {role}=useShell();
  const {submit,busy:working,error}=useAction();
  const [issue,warn]=useState("");
  const [hold,edit]=useState(String(s.plan.horizon/2));
  const [saving,wait]=useState(false);
  const current=useRef(false);
  useEffect(()=>{current.current=true;return()=>{current.current=false;};},[]);
  const t=s.trial;
  if(t.status!=="optimal"||!t.paths.length)return <p className="iv-note">Select a feasible set with at least one signal in Compare.</p>;
  const disabled=!!busy||!!working||saving;
  const ready=!draft&&!dirty&&saved===file.source;
  const ok=hold.trim()!==""&&Number.isFinite(Number(hold))&&Number(hold)>=0&&Number(hold)<s.plan.horizon;
  async function create(){
    if(!ready||disabled||!ok)return;
    try{
      warn("");
      const {source,inspect,expected}=file;
      const version=await submit("signals",{request:{source,expected,inspect,hold:Number(hold)}});
      if(version&&current.current)go("/systems?version="+version.id);
    }catch(e){warn(message(e));}
  }
  return <section className="iv-layout" aria-label="Signal project">
    <div>
      <div className="st-strip"><h3>Run one decision with a team</h3><small>{t.paths.length+s.controls.length+1} tasks</small></div>
      <p className="iv-note">Collectors record each shared reading once. A separate team confirms the commands. A person who did neither reviews the combined evidence before the readings expire.</p>
      <div className="iv-cell"><span>Selected set</span><strong>{label(s,t)}</strong></div>
      <div className="iv-cell"><span>Maximum modeled cost</span><strong>{fraction(t.total,exact)}</strong></div>
      <div className="iv-cell"><span>Time available for collection, review and hold</span><strong>{s.plan.horizon} {s.timeUnit}</strong></div>
      <div className="sig-fields">
        <Field label="Required hold" type="number" min={0} value={hold} onChange={e=>edit(e.target.value)}/>
        <span>For review<strong>{ok?Number((s.plan.horizon-Number(hold)).toPrecision(6))+" "+s.timeUnit:"—"}</strong></span>
      </div>
      {!ok&&<p className="iv-warning">Leave time for the team to finish before the horizon. Use Plan to adjust the horizon.</p>}
      <div className="st-strip">
        {guest||canEdit(role)?draft?<Action primary disabled={disabled} onClick={keep}>Keep plan</Action>:
          !ready?<Action primary disabled={disabled} onClick={async()=>{wait(true);try{await save("");}finally{wait(false);}}}>Save source</Action>:
          <Action primary disabled={disabled||!ok} onClick={create}>{working?"Rechecking…":"Draft signal system"}</Action>:
          <small>Ask a workspace editor to draft this round.</small>}
        <small>{guest?"Sample workspace · This tab only":"Review and publish the system before launch."}</small>
      </div>
      {(issue||error)&&<p role="alert" className="iv-warning">{issue||error}</p>}
    </div>
    <aside className="iv-side">
      <div className="st-strip"><h3>Collection</h3><small>{t.paths.length} signals</small></div>
      {s.channels.filter(c=>t.paths.includes(c.path)).map(c=><div key={c.path} className="iv-cell"><span>{c.path}</span><strong>{c.seenBy.length} subscribers</strong></div>)}
      <div className="st-strip"><h3>Confirmation</h3><small>{s.controls.length} controls</small></div>
      {s.controls.map(c=><div key={c.path} className="iv-cell"><span>{c.path}</span><strong>{s.matrix.rules.find(r=>r.path===c.path)?.observes.join(", ")||"Fixed"}</strong></div>)}
      <p className="iv-note">Each project is a fresh round. The summary records a reviewed model decision. It grants no permission to send commands. Candidate readings from this page stay out of the project.</p>
    </aside>
  </section>;
}
