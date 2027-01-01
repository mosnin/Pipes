"use client";
import {useEffect,useRef,useState} from "react";
import {useSWRConfig} from "swr";
import {useCloud} from "@/components/cloud/data";
import {useShell} from "@/components/shell/preferences";
import {callApi} from "@/components/runs/run-format";
import {Saved} from "@/components/ui/icon";
import {chime} from "@/lib/sounds";
import {snapshot,type StudyRecord} from "@/domain/studio/release";
import {sizingStudy} from "@/domain/studio/sizing/study";
import {message,useStudio} from "../context";
import type {Ready,Response} from "./worker";
import type {Setup} from "./config";

/** One worker and one model per mounted policy. No old worker response
 * can replace a different version or a new workspace's experiment. */
export function useSizing(setup:Setup,requested?:string){
  const {a,session,remember,saved,dirty}=useStudio();
  const {guest}=useCloud();
  const {workspaceId}=useShell();
  const {mutate}=useSWRConfig();
  const worker=useRef<Worker|null>(null);
  const [report,set]=useState<Ready>();
  const [issue,warn]=useState("");
  const [busy,wait]=useState<"solve"|"inspect"|"verify"|undefined>("solve");
  const callback=useRef(remember);
  useEffect(()=>{callback.current=remember;},[remember]);
  const source=a.book;
  const assembly=useRef(a);
  useEffect(()=>{assembly.current=a;},[a]);
  useEffect(()=>{
    let disposed=false;
    function problem(error:string){
      if(!disposed){warn(error);wait(undefined);}
    }
    let active:Worker;
    try{
      active=new Worker(new URL("./worker.ts",import.meta.url),{type:"module"});
      worker.current=active;
      active.onerror=()=>problem("The sizing worker stopped. Reopen Sizing to retry.");
      active.onmessage=async({data}:{data:Response})=>{
        if(disposed)return;
        if(data.kind==="error")return problem(data.error);
        if(data.kind==="ready")set(data.report);
        if(data.kind==="assignment")set(old=>old&&{...old,assignment:data.value});
        if(data.kind==="verified"){
          try{
            if(!session)throw Error("The sample workspace is unavailable.");
            const version=await snapshot(assembly.current);
            if(disposed)return;
            session.save(version);
            const record=await session.accept(version.id,data.value);
            if(disposed)return;
            callback.current(record.study,record);
            chime(Saved);
          }catch(err){problem(message(err));}
        }
        if(!disposed)wait(undefined);
      };
      active.postMessage({kind:"solve",book:source,setup,requested});
    }catch(e){queueMicrotask(()=>problem(message(e)));}
    return ()=>{disposed=true;active?.terminate();worker.current=null;};
  },[source,setup,session,workspaceId,requested]);

  async function run(kind:"inspect"|"verify",rank:string,screen=false){
    const active=worker.current;
    if(!active||busy)return;
    wait(kind);warn("");
    try{
      if(kind==="inspect")return active.postMessage({kind,rank});
      if(guest)return active.postMessage({kind,rank,screen});
      if(!saved||dirty)throw Error("Save the system version first.");
      const cases=screen?{...setup.cases,validation:[]}:setup.cases;
      const spec=sizingStudy(setup.policy,rank,cases);
      const response=await callApi<StudyRecord>("/api/studio",{method:"POST",body:{release:saved,spec}});
      if(active!==worker.current)return;
      if(!response.ok)throw Error(response.message);
      if(response.data.release!==saved||response.data.study.spec.sizing?.rank!==rank)
        throw Error("The study and the selected allocation differ.");
      callback.current(response.data.study,response.data);
      void mutate(["/api/studio?history",workspaceId]);
      void mutate("/api/cloud");
      chime(Saved);
      wait(undefined);
    }catch(err){
      if(active===worker.current){warn(message(err));wait(undefined);}
    }
  }
  return {report,busy,issue,run};
}
