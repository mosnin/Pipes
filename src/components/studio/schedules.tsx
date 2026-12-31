"use client";

import { useMemo, useState } from "react";
import { Action, Progress } from "@/components/cloud/ui";
import { useCloud } from "@/components/cloud/data";
import { Download } from "@/components/ui/icon";
import { sameContent } from "@/domain/studio/composition";
import { materialize, requested, studySchema, type Study, type StudyInput, type StudySpec, type Progress as Turn } from "@/domain/studio/study";
import { schedulePlan as plan, type ScheduleReport } from "@/domain/studio/schedules/run";
import { startingOrders, timedStreams } from "@/domain/studio/schedules/seed";
import { Head, saveFile } from "./controls";
import { message, number, useStudio } from "./context";
import { policyLabel, ScheduleSetup, symbol } from "./schedule-setup";
import { OrderMatrix } from "./schedule-map";
import { DispatchPanel } from "./dispatch";
import "./schedules.css";

type Props={start:(spec:StudyInput)=>Promise<boolean>;progress?:Turn;stop:()=>void};

function Scorecard({data,previous}:{data:Study;previous?:ScheduleReport}) {
  const {a,update}=useStudio();
  const stats=data.schedules!;
  const headers=["Passes","Misses","Return","Team gap","Guards","States","Rules"];
  return <div className="sg-score st-block st-list">
    <div className="sg-scoreline sg-scorehead">
      <span>Fixed designs</span>{headers.map(h=><span key={h}>{h}</span>)}<span>Inspect</span>
    </div>
    {stats.designs.map((d,i)=>{
      const c=data.candidates[i],name=data.selected?i?"Candidate":"Reference":"Original";
      const old=previous?.designs[i];
      const compare=(value?:number,before?:number)=>value===undefined?"—":
        before!==undefined && value!==before ? before+" → "+value:value;
      const cells=[old?compare(d.passes,old.passes):d.passes+" / "+stats.orders,compare(d.misses,old?.misses),
        compare(d.returnWithin,old?.returnWithin),compare(d.longestGap,old?.longestGap),compare(d.guards,old?.guards),
        d.states,d.passed+" / "+d.rules];
      return <div className="sg-scoreline" key={i}>
        <div><h3>{name}</h3><small>{policyLabel(c.schedule?.policy)}</small></div>
        {cells.map((v,k)=><span key={k} data-ok={k===0 ? d.passes===stats.orders : k===6?d.verified:undefined}>
          <small>{headers[k]}</small>{v}
        </span>)}
        <div>{c.schedule && <Action aria-label={"Draft "+name} onClick={()=>update(()=>materialize(a,c),
          "Opened an exploratory draft. Review the new rules before saving.","States","")}>Draft</Action>}</div>
      </div>;
    })}
    <p>{previous && "Arrows compare the last test with this one. "}Misses count commands on the original clock. Return and team gap are worst-case event counts. A schedule also needs to pass the physical checks.</p>
    <div className="sg-verdict">
      <strong data-ok={data.confirmed}>{data.confirmed?"Confirmed on these tests":data.safe?"Checks passed · replication needed":"Review failures"}</strong>
      {!!data.selected && <span>{stats.gains.length} gains · {stats.regressions.length} losses · {stats.uncertain.length} uncertain</span>}
      {!data.spec.finer && <span>Single step</span>}
      {!!stats.overlap.length && <span className="sg-alert">{stats.overlap.length} repeated {stats.overlap.length===1?"requirement":"requirements"}</span>}
      {!!data.reducedTiming?.length && <span className="sg-alert">Trigger coverage decreased</span>}
    </div>
  </div>;
}

function Workspace({start,progress,stop}:Props) {
  const {a,study,schedulePlan,change}=useStudio();
  const saved=study?.schedules?study:undefined;
  const [setup,edit]=useState(!saved);
  const { params } = useCloud();
  const [direct] = useState(() => params.get("panel") === "reports");
  const [policy,switchTo]=useState(direct && !!saved);
  const [inspected,open]=useState<number>();
  const [visited,visit]=useState(direct && !!saved);
  const [draft,set]=useState<StudySpec>(()=>studySchema.parse(saved?requested(saved):schedulePlan?.input??startingOrders(a)));
  const data=setup?undefined:saved;
  const spec=data?requested(data):draft,s=spec.schedules!;
  const active=useMemo<Partial<ReturnType<typeof plan>> & {issue?:string}>(()=>{
    const input=studySchema.safeParse(spec);
    if(!input.success) return {issue:input.error.issues.slice(0,2).map(i=>i.path.join(".")+" · "+i.message).join(" ")};
    try {return plan(a,input.data);} catch(error) {return {issue:message(error)};}
  },[a,spec]);
  const run=active.plan,family=active.family;
  const previous=schedulePlan && sameContent(studySchema.parse(schedulePlan.input),spec)?schedulePlan.previous:undefined;
  function narrow(prefix:number[]) {
    set({...spec,schedules:{...s,prefix}});
    edit(true);
  }
  const required=s.required?.length??0;
  const key=JSON.stringify([s,!!data,spec.finer]);
  return <div className="sg">
    <Head title="Schedule comparison" detail={run?
      run.orders+" orders · "+run.designs+(run.designs===1?" design":" designs")+" · "+run.runs+" simulations"+(run.preparation?" + "+run.preparation+" setup runs":"")+" · "+number(run.work,true)+" sampled values":
      "Check the streams and the simulation budget."}>
      {progress?<><Progress value={progress.index} total={progress.total} label="Simulating orders"/><Action onClick={stop}>Stop</Action></>:<>
        {run && <Action onClick={()=>saveFile("schedule-plan.json",JSON.stringify(spec,null,2))}><Download/>Plan JSON</Action>}
        {data?<><Action onClick={()=>{visit(true);switchTo(!policy);}} aria-pressed={policy}>{policy?"Order map":"Dispatch policy"}</Action>
          <Action onClick={()=>{switchTo(false);visit(false);open(undefined);edit(true);}}>Edit plan</Action>
          <Action primary onClick={()=>change("Evidence")}>Record or export</Action></>:<>
          {saved && <Action onClick={()=>{set(requested(saved));edit(false);}}>Back to results</Action>}
          <Action primary disabled={!run} onClick={async()=>{if(await start(spec)){edit(false);if(direct){visit(true);switchTo(true);}}}}>
            {run?"Run "+run.orders+" schedules":"Run schedules"}
          </Action>
        </>}
      </>}
    </Head>
    <div inert={!!progress} className="sg-body" data-editing={!data}>
      {!data && <ScheduleSetup spec={draft} change={set}/>}
      <div className="sg-main">
        {data && !policy && <Scorecard data={data} previous={previous}/>}
        {!data && <div className="st-block st-list sg-plan">
          <div className="st-strip">
            <h3>{s.candidate?"Fixed designs":"Original system"}</h3><small>{required} design requirements</small>
          </div>
          {s.candidate && <div className="sg-summary">
            <span>Reference<strong>{policyLabel(s.reference)}</strong></span>
            <span>Candidate<strong>{policyLabel(s.candidate)}</strong></span>
          </div>}
          <p>Freeze the controls before testing any order. Each stream advances only on its own turns.</p>
          {previous && <p className="sg-alert">This plan adds a requirement from the last comparison. Use new inputs for independent validation.</p>}
        </div>}
        {active.issue && <div className="st-block st-list"><h3>Plan on hold</h3><p role="alert">{active.issue}</p></div>}
        {visited && data && <div hidden={!policy}><DispatchPanel key={key} data={data} direct={direct} order={i=>{
          open(i);switchTo(false);
          requestAnimationFrame(()=>document.querySelector(".sg-detail")?.scrollIntoView({block:"nearest"}));
        }}/></div>}
        {family && !policy && <>
          <div className="sg-key">
            {s.lanes.map((l,i)=><span key={i}><b>{symbol(i)}</b>{a.book.scenarios?.find(t=>t.id===l.source)?.name??l.source} · {l.batch} per turn</span>)}
            <span>{s.slots} turns · {number(s.cadence)} {a.book.time.unit} apart</span>
            {!!family.overlap.length && !data && <span className="sg-alert">{family.overlap.length} {family.overlap.length===1?"order matches":"orders match"} requirements</span>}
          </div>
          <OrderMatrix key={key} inspected={inspected} s={s} family={family} data={data} selectStart={narrow}/>
        </>}
      </div>
    </div>
  </div>;
}

export function Schedules(props:Props) {
  const {a,change}=useStudio();
  if(timedStreams(a).length<2) return <div className="sg">
    <Head title="Schedule comparison" detail="Add two scenarios with timed commands to combine their batches.">
      <Action onClick={()=>change("Scenarios")}>Open scenarios</Action>
    </Head>
    <div className="st-block st-list">
      <h3>Build the test inputs</h3>
      <p>Use the same sampling period and state bindings for both streams. You can add sensor responses and delayed commands through a separate background scenario.</p>
      <p>For a worked example, open Peak evaluation demand and choose Checks → Schedules.</p>
    </div>
  </div>;
  return <Workspace {...props}/>;
}
