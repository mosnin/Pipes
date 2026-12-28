"use client";

import {useEffect,useRef,useState} from "react";
import {useSWRConfig} from "swr";
import type {Overview} from "@/domain/cloud/overview";
import type {Report} from "@/domain/cloud/records";
import {isCloudKey} from "@/components/shell/activity";
import {chime} from "@/lib/sounds";
import {Saved} from "@/components/ui/icon";
import {planStudy,runStudy,type StudyResult,type StudyRequest,type StudyMethod,type Finding,type Outcome} from "../../../../integrations/fabric1/study.mjs";
import {useCloud} from "../data";
import {Action,CloudTitle,Jump,Modes,Notice,Section,canEdit,percent,short} from "../ui";
import {StudyMetrics} from "./study-metrics";
import {studyBridge} from "./study-bridge";
import {fromLink,useStudyForm,comparisonQuery} from "./study-form";
import type {Limits} from "@/domain/cloud/stress/assess";
import "./agent-study.css";

const labels:Record<StudyMethod,string>={
  design_system:"Design and evaluate", draft_system:"Compose pinned systems",
  evaluate_system:"Compare schedules", get_evaluation:"Test every path", refine_system:"Create and retest a draft"
};
const title:Record<Outcome,string>={
  invalid:"Check the assignment",stopped:"Study stopped",paused:"Checkpoint ready",
  held:"Hold for review",proposal:"Proposal ready",current:"Current schedule supported",confirmed:"New draft checked"
};
export const advice:Record<string,string>={
  check_study_counts:"The numeric trials do not match the report. Stop and verify the source before continuing.",
  different_evidence:"The report, version or range changed. Open the source report and repeat its checks.",
  inconsistent_boundary:"The path counts, lower bounds or service mix disagree. Inspect the source report before resuming.",
  different_evaluation:"The trials, objective or random seed do not match the assignment. Keep the source and inspect the report.",
  different_lineage:"The new version came from different evidence. Check the version history before continuing.",
  different_target:"The source and confirmation do not match. Inspect the version and keep the draft on hold.",
  previous_hold:"The original scheduling evaluation was held. Review the holdout before changing anything.",
  uncertain:"The estimates meet the target. The lower bounds need more evidence. Keep the assigned range.",
  regression:"The proposed policy lost a case the current one passed. Inspect the affected path.",
  miss:"The simulated pass rate misses the target somewhere in the assigned range.",
  retired_source:"This version was retired. Select an active source.",
  not_a_draft:"The returned version is no longer a draft. Inspect its release state.",
  fresh_holdout:"The fresh scheduling check did not clear the release criteria. Inspect the new report.",
  fresh_range:"The new version needs more evidence at the agreed service mix.",
  check_workspace_and_grant:"Check the selected workspace and your role before continuing.",
  request_refused:"The operation was refused. Review the workspace, assignment and source access.",
  interrupted:"A step could not finish. Verify access and look for a saved result before resuming.",
  check_checks_and_components:"Use up to 12 distinct checks and six distinct published systems.",
  check_trial_settings:"Choose 48–384 trials, a whole seed from 0 to 4294967295 and a study objective.",
  check_operating_range:"Use whole percentages totaling 100, with a shift from 0 to 100.",
  check_policy:"Check the design limits and reliability target.",
  check_parts:"Choose one to sixteen parts with distinct IDs and exact published versions.",
  check_links:"Check the part names and port references in the assignment."
};
export function Download({data,file,label,compact}:{data:unknown;file:string;label:string;compact?:boolean}){
  return <a className="cloud-action" href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(data,null,compact?undefined:2))}
    download={"fabric1-"+file+".json"}>{label}</a>;
}
function evidenceLink(item:Finding,range:Limits){
  return "/evaluations?report="+item.report+"&view=stress&mix="+range.mix.join(",")+"&shift="+range.shift+comparisonQuery(range.comparisons)+"&expected="+item.expected;
}

export function Evidence({name,record,range}:{name:string;record:Finding;range:Limits}){
  return <div className="handoff-evidence">
    <div className="handoff-line"><strong>{name} · {short(record.version)}</strong>
      <small>{record.paths} {record.paths===1?"path":"paths"} · {record.trials} trials per condition</small></div>
    <div className="handoff-facts">
      {([["Target",percent(record.target)],["Lowest bound",percent(record.proposed.bound)],["Paired losses",record.losses]] as const)
        .map(([n,v])=><div key={n}><small>{n}</small><strong>{v}</strong></div>)}
    </div>
    <p>Path {record.proposed.path} limits the proposal at {record.proposed.mix.join(" / ")}. The current schedule has a {percent(record.current.bound)} lower bound across the same range.</p>
    <div className="cloud-actions">
      <Jump href={evidenceLink(record,range)}>Inspect {name.toLowerCase()}</Jump>
      <Jump href={"/systems?version="+record.version}>Version {short(record.version)}</Jump>
    </div>
  </div>;
}

type Props={data:Overview;report?:Report};
export function AgentStudy(props:Props){
  const {params}=useCloud();
  const limits=fromLink(params);
  if(!limits)return <div className="cloud-pad">
    <Notice>Check the service mix and shift in this link. Nothing has run.</Notice>
    <Jump href="/evaluations?view=agent">New study</Jump>
  </div>;
  return <Assignment {...props} range={limits}/>;
}

function Assignment({data,report,range}:Props&{range:Limits}){
  const transport=useCloud();
  const {guest,exampleStress}=transport;
  const {mutate}=useSWRConfig();
  const edit=canEdit(data.workspace.role);
  const form=useStudyForm(data,report,range,edit);
  const [approved,allow]=useState("");
  const [result,finish]=useState<StudyResult>();
  const [running,setRunning]=useState(false);
  const [pausing,stop]=useState(false);
  const [step,at]=useState(0);
  const [completed,mark]=useState(0);
  const [saved,store]=useState<StudyRequest>();
  const [snapshot,freeze]=useState<{input:StudyRequest;draft:boolean}>();
  const active=useRef<AbortController|null>(null);
  const mounted=useRef(true);
  const guestKeys=useRef(new Map<string,string>());
  const output=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;active.current?.abort();};
  },[]);
  const raw=snapshot?.input??form.input;
  const assignment=JSON.stringify(raw);
  // Changing a request consumes its previous opt-in, even after an undo.
  if(approved&&assignment!==approved)allow("");
  const draft=snapshot?.draft??(edit&&approved!==""&&assignment===approved);
  const plan=planStudy(raw,draft);
  const accepted=plan.mode?raw as StudyRequest:undefined;
  const ready=!!accepted&&!running&&!form.loading&&(edit||plan.mode==="report");
  const checkpoint=result?.resume??(running?saved:undefined);
  const state=result?.status;
  const issue=plan.error&&(advice[plan.error]??(form.mode==="design"?"Enter a name and goal.":
    form.mode==="version"?"Select a system version.":form.mode==="report"?"Select a report.":
      form.empty?"Paste a request from another agent or import its JSON file.":"The JSON does not match the study format. Check the source, permissions and scope."));
  const limits=accepted?{mix:accepted.mix,shift:accepted.shift,comparisons:accepted.comparisons}:range;

  function resume(input:StudyRequest,permission:boolean){
    // The form, download and log must all describe the same assignment
    // when continuing with a saved version or report.
    form.load(input);
    void execute(input,permission);
  }
  async function execute(input:StudyRequest,permission:boolean,one=false){
    if(active.current)return;
    const operation=planStudy(input,permission);
    if(operation.error||(!edit&&(operation.mode!=="report"||permission)))return;
    const controller=new AbortController();
    active.current=controller;
    const bridge=studyBridge(transport,data.workspace.id,guestKeys.current);
    setRunning(true);stop(false);freeze({input,draft:permission});finish(undefined);at(0);mark(0);store(undefined);
    let index=0;
    let changed=false;
    try{
      const outcome=await runStudy(input,async(name,args)=>{
        if(mounted.current)at(++index);
        const response=await bridge(name,args);
        if(name!=="get_evaluation")changed=true;
        return response;
      },{draft:permission,capture:true,signal:controller.signal,stopAfter:one?1:undefined,
        onCheckpoint:(q,n)=>{if(mounted.current){store(q);mark(n);}}});
      if(mounted.current){
        finish(outcome);
        if(changed)chime(Saved);
        requestAnimationFrame(()=>output.current?.focus({preventScroll:false}));
      }
    }catch{
      if(mounted.current)finish({format:"fabric1.study-result.v1",status:"stopped",reason:"interrupted",steps:[]});
    }finally{
      active.current=null;
      if(mounted.current)setRunning(false);
      if(changed)void mutate((key)=>guest?typeof key==="string"&&key.startsWith("guest:/api/cloud"):isCloudKey(key)).catch(()=>undefined);
    }
  }
  function editAgain(){
    allow("");freeze(undefined);finish(undefined);at(0);mark(0);store(undefined);
  }
  const summary=state?title[state]:running?"Running study":"Study plan";
  const rows=plan.calls.map((method,i)=>{
    const progress=result?.steps[i]?.ok?"Complete":result?.steps[i]?"Stopped":state?"Skipped":
      i<completed?"Complete":step===i+1?"Running":draft&&i>=plan.maximum-2?"If qualified":"Planned";
    return <li key={i} data-step={progress}>
      <small>{i+1}</small>
      <div><strong>{method==="get_evaluation"&&i===plan.maximum-1&&draft?"Check the new version":labels[method]}</strong><code>{method}</code></div>
      <span>{progress}</span>
    </li>;
  });
  return <>
    <CloudTitle title="Agent study" subline={data.workspace.name+" / Scheduling simulation / "+(guest?"Sample workspace":"Signed workspace")}>
      <Jump href={"/evaluations?view=batch"+(report?"&report="+report.id:"")+"&mix="+range.mix.join(",")+"&shift="+range.shift+comparisonQuery(range.comparisons)}>Study batch</Jump>
      <Jump href="/evaluations">All reports</Jump>
      {guest&&exampleStress&&!report&&<Jump href="/evaluations?example=recovery&view=agent">Try service recovery</Jump>}
      {report&&<Jump href={"/evaluations?report="+report.id}>Source report</Jump>}
    </CloudTitle>
    <div className="handoff-grid">
      <fieldset disabled={!!snapshot||running} className="handoff-form" aria-label="Study assignment">{form.fields}</fieldset>
      <div className="handoff-run" ref={output} tabIndex={-1}>
        <Section title={<span role="status">{summary}</span>} actions={result?<Action onClick={editAgain}>Edit assignment</Action>:
          accepted?<small>Up to {plan.maximum} MCP {plan.maximum===1?"call":"calls"}</small>:null}>
          {accepted&&<div className="handoff-line handoff-range"><span>Normal {limits.mix[0]}% · Slow {limits.mix[1]}% · Outage {limits.mix[2]}%</span>
            <span>{limits.shift} pp shift</span>
            {!!limits.comparisons&&<span>{limits.comparisons} planned comparisons share the error allowance</span>}</div>}
          {!!rows.length&&<ol className="handoff-steps" aria-label="Study steps">{rows}</ol>}
          <div className="handoff-content">
            {!result&&!running&&<>
              {issue&&<p>{issue}</p>}
              {edit&&<div className="handoff-permit">
                <strong>After a qualifying result</strong>
                <Modes label="After a qualifying result" choices={[["report","Stop at report"],["draft","Retest in draft"]]}
                  value={draft?"draft":"report"} onSelect={v=>allow(v==="draft"&&accepted?assignment:"")}/>
                <p>{draft?"A qualifying proposal creates a new draft. The same limits apply to fresh trials. Editing the request resets this choice.":
                  "Stop before applying a new schedule. A designer can recheck a proposal later."}</p>
              </div>}
              {accepted&&plan.mode!=="report"&&!edit&&<Notice>Ask an editor to generate the report. You can inspect an existing report.</Notice>}
              {accepted&&<p>{plan.mode==="design"||plan.mode==="assembly"?"This assignment creates a draft and a simulation report. ":plan.mode==="version"?"This assignment creates a scheduling report. ":""}No publication, external actions or project starts.</p>}
              <div className="cloud-actions">
                <Action primary disabled={!ready} onClick={()=>accepted&&execute(accepted,draft)}>{draft?"Run and retest":"Run study"}</Action>
                {accepted&&plan.mode!=="report"&&<Action disabled={!ready} onClick={()=>execute(accepted,false,true)}>Run one step</Action>}
              </div>
            </>}
            {running&&<div className="cloud-actions">
              <Action disabled={pausing} onClick={()=>{stop(true);active.current?.abort();}}>{pausing?"Pausing after this step…":"Pause after step"}</Action>
              {checkpoint&&<Download data={checkpoint} file="checkpoint" label="Save checkpoint"/>}
            </div>}
            {result&&<>
              <p>{result.reason?advice[result.reason]??"Verify the source and workspace. Continue only with complete, matching evidence.":
                result.status==="current"?"The current schedule meets the assigned range. The search kept the schedule.":
                result.status==="proposal"?"The proposal can be retested. It still needs fresh evidence and a separate human release decision.":
                result.status==="confirmed"?"The new draft passed fresh checks. A reviewer must decide whether to release it.":
                "This study paused at a saved record. Continue here or give the checkpoint to another agent."}</p>
              {!!result.warningCount&&<Notice role="status">The design has {result.warningCount} {result.warningCount===1?"warning":"warnings"}. Inspect the version before review.</Notice>}
              {!!result.retryAfterSeconds&&<p>Wait at least {result.retryAfterSeconds} seconds before retrying.</p>}
              <div className="cloud-actions">
                {checkpoint&&state==="proposal"&&edit&&<Action primary onClick={()=>resume(checkpoint,true)}>Retest proposal</Action>}
                {checkpoint&&state==="paused"&&<Action primary onClick={()=>resume(checkpoint,false)}>Continue study</Action>}
                {checkpoint&&<Download data={checkpoint} file="checkpoint" label="Save checkpoint"/>}
                {checkpoint&&<Action onClick={()=>{form.load(checkpoint);editAgain();}}>Inspect checkpoint</Action>}
                <Download data={result} file="result" label="Export result"/>
                {result.record&&"report" in result.record.source&&<Jump href={"/evaluations?report="+result.record.source.report}>Read confirmation</Jump>}
              </div>
              <StudyMetrics result={result}/>
            </>}
          </div>
          {result?.initial&&<Evidence name="Source" record={result.initial} range={limits}/>}
          {result?.confirmation&&<Evidence name="Confirmation" record={result.confirmation} range={limits}/>}
        </Section>
        <Section title="Agent handoff" actions={accepted&&<Download data={accepted} file="study" label="Save request"/>}>
          <div className="handoff-content">
            {accepted&&<code className="handoff-command">node client.mjs {draft?"study-draft":"study"} &lt; fabric1-study.json</code>}
            <p>{guest?"Sample IDs work only in this tab. Use versions from the destination workspace to run the agent kit.":"Use the agent kit with the intended workspace and a grant for the listed tools. The file cannot grant access."}</p>
            <p>The request can include goals and checks. Share it only with authorized agents. A checkpoint contains references and settings.</p>
            <div className="cloud-actions"><Jump href="/agents">Agents</Jump><Jump href={guest?"/settings?view=access":"/settings/tokens"}>Plan permissions</Jump></div>
          </div>
        </Section>
      </div>
    </div>
  </>;
}
