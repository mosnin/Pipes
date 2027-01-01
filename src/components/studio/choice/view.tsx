"use client";

import {useEffect,useEffectEvent,useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {calculation,type Computation} from "../calculation";
import {Head,Segments} from "../controls";
import {CheckTabs} from "../checks";
import {useStudio} from "../context";
import {presets} from "@/domain/studio/continuous/examples";
import {fromTrial} from "@/domain/studio/choice/template";
import {examples} from "@/domain/studio/choice/examples";
import {read,type Plan} from "@/domain/studio/choice/grid";
import type {Assessment,Progress} from "@/domain/studio/choice/study";
import {Setup} from "./setup";
import {Result,type Panel} from "./result";
import type {Input,Answer} from "./worker";
import "./choice.css";

type Task={plan:Plan;key:string;file?:File};
export function Choice(){
  const {a,policy,keepPolicy}=useStudio(),{book}=a;
  const {params}=useCloud();
  const [choices]=useState(()=>examples(a).map(x=>({...x,plan:read(x.plan)})));
  const [model]=useState(()=>{
    const preset=presets(a).find(x=>x.key==="installed");
    const stock=[...a.variables.values()].find(x=>x.part.kind==="stock");
    if(!stock||!preset)return;
    const trial=preset.plan;
    return fromTrial(a,trial.targets.length?trial:{...trial,targets:[{path:stock.path}]});
  });
  const requested=choices.find(c=>c.key===params.get("panel"));
  const original=requested??choices[0];
  const local=model&&!requested&&original.plan.kind==="grid"?model:undefined;
  const saved=policy?.book===book?policy:undefined;
  const [plan,edit]=useState(saved?.plan??local??original.plan);
  const [key,name]=useState(saved?saved.key??"":local?"":original.key);
  const [launch]=useState<Task|undefined>(()=>(saved?saved.draft:local)?undefined:{plan,key});
  const [task,run]=useState<Task|undefined>(launch);
  const [panel,select]=useState<Panel| "Setup">(launch?"Rule":"Setup");
  const [answer,show]=useState<{result:Assessment;reused:boolean;verified:boolean}>();
  const [editing,lock]=useState(false);
  const [error,note]=useState(""),[progress,count]=useState<Progress>();
  const holder=useRef<Computation<Answer>|null>(null);
  const root=useRef<HTMLDivElement>(null),picker=useRef<HTMLInputElement>(null);
  const pending=useRef<Task|undefined>(launch);
  const top=()=>{if(root.current)root.current.scrollTop=0;};
  function close(){
    holder.current?.terminate();holder.current=null;
  }
  function send(next:Task){
    if(holder.current){holder.current.postMessage({book,...next} satisfies Input);return;}
    const job=calculation<Answer>(()=>new Worker(new URL("./worker.ts",import.meta.url),{type:"module"}));
    holder.current=job;
    const reply=(answer:Answer)=>{
      const active=pending.current;
      if(!active||job!==holder.current)return;
      if("progress" in answer){count(answer.progress);return;}
      run(undefined);pending.current=undefined;
      if("error" in answer){note(answer.error);select("Setup");}
      else{
        const plan=answer.result.plan,key=active.file?"":active.key;
        show(answer);edit(plan);name(key);keepPolicy({book,plan,key});
        select("Rule");
      }
      top();
    };
    job.onmessage=e=>reply(e.data);
    job.onerror=error=>{reply({error});close();};
    job.start({book,...next} satisfies Input);
  }
  const open=useEffectEvent(()=>{if(launch)send(launch);});
  useEffect(()=>{
    open();
    return close;
  },[]);
  function reset(plan:Plan,key=""){
    edit(plan);name(key);note("");show(undefined);count(undefined);select("Setup");
    keepPolicy({book,plan,key,draft:true});
  }
  function begin(plan:Plan,key="",file?:File){
    const next={plan,key,file};
    reset(plan,key);pending.current=next;run(next);select("Rule");top();send(next);
  }
  const summary=plan.kind==="system"?"Test settings across changing conditions. Read only what the decision needs.":
    "Compare choices in a finite table. All costs and waiting charges share one unit.";
  const tabs=answer?["Setup","Rule","Waiting","Cases","Record"] as const:["Setup","Rule"] as const;
  return <div className="st-scroll fp" ref={root} aria-busy={!!task}>
    <CheckTabs/>
    <Head title="Operating policy" detail={summary}>
      <input type="file" hidden ref={picker} accept="application/json,.json" aria-label="Policy review file" onChange={e=>{
        const file=e.currentTarget.files?.[0];e.currentTarget.value="";
        if(file)begin(plan,key,file);
      }}/>
      <Action disabled={!!task||editing} onClick={()=>picker.current?.click()} aria-label="Verify file"><span className="fp-long">Verify </span>file</Action>
      {task?<Action onClick={()=>{close();pending.current=undefined;run(undefined);reset(plan,key);}}>Cancel</Action>:
        <Action primary disabled={editing} onClick={()=>begin(plan,key)}>Evaluate</Action>}
    </Head>
    {error&&<div role="alert" className="fp-note">{error}</div>}
    {answer?.verified&&<div role="status" className="fp-note" data-tone="good">Matched this revision and a fresh calculation.</div>}
    <div className="fp-small"><Segments label="Policy review" values={tabs} value={panel} onChange={select}/></div>
    <div className="fp-layout" data-panel={panel}>
      <div className="fp-left" inert={!!task}>
        <Setup model={model} lock={lock} plan={plan} edit={reset} preset={key} choices={choices} choose={begin}/>
      </div>
      <div className="fp-right">
        {answer?<Result key={answer.result.record.expected} {...answer}
          panel={panel==="Setup"?"Rule":panel} select={select} run={begin}/>:<div className="st-block fp-stack">
          {task?<div role="status">{task.file?"Rechecking policy":plan.kind==="system"?"Checking continuous limits":"Computing policy"}{progress?" · "+progress.done+" of "+progress.total:"…"}</div>:<>
            <h3>{plan.kind==="system"?"Set the conditions and choices":"Set costs and limits"}</h3>
            {plan.kind==="system"?<p>Choose the conditions that can change, the settings available to the operator and the outputs that must stay within limits. Check the units before evaluating.</p>:
              <p>Enter costs and signed excess for each choice in every condition. A positive excess rules out the choice. Leave unmeasured limits empty.</p>}
            <p>Regret measures the extra cost over the best eligible choice with perfect information. Each reading adds its fee and one cost unit per step of waiting.</p>
            <div><Action disabled={editing} onClick={()=>begin(plan,key)}>Evaluate policy</Action></div>
          </>}
        </div>}
      </div>
    </div>
  </div>;
}
