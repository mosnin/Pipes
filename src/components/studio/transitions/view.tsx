"use client";

import {calculation} from "@/components/studio/calculation";

import { useEffect, useMemo, useRef, useState } from "react";
import { useCloud } from "@/components/cloud/data";
import { Action, CloudLink } from "@/components/cloud/ui";
import { Download } from "@/components/ui/icon";
import { sameContent } from "@/domain/studio/composition";
import { shiftTransfer,transferPlan } from "@/domain/studio/examples/shift-transfer";
import type { Clock } from "@/domain/studio/arrival/clock";
import { policy } from "@/domain/studio/transitions/waves";
import { DispatchWindows } from "../arrival/view";
import { campusTeam,changeover } from "@/domain/studio/examples/changeover";
import { changeSpec } from "@/domain/studio/contributions/model";
import { campusRequest, design, type Packet, type Request } from "@/domain/studio/transitions/run";
import type { Journal } from "@/domain/studio/transitions/ledger";
import type { Review } from "@/domain/studio/transitions/solver";
import { Head, saveFile, toggleList } from "../controls";
import { message, useStudio } from "../context";
import { draft, Editor, price, type Draft } from "../contributions/editor";
import { assess, config, prune, type Config } from "./config";
import { Rounds, Summary, Tradeoffs, tabs, type Tab } from "./flow";
import { Rules } from "./rules";
import { Rehearsal } from "./review";
import { Probe } from "./probe";
import type { Job, Reply } from "./worker";
import "../contributions/contributions.css";
import "./transition.css";

const transfer={spec:changeSpec.parse(transferPlan.spec),rule:policy.parse(transferPlan.rule)};
const stages=["Settings","Rules"] as const;

export function Transition(){
  const {a,active,exercise,change,transition,keepTransition}=useStudio();
  const sample=useMemo(()=>sameContent(a.book,changeover()),[a.book]);
  const hasClock=useMemo(()=>sameContent(a.book,shiftTransfer()),[a.book]);
  const {params}=useCloud();
  const campus=sample&&params.get("panel")==="handoff";
  const defaults=hasClock?transfer:campus?{...campusRequest,rule:campusTeam}:campusRequest;
  const example=changeSpec.parse(defaults.spec);
  const preset=(sample||hasClock)&&!transition&&!exercise;
  const [arrivals,time]=useState((hasClock||campus)&&preset);
  const [previous,remember]=useState<{digest:string;clock:Clock}>();
  const [data,write]=useState<Draft>(()=>draft(transition?.spec??(preset?example:{
    changes:{},target:active||a.goals[0]?.variable||a.controls.keys().next().value||"",
    hierarchy:"nested",reading:"end",tolerance:.005,...(exercise?{exercise}:{})
  })));
  const [c,tune]=useState(()=>config(defaults.rule));
  const [page,visit]=useState<Tab>(preset?"Rounds":transition?"Rules":"Settings");
  const [file,keep]=useState<Packet>();
  const [job,start]=useState<Job|null>(preset?{input:defaults}:null);
  const [count,mark]=useState(0);
  const [issue,warn]=useState(""),[notice,note]=useState("");
  const [test,pick]=useState<Review>();
  const [journal,log]=useState<Journal>();
  const picker=useRef<HTMLInputElement>(null),loader=useRef<HTMLInputElement>(null);
  const {quote,error}=useMemo(()=>price(a,data),[a,data]);
  const {d,error:policyError}=useMemo(()=>assess(a,quote,c),[a,quote,c]);
  const input=quote?.runnable?d?.request:undefined;
  const clear=()=>{keep(undefined);pick(undefined);warn("");note("");};
  const edit=(next:Draft)=>{
    clear();write(next);tune(prune(c,next.changes));keepTransition(undefined);
  };
  const rules=(next:Config)=>{clear();tune(next);};
  const run=(v:Request,verify?:File)=>{
    if(job)return;
    if(verify&&verify.size>16*1024*1024)return warn("Choose a plan under 16 MiB.");
    warn("");note("");mark(0);start({input:v,file:verify});
  };
  const plan=(rule:Request["rule"])=>{
    if(!input)return;
    const next={...input,rule};
    tune(config(rule));clear();run(next);
  };
  const load=async(f:File)=>{
    if(f.size>1024*1024)return warn("Choose a rules file under 1 MiB.");
    try{
      const {request}=design(a,JSON.parse(await f.text()));
      edit(draft(request.spec));tune(config(request.rule));visit("Rules");
      note("Loaded the settings and rules. Check them against this source before running.");
    }catch(e){warn(e instanceof SyntaxError?"Choose a valid request in JSON.":message(e).slice(0,300));}
  };
  useEffect(()=>{
    if(!job)return;
    let live=true;
    const worker=calculation<Reply>(()=>new Worker(new URL("./worker.ts",import.meta.url),{type:"module"}));
    worker.onmessage=({data:v}:MessageEvent<Reply>)=>{
      if(!live)return;
      if("progress" in v){mark(v.progress);return;}
      if("error" in v){warn(v.error);visit("Rules");}
      else{
        const p=v.packet;
        keep(p);pick(undefined);
        log(old=>old?.plan===p.digest?old:{plan:p.digest,entries:[]});
        if(v.verified===true)note("Every field matches a fresh replay of this system and these rules.");
        if(v.verified===false)warn("The saved plan differs from this replay. Showing the recomputed result.");
        visit("Rounds");
      }
      start(null);
    };
    worker.onerror=reason=>{if(live){warn(reason);start(null);visit("Rules");}};
    worker.start({book:a.book,job});
    return ()=>{live=false;worker.terminate();};
  },[job,a.book]);
  const r=file?.report,busy=!!job;
  const probe=(v:Review)=>{pick(v);visit("Test group");};
  const reset=()=>{edit(draft(example));tune(config(defaults.rule));};
  if(arrivals&&file&&r?.schedule.steps.length&&!busy){
    const transferCase=hasClock&&r.schedule.steps.length===2&&
      r.quote.changes.map(t=>t.path).join(",")==="east.moved,west.moved"&&r.schedule.steps[0].jobs[0]===0;
    return <DispatchWindows key={file.digest} parent={file} example={transferCase}
      campus={campus&&r.schedule.steps.length===3&&r.schedule.steps.every(({jobs},k)=>
        jobs.length===2&&jobs[0]===2*k&&jobs[1]===2*k+1)&&r.quote.changes.map(t=>t.path).join(",")===
          "east.demand,east.supply,north.demand,north.supply,west.demand,west.supply"}
      previous={previous?.digest===file.digest?previous.clock:undefined}
      save={clock=>remember({clock,digest:file.digest})} back={()=>{time(false);visit("Rounds");}}/>;
  }
  return <div className="st-scroll cc-board handoff-board" aria-busy={busy}>
    <Head title="Plan changes" detail="Test every partial completion before handing off to the next team.">
      {!!r?.schedule.steps.length&&<Action disabled={busy} onClick={()=>time(true)}>Dispatch windows</Action>}
      <Action onClick={()=>change("Behavior")}>Behavior</Action>
      <input hidden type="file" accept=".json" aria-label="Round rules" ref={loader} disabled={busy}
        onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void load(f);}}/>
      <Action disabled={busy} onClick={()=>loader.current?.click()}>Load rules</Action>
      <input hidden type="file" accept=".json" aria-label="Saved plan" ref={picker} disabled={busy}
        onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f&&input)run(input,f);}}/>
      <Action disabled={busy||!input} onClick={()=>picker.current?.click()}>Check file</Action>
      <Action disabled={!file||busy} onClick={()=>file&&saveFile("plan-"+file.digest.slice(4,14)+".json",JSON.stringify(file))}>
        <Download/>Export plan</Action>
    </Head>
    {issue&&<div className="cc-issue cc-flex"><p role="alert">{issue}</p><Action onClick={()=>warn("")}>Dismiss</Action></div>}
    {notice&&<div className="cc-issue cc-flex"><p role="status">{notice}</p><Action onClick={()=>note("")}>Dismiss</Action></div>}
    {!a.controls.size?<div className="cc-notes">
      <h3>Add an adjustable parameter to plan a change</h3>
      <div className="cc-flex"><Action onClick={()=>change("Build")}>Edit system</Action>
        <CloudLink href="/studio?example=changeover&view=transition">Campus changeover</CloudLink></div>
    </div>:busy?<div className="cc-flex cc-bordered">
      <span role="status">Checking {count} of {quote?.cases} configurations at two step sizes…</span>
      <Action onClick={()=>{start(null);visit(file?"Rounds":"Rules");}}>Stop</Action>
    </div>:<>
      {r&&<Summary r={r} visit={visit}/>}
      {(r||quote?.runnable)&&toggleList<Tab>(r?tabs:stages,page,visit,"Transition views")}
      {page==="Settings"||!quote?.runnable?<Editor data={data} set={edit} compare={()=>visit("Rules")}
        quote={quote} error={error} reset={sample||hasClock?reset:undefined} transition/>:
        page==="Rules"||!file||!r||!d?<Rules c={c} set={rules} quote={quote} error={policyError}
          plan={()=>input&&run(input)} save={input&&JSON.stringify(input,null,2)}/>:
        page==="Tradeoffs"?<Tradeoffs r={r} visit={visit} limit={rounds=>plan({...r.rule,rounds})}
          margin={()=>plan({...r.rule,goal:r.rule.goal==="fastest"?"reserve":"fastest"})}/>:
        page==="Test group"?<Probe r={r} d={d} start={test??r.schedule.hazard??r.schedule.firstStop}/>:
        page==="Rehearsal"?<Rehearsal file={file} log={journal??{plan:file.digest,entries:[]}} update={log}/>:
        <Rounds r={r} visit={visit} probe={probe}/>}
    </>}
  </div>;
}
