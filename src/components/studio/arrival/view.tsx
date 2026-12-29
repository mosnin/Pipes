"use client";

import {calculation,type Computation} from "@/components/studio/calculation";

import { useEffect,useMemo,useRef,useState } from "react";
import { useCloud } from "@/components/cloud/data";
import { Action } from "@/components/cloud/ui";
import { Download } from "@/components/ui/icon";
import { clock,prepareClock,quick,type Clock } from "@/domain/studio/arrival/clock";
import type { Report } from "@/domain/studio/arrival/simulation";
import type { Packet } from "@/domain/studio/transitions/run";
import { transferClock } from "@/domain/studio/examples/shift-transfer";
import { message,useStudio } from "../context";
import { Head,saveFile,toggleList } from "../controls";
import { draft,initial,quote,type Draft } from "./config";
import { Editor } from "./editor";
import { campusClock } from "@/domain/studio/examples/changeover";
import { ProjectDraft } from "./project";
import { Cases,Header,Timeline } from "./table";
import { Choices } from "./choices";
import type { Job,Pair,Point,Reply } from "./worker";
import "../contributions/contributions.css";
import "../transitions/transition.css";
import "./arrival.css";

const views=["Timeline","Cases","Decisions","Windows","Project"] as const;
type View=typeof views[number];
export function DispatchWindows({parent,example,campus,back,previous,save}:{
  parent:Packet;example:boolean;campus:boolean;back:()=>void;previous?:Clock;save:(c:Clock)=>void;
}){
  const {a}=useStudio();
  const {params}=useCloud();
  const toProject=useRef(params.get("panel")==="handoff"&&(example||campus));
  const r=parent.report;
  const seed=useMemo(()=>example?clock.parse(transferClock):campus?clock.parse(campusClock):quick(a,r),[a,r,example,campus]);
  const auto=!!previous||example||campus;
  const [data,write]=useState(()=>draft(previous??seed));
  const [task,start]=useState<Job|null>(()=>auto?{clock:previous??seed}:null);
  const [page,visit]=useState<View>(auto?"Timeline":"Windows");
  const [file,keep]=useState<Report>();
  const [point,select]=useState<Point>({plan:0,world:0});
  const [pair,plot]=useState<Pair>();
  const [progress,mark]=useState(0);
  const [issue,warn]=useState(""),[notice,note]=useState("");
  const upload=useRef<HTMLInputElement>(null),picker=useRef<HTMLInputElement>(null);
  const request=useRef<Computation<Reply>|null>(null);
  const {s,error}=useMemo(()=>quote(a,r,data),[a,r,data]);
  const running=!!task&&!file;
  const edit=(next:Draft)=>{
    write(next);start(null);keep(undefined);plot(undefined);warn("");note("");visit("Windows");
  };
  function check(input?:File){
    if(!s?.budget.runnable||running)return;
    if(input&&input.size>16*1024*1024)return warn("Use a timing study up to 16 MiB.");
    keep(undefined);plot(undefined);warn("");note("");mark(0);save(s.clock);start({clock:s.clock,check:input});
  }
  async function load(f:File){
    if(f.size>128*1024)return warn("Use a window request under 128 KiB.");
    try{
      const parsed=prepareClock(a,r,JSON.parse(await f.text()));
      edit(draft(parsed.clock));note("Loaded the windows. Verify the current round order and handoff target.");
    }catch(e){warn(e instanceof SyntaxError?"Choose a valid JSON request.":message(e).slice(0,360));}
  }
  function show(p:Point){
    select(p);visit("Timeline");
  }
  useEffect(()=>{
    if(!task)return;
    const worker=calculation<Reply>(()=>new Worker(new URL("./worker.ts",import.meta.url),{type:"module"}));
    request.current=worker;
    function stop(msg:string){warn(msg);start(null);keep(undefined);visit("Windows");}
    worker.onerror=reason=>{if(request.current===worker)stop(reason);};
    worker.onmessage=({data:v}:MessageEvent<Reply>)=>{
      if(request.current!==worker)return;
      if("progress" in v){mark(v.progress);return;}
      if("failure" in v){stop(v.failure);return;}
      if("point" in v){plot(v);return;}
      keep(v.file);visit(toProject.current?"Project":"Timeline");toProject.current=false;
      select(initial(v.file.report.rows,v.file.report.budget.worlds));
      if(v.verified===true)note("The saved study matches every field of the fresh timing replay.");
      if(v.verified===false)warn("The saved study differs. Showing the result recomputed from this plan and clock.");
    };
    worker.start({book:a.book,parent,job:task});
    return ()=>{worker.terminate();request.current=null;};
  },[task,parent,a.book]);
  useEffect(()=>{
    if(file&&page==="Timeline")request.current?.postMessage({point});
  },[file,page,point]);
  const vary=(future:boolean)=>edit(draft(clock.parse(future?
    {...transferClock,dispatch:[[0,0],[3,6]],duration:{"east.moved":[1,3],"west.moved":[1,2]}}:
    {...transferClock,handoff:undefined})));
  return <div className="st-scroll cc-board handoff-board arrival-board" aria-busy={running}>
    <Head title="Dispatch windows" detail="Carry the same system through uncertain completion times.">
      <Action onClick={back}>Rounds</Action>
      <input hidden ref={upload} type="file" accept=".json" aria-label="Window request" disabled={running}
        onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void load(f);}}/>
      <Action disabled={running} onClick={()=>upload.current?.click()}>Load windows</Action>
      <input hidden ref={picker} type="file" accept=".json" aria-label="Timing study" disabled={running}
        onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)check(f);}}/>
      <Action disabled={running||!s?.budget.runnable} onClick={()=>picker.current?.click()}>Check file</Action>
      <Action disabled={!file} onClick={()=>file&&saveFile("timing-"+file.digest.slice(4,14)+".json",JSON.stringify(file))}>
        <Download/>Export study</Action>
    </Head>
    {issue&&<div className="cc-issue cc-flex"><p role="alert">{issue}</p><Action onClick={()=>warn("")}>Dismiss</Action></div>}
    {notice&&<div className="cc-issue cc-flex"><p role="status">{notice}</p><Action onClick={()=>note("")}>Dismiss</Action></div>}
    {running?<div className="cc-flex cc-bordered">
      <span role="status">Checking {progress} of {s?.budget.cells} timing cases…</span>
      <Action onClick={()=>{start(null);visit("Windows");}}>Stop</Action>
    </div>:<>
      {file&&s&&<Header s={s} table={file.report}/>}
      {file&&toggleList(views,page,visit,"Timing views")}
      {!file||!s||page==="Windows"?<Editor r={r} data={data} write={edit} s={s} error={error} check={()=>check()}
        reset={()=>edit(draft(seed))} widen={example?vary:undefined}/>:
        page==="Project"?<ProjectDraft s={s} file={file} parent={parent} inspect={show} campus={campus}/>:
        page==="Cases"?<Cases s={s} table={file.report} point={point} select={select} change={visit}/>:
        page==="Decisions"?<Choices s={s} table={file.report} point={point} select={show} parent={parent} file={file}/>:
        <Timeline s={s} table={file.report} point={point} select={select} pair={pair} change={visit}/>}
    </>}
  </div>;
}
