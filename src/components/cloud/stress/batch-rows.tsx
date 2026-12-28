"use client";
import {useState} from "react";
import {compareLevels} from "@/domain/cloud/stress/levels";
import type {Candidate} from "@/domain/cloud/stress/library";
import {planStudy} from "../../../../integrations/fabric1/study.mjs";
import {requestFor,type Batch,type BatchPlan} from "../../../../integrations/fabric1/batch.mjs";
import type {useBatch} from "./use-batch";
import {Action,Jump,Section,percent,short} from "../ui";
import {advice,Download,Evidence} from "./agent-study";

const states={
  pending:"Pending",running:"Running",current:"Current",proposal:"Proposed",held:"Held",
  confirmed:"Checked",stopped:"Stopped",paused:"Paused",invalid:"Invalid"
};
const labels={report:"Read report",version:"Evaluate version",design:"Design from goal",assembly:"Compose versions"};
const margin=(n:number)=>(n>0?"+":"")+(n*100).toFixed(2)+" pp";

export function BatchRows({input,plan,run,draft,labelsByVersion}:{
  input:Batch;plan:BatchPlan;run:ReturnType<typeof useBatch>;draft:boolean;labelsByVersion:Map<string,Candidate>
}){
  const {result,live,launch}=run;
  const [selected,choose]=useState<string>();
  const [prior,reset]=useState(result?.id);
  if(prior!==result?.id){reset(result?.id);choose(undefined);}
  const current=selected??result?.weakest?.id;
  const index=Math.max(0,plan.items.findIndex(i=>i.id===current));
  const active=plan.items[index];
  const detail=live.rows[active.id];
  const record=detail?.result;
  const item=requestFor(input,index);
  const operation=planStudy(item,draft);
  const config=item.options;
  const range={mix:item.mix,shift:item.shift,comparisons:item.comparisons};
  const source=item.source;
  const info="version" in source?labelsByVersion.get(source.version):undefined;
  const checkpoint=detail?.checkpoint;
  const weakest=result?.weakest;
  const levels=result&&compareLevels(labelsByVersion,input,result);
  const root=[...labelsByVersion.values()].find(c=>c.role==="assembly");
  return <>
    <Section title={launch?"Study results":"Study queue"} actions={<small>{plan.items.length} {plan.items.length===1?"study":"studies"}</small>}>
      {levels&&<div role="region" aria-label="Assembly comparison" className="handoff-content batch-weak">
        <div className="handoff-line"><strong>{levels.relationship==="modules_only"?"Only the assembly falls short":
          levels.relationship==="parent_only"?"Check component targets":levels.relationship==="both"?"All bounds meet target":"Review both levels"}</strong>
          <Action onClick={()=>choose(levels.assembly.id)}>Inspect assembly</Action></div>
        <p>{levels.met} of {levels.total} original versions reach their own targets.
          {" "}The assembly includes {levels.instances} installations. Its proposal reaches {percent(levels.assembly.bound)} against {percent(levels.assembly.target)}.</p>
        <p>Shared deadlines, queues and local edits can change the result. This comparison cannot isolate a cause.</p>
      </div>}
      {weakest&&<div className="handoff-content batch-weak">
        <div className="handoff-line"><strong>Smallest margin</strong>
          <Action onClick={()=>choose(weakest.id)}>{weakest.id} · path {weakest.path}</Action></div>
        <p>{percent(weakest.bound)} lower bound against a {percent(weakest.target)} target ({margin(weakest.margin)}).
          {" "}{result.losses} paired losses across the latest results. Each margin uses the system’s own scheduling target.</p>
      </div>}
      <div className="batch-rows" role="group" aria-label="Study rows">
        <div><span>Study</span><span>State</span><span>{launch?"Bound":"Calls"}</span></div>
        {plan.items.map(({id,mode,maximum},i)=>{
          const row=live.rows[id];
          const status=row?.status??"pending";
          const evidence=row?.result?.confirmation??row?.result?.initial;
          const source=input.items[i].source;
          const entry="version" in source?labelsByVersion.get(source.version):undefined;
          const name="version" in source?entry?.name??id:"design" in source?source.design.name:source.assembly.name;
          const depth=entry?.paths[0]?.path.split(".").length??0;
          const meta=entry?.paths.length?entry.paths[0].path+(entry.paths.length>1?" +"+(entry.paths.length-1):""):
            "version" in source?short(source.version):id;
          return <Action key={id} data-state={status} aria-pressed={index===i} onClick={()=>choose(id)}>
            <span data-depth={Math.min(2,depth)}><strong>{name}</strong><small>{meta}</small></span>
            <span>{launch?states[status]:labels[mode as keyof typeof labels]}</span>
            <span>{launch?evidence?percent(evidence.proposed.bound):row?row.used+" / "+maximum:"—":maximum}</span>
          </Action>;
        })}
      </div>
    </Section>
    <Section title={info?.name??active.id} actions={<small>{detail?.used??0} of {active.maximum} calls</small>}>
      <div className="handoff-content">
        <small>Study {active.id}{info?.paths.length?" · "+info.paths.map(p=>p.path+(p.adapted?" (adapted)":"")).join(" · "):""}</small>
        {"design" in source?<p>{source.design.name} · {source.design.goal}</p>:
          "assembly" in source?<p>{source.assembly.name} · {source.assembly.wiring.parts.length} components · {source.assembly.goal}</p>:
          <div className="cloud-actions">
            <Jump href={"/systems?version="+source.version}>Version {short(source.version)}</Jump>
            {"report" in source&&<Jump href={"/evaluations?report="+source.report}>Report {short(source.report)}</Jump>}
          </div>}
        {root&&info?.paths.length===1&&<div className="cloud-actions">
          <Jump href={"/systems?version="+root.version+"&impact=1&path="+encodeURIComponent(info.paths[0].path)}>Inspect installation</Jump>
        </div>}
        {config&&<p>{config.trials} trials · {config.objective} · Seed {config.seed}</p>}
        {record?.reason&&<p>{advice[record.reason]??"Check the saved records and grant before retrying."}</p>}
        {!!record?.warningCount&&<p>{record.warningCount} design warnings. Inspect this version before release.</p>}
        {record?.status==="proposal"&&<p>Retest this proposal on fresh trials before human review.</p>}
        {record?.status==="confirmed"&&<p>Fresh trials passed. The draft still requires a release decision.</p>}
        <details className="mix-example"><summary>Assignment and calls</summary>
          <p>{operation.calls.join(" → ")}</p>
          <pre className="cloud-code">{JSON.stringify(item,null,2)}</pre>
        </details>
        <div className="cloud-actions">
          {checkpoint&&<Download data={checkpoint} file={"checkpoint-"+active.id} label="Save checkpoint"/>}
          <Download data={item} file={"study-"+active.id} label="Save single study" compact/>
          {record?.confirmation&&<Jump href={"/evaluations?report="+record.confirmation.report}>Read confirmation</Jump>}
        </div>
      </div>
      {record?.initial&&<Evidence name="Source" record={record.initial} range={range}/>}
      {record?.confirmation&&<Evidence name="Confirmation" record={record.confirmation} range={range}/>}
    </Section>
  </>;
}
