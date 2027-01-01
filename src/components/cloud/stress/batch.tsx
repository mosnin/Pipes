"use client";

import {useState,useRef,useEffect} from "react";
import {Input} from "@/components/ui/input";
import {Action,CloudTitle,Jump,Modes,Notice,Section,canEdit} from "../ui";
import {useCloud} from "../data";
import {planBatch,validBounds,type Batch,type BatchResult} from "../../../../integrations/fabric1/batch.mjs";
import {fromLink} from "./study-form";
import {Download,advice} from "./agent-study";
import {useBatchForm,type BatchProps} from "./batch-form";
import {useBatch} from "./use-batch";
import {StudyMetrics} from "./study-metrics";
import {BatchRows} from "./batch-rows";
import type {Limits} from "@/domain/cloud/stress/assess";
import "./batch.css";

const errors:Record<string,string>={
  ...advice,
  check_batch:"Use a batch of 1–32 studies. Set the budget and permissions outside the file.",
  check_item_id:"Use unique IDs up to 32 characters starting with a letter. Use only letters, digits, dashes and underscores.",
  check_family_size:"Reserve two comparisons per study and up to 64 in total.",
  duplicate_study:"Each assessment needs a distinct report, version or experiment.",
  batch_too_large:"Reduce the request to 512 KiB or less."
};
const names:Record<BatchResult["status"],string>={
  complete:"Batch complete",limited:"Budget reached",paused:"Batch paused",invalid:"Check batch",stopped:"Batch stopped"
};
const plural=(n:number)=>n+" "+(n===1?"call":"calls");
const sample="/evaluations?example=recovery&view=batch&mix=70,20,10&shift=10";

export function StudyBatch(props:BatchProps){
  const {params}=useCloud();
  const range=fromLink(params);
  if(!range)return <div className="cloud-pad">
    <Notice>Check the service mix, shift and comparison count. Nothing has run.</Notice>
    <Jump href="/evaluations?view=batch">New batch</Jump>
  </div>;
  return <Planner {...props} range={range}/>;
}

function Planner(props:BatchProps&{range:Limits}){
  const {data,report,range}=props;
  const {guest,exampleStress}=useCloud();
  const edit=canEdit(data.workspace.role);
  const form=useBatchForm(props,range,edit);
  const run=useBatch(data.workspace.id,edit);
  const {result,launch,running,rest,live}=run;
  const output=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(launch)output.current?.focus({preventScroll:false});},[launch,result]);
  const [chosen,approve]=useState("");
  const [cap,setCap]=useState<string>();
  const [threads,assign]=useState("2");
  const raw=launch?.input??form.assignment;
  const definition=JSON.stringify(raw);
  if(chosen&&chosen!==definition)approve("");
  const draft=launch?.draft??(edit&&!!chosen&&definition===chosen);
  const plan=planBatch(raw,draft);
  const accepted=plan.error?undefined:raw as Batch;
  const writing=plan.items.filter(i=>i.mode!=="report");
  const editorOnly=!!writing.length||draft;
  const budget=launch?.budget??Number(cap??plan.maximum);
  const parallel=launch?.parallel??Number(threads);
  const fits=plan.items.some(r=>r.maximum<=budget);
  const valid=validBounds(budget,parallel);
  const ready=!!accepted&&valid&&fits&&!form.loading&&!running&&(edit||!editorOnly);
  const issue=form.empty?form.mode==="json"?"Import a request or paste batch JSON.":"Choose one or more versions.":
    plan.error?((plan.at?"Item "+plan.at+". ":"")+(errors[plan.error]??"Check the batch format and each system assignment.")):"";
  const status=result?names[result.status]:running?"Running batch":"Batch plan";
  const completed=Object.values(live.rows).filter(r=>r.status!=="running").length;
  const counts=result?.counts;
  const start=()=>{
    if(!accepted||!ready)return;
    void run.start({input:accepted,budget,parallel,draft});
  };
  function editAgain(pending?:Batch){
    approve("");setCap(undefined);run.reset();
    if(pending)form.load(pending);
  }
  const heading=<CloudTitle title="Study batch" subline={data.workspace.name+" / "+(props.source?.plan.name??"Scheduling simulations")}>
    {guest&&exampleStress&&!report&&<Jump href={sample}>Try service recovery</Jump>}
    <Jump href={"/evaluations?view=agent"+(report?"&report="+report.id:"")}>Agent study</Jump>
    <Jump href="/evaluations">All reports</Jump>
  </CloudTitle>;
  const summary=<div ref={output} tabIndex={-1} className="batch-summary">
    <Section title={<span role="status">{status}</span>} actions={result?<Action onClick={()=>editAgain()}>Edit batch</Action>:
      accepted?<small>Up to {plural(plan.maximum)}</small>:null}>
      {accepted&&<div className="handoff-line handoff-range">
        <span>Normal {accepted.mix[0]}% · Slow {accepted.mix[1]}% · Outage {accepted.mix[2]}%</span>
        <span>{accepted.shift} pp shift</span>
      </div>}
      <div className="handoff-content">
        {!accepted&&<>
          <p role="alert">{issue}</p>
          <div className="cloud-actions"><Action disabled primary>Run batch</Action></div>
        </>}
        {accepted&&<>
          {launch&&<div className="handoff-facts">
            <div><small>Finished</small><strong>{completed} / {plan.items.length}</strong></div>
            <div><small>Calls used</small><strong>{result?.calls??live.calls} / {budget}</strong></div>
            <div><small>{running?"Reserved":"Peak active"}</small><strong>{running?live.reserved:result?.peak??0}</strong></div>
          </div>}
          {counts&&<div className="batch-counts">{Object.entries(counts).map(([name,n])=><span key={name}>{n} {name}</span>)}</div>}
          <div className="handoff-permit">
            <strong>{plan.comparisons} planned comparisons</strong>
            <p>The 5% error allowance covers all studies and their possible retests. A result that passes alone may be held here. Unused shares stay reserved.</p>
            <details className="mix-example"><summary>How to read a hold</summary>
              <p>Each comparison gets about {(5/plan.comparisons!).toFixed(4)}% before dividing across paths, schedules and service conditions. More comparisons mean wider uncertainty.</p>
              <p>Choose the systems and range before examining results. Changing either after seeing a hold needs independent evidence. Simulations assume independent trials within each condition.</p>
            </details>
          </div>
          {!launch&&<>
            <div className="mix-inputs">
              <label>Call limit<Input type="number" density="compact" min={1} max={160} value={cap??plan.maximum} onChange={e=>setCap(e.target.value)}/></label>
              <label>In parallel<Input type="number" density="compact" min={1} max={4} value={threads} onChange={e=>assign(e.target.value)}/></label>
              <Action onClick={()=>{setCap(undefined);assign("2");}}>Use full plan</Action>
            </div>
            {!valid?<Notice>Set 1–160 calls and 1–4 simultaneous studies using whole numbers.</Notice>:
              !fits?<Notice>Reserve enough for one complete study. The smallest needs {plural(Math.min(...plan.items.map(i=>i.maximum)))}.</Notice>:
              budget<plan.maximum?<p>Start the first study that fits. Unused calls return to the budget. Save unstarted work separately.</p>:
              <p>Each study reserves its maximum before starting. Failed requests count. The limit covers study tools and excludes agent discovery.</p>}
            {edit&&<Modes label="After qualifying results" choices={[["report","Stop at reports"],["draft","Retest in drafts"]]}
              value={draft?"draft":"report"} onSelect={v=>approve(v==="draft"?definition:"")}/>}
            {!!writing.length&&<p>{writing.length} {writing.length===1?"study creates a report":"studies create reports"}. Goals and assemblies also create drafts.</p>}
            {draft?<p>Every qualifying proposal creates a separate draft for fresh trials. Editing the assignment resets permission.</p>:
              !writing.length&&<p>Read only. This batch uses saved reports.</p>}
            {!edit&&editorOnly&&<Notice>Choose saved reports or ask an editor to generate evidence.</Notice>}
            <div className="cloud-actions">
              <Action primary disabled={!ready} onClick={start}>{draft?"Run and retest batch":"Run batch"}</Action>
              <Download compact data={accepted} file="batch" label="Save batch"/>
            </div>
            <small>No publication, external actions or project starts.</small>
          </>}
          {running&&<div className="cloud-actions">
            <Action disabled={run.pausing} onClick={run.pause}>{run.pausing?"Pausing after current calls…":"Pause batch"}</Action>
          </div>}
          {result&&<>
            {result.status==="limited"&&<p>The remaining calls cannot cover another full study. Review unstarted items and their original comparison count.</p>}
            {result.status==="stopped"&&<Notice>{errors[result.reason??""]??"Check the grant and saved records before resuming. Uncertain writes are excluded from pending work."}</Notice>}
            {!!result.retryAfterSeconds&&<p>Wait at least {result.retryAfterSeconds} seconds before retrying.</p>}
            {!!counts?.held&&<p>Review held results before proposing a change. Completing a batch never approves a release.</p>}
            <div className="cloud-actions">
              <Download data={result} file="batch-result" label="Export results"/>
              <Download data={accepted} compact file="batch" label="Save batch"/>
              {rest&&<>
                <Action primary onClick={()=>editAgain(rest)}>Review pending work</Action>
                <Download data={rest} compact file="pending" label="Save pending work"/>
              </>}
            </div>
            <StudyMetrics result={result}/>
            {rest&&<small>Only unstarted studies continue. Save interrupted studies from their individual rows.</small>}
          </>}
        </>}
      </div>
    </Section>
  </div>;
  const handoff=accepted?<Section title="Agent handoff"><div className="handoff-content">
    <p>Required tools</p><code className="handoff-command">{plan.methods.join(" · ")}</code>
    {valid&&fits&&<code className="handoff-command">node client.mjs {draft?"batch-draft":"batch"} {budget} {parallel} &lt; fabric1-batch.json</code>}
    <p>{guest?"Sample IDs work only in this tab. Use the destination workspace’s versions for external agents.":
      "Share the request only with authorized agents. Each agent needs a grant for these tools in the selected workspace."}</p>
    <div className="cloud-actions"><Jump href="/agents">Agents</Jump><Jump href={guest?"/settings?view=access":"/settings/tokens"}>Plan permissions</Jump></div>
  </div></Section>:null;
  const rows=accepted?<BatchRows labelsByVersion={form.labels} input={accepted} plan={plan} run={run} draft={draft}/>:null;
  return <>{heading}
    <div className="handoff-grid batch-grid">
      {launch?<><div>{summary}{handoff}</div><div className="handoff-run">{rows}</div></>:
        <><fieldset className="handoff-form" aria-label="Batch assignment">{form.fields}</fieldset>
          <div className="handoff-run">{summary}{rows}{handoff}</div></>}
    </div>
  </>;
}
