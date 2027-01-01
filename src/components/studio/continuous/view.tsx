"use client";

import {useEffect,useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {calculation,type Computation} from "../calculation";
import {Head,Segments} from "../controls";
import {fromTrial} from "@/domain/studio/choice/template";
import {CheckTabs} from "../checks";
import {useStudio} from "../context";
import {presets,type Preset} from "@/domain/studio/continuous/examples";
import type {Plan} from "@/domain/studio/continuous/model";
import type {Certified} from "@/domain/studio/continuous/record";
import type {Playback,Choice} from "@/domain/studio/continuous/play";
import {Setup} from "./setup";
import {Results} from "./results";
import type {Input,Answer} from "./worker";
import "./continuous.css";

type Task={plan:Plan;file?:File;refinements?:number;maxGap?:number};
type Pane="Conditions"|"Range"|"Replay"|"Record";
export function Continuous(){
  const {a,change,policyTrial,keepPolicyTrial,keepPolicy,policy}=useStudio(),{book}=a;
  const {params}=useCloud();
  const [choices]=useState(()=>policyTrial?.book===book?
    [{key:"policy",label:"Policy condition",plan:policyTrial.plan},...presets(a)]:presets(a));
  const initial=choices[0]?.key==="policy"?choices[0]:choices.find(c=>c.key===params.get("panel"))??choices[0];
  const [plan,edit]=useState(initial.plan),[preset,name]=useState(initial.key);
  const auto=initial.key!=="installed";
  const [task,start]=useState<Task|undefined>(()=>auto?{plan}:undefined);
  const [busy,wait]=useState<"review"|"drive"|undefined>(auto?"review":undefined);
  const [error,note]=useState(""),[result,accept]=useState<Certified>();
  const [run,show]=useState<Playback>(),[pane,choose]=useState<Pane>(auto?"Range":"Conditions");
  const worker=useRef<Computation<Answer>|null>(null);
  const picker=useRef<HTMLInputElement>(null),container=useRef<HTMLDivElement>(null);
  const top=()=>{if(container.current)container.current.scrollTop=0;};
  useEffect(()=>{
    if(!task)return;
    const job=calculation<Answer>(()=>new Worker(new URL("./worker.ts",import.meta.url),{type:"module"}));
    worker.current=job;
    function finish(data:Answer){
      wait(undefined);
      if("result" in data){
        accept(data.result);edit(data.result.review.plan);choose("Range");top();
        if(task?.file||task?.refinements)name("");
      }else if("playback" in data)show(data.playback);
      else{note(data.error);choose("Conditions");top();}
    }
    job.onmessage=e=>finish(e.data);
    job.onerror=error=>finish({error});
    job.start({book,...task} satisfies Input);
    return ()=>{job.terminate();worker.current=null;};
  },[book,task]);

  function reset(next:Plan,key=""){
    name(key);edit(next);note("");start(undefined);show(undefined);accept(undefined);wait(undefined);choose("Conditions");
  }
  function begin(next:Task){
    start(next);note("");show(undefined);accept(undefined);wait("review");choose("Range");top();
  }
  function select(next:Preset){
    keepPolicyTrial(next.key==="policy"?{book,plan:next.plan}:undefined);
    reset(next.plan,next.key);
    if(next.plan.targets.length)begin({plan:next.plan});
  }
  function play(choice:Choice){
    if(!result||!worker.current)return;
    wait("drive");note("");
    worker.current.postMessage({expected:result.receipt.expected,choice} satisfies Input);
  }
  const ready=!!plan.targets.length;
  const next=result?fromTrial(a,result.review.plan):undefined;
  return <div className="st-scroll ct" ref={container} aria-busy={!!busy}>
    <CheckTabs/>
    <Head title="Continuous limits" detail="Check all times between readings in a fixed affine system. Case changes stay in this review.">
      <input type="file" hidden ref={picker} accept="application/json,.json" aria-label="Review file" onChange={e=>{
        const file=e.currentTarget.files?.[0];e.currentTarget.value="";
        if(file)begin({plan,file});
      }}/>
      {preset==="policy"&&policy?.book===book?<Action disabled={!!busy} onClick={()=>change("Choice")}>Back to policy</Action>:
        next&&<Action disabled={!!busy} onClick={()=>{keepPolicy({book,plan:next,draft:true});change("Choice");}}>Build policy</Action>}
      <Action disabled={!!busy} onClick={()=>picker.current?.click()} aria-label="Check file"><span className="ct-file"><span className="ct-minor">Check </span>file</span></Action>
      {busy?<Action onClick={()=>reset(plan,preset)}>Cancel</Action>:
        <Action primary disabled={!ready} onClick={()=>begin({plan})}>Check limits</Action>}
    </Head>
    {error&&<div role="alert" className="ct-note">{error}</div>}
    {task?.file&&result&&<div role="status" className="ct-note" data-state="safe">Matched this system and a fresh calculation.</div>}
    <div className="ct-switch">
      <Segments label="Continuous review" values={result?["Conditions","Range","Replay","Record"]:["Conditions","Range"]} value={pane} onChange={choose}/>
    </div>
    <div className="ct-layout" data-pane={pane}>
      <div className="ct-left" inert={!!busy}>
        <Setup plan={plan} edit={reset} preset={preset} choices={choices} choose={select}/>
      </div>
      <div className="ct-right">
        {result?<Results key={result.receipt.expected} result={result} tab={pane==="Conditions"?"Range":pane} pick={choose} player={{run,play,busy:!!busy}}
          refine={maxGap=>begin({plan,refinements:10,maxGap})}/>:<div className="st-block ct-flow">
          {busy?<p role="status">{task?.file?"Checking the file…":task?.refinements?"Refining unresolved intervals…":"Checking all intervals…"}</p>:<>
            <h3>Check a continuous output</h3>
            <p>Choose a stock, derived value or flow. Set a lower or upper limit, then add the conditions you want to test.</p>
            <p>Use held ranges for uncertain constants and starting errors for stocks. A rate can change at any time during a run.</p>
            <div className="ct-jump">
              <Action onClick={()=>change("Stability")}>Stability</Action>
              <Action onClick={()=>change("Invariance")}>Operating limits</Action>
              <Action onClick={()=>change("Tuning")}>Tune settings</Action>
            </div>
          </>}
        </div>}
      </div>
    </div>
  </div>;
}
