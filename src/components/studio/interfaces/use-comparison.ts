"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { choices } from "@/domain/studio/interfaces/catalog";
import type { Request } from "@/domain/studio/interfaces/model";
import { useStudio } from "../context";
import type { Job, Ready, Response } from "./worker";

export function useComparison() {
  const {a,scope,update,notify}=useStudio();
  const [first]=useState(()=>choices(a,scope.path));
  const [plan,pick]=useState<Request|undefined>(first);
  const [data,set]=useState<Ready>();
  const [busy,wait]=useState<Job["kind"]|undefined>(first?"compare":undefined);
  const [issue,warn]=useState("");
  const current=useRef<Worker|null>(null);
  const actions=useRef({update,notify});
  useEffect(()=>{actions.current={update,notify};},[update,notify]);
  const cancel=useCallback(()=>{
    current.current?.terminate();
    current.current=null;
    wait(undefined);
  },[]);
  const run=useCallback((job:Job)=>{
    cancel();
    if(job.kind==="compare") {
      pick(job.plan);
      set(undefined);
    }
    wait(job.kind);
    warn("");
    const problem=(msg:string)=>{cancel();warn(msg);};
    try{
      const w=new Worker(new URL("./worker.ts",import.meta.url),{type:"module"});
      current.current=w;
      w.onerror=()=>{if(current.current===w)problem("Comparison stopped. Try a smaller boundary.");};
      w.onmessage=({data:answer}:{data:Response})=>{
        if(w!==current.current)return;
        cancel();
        if(answer.kind==="issue")return warn(answer.error);
        if(answer.kind==="copy"){
          actions.current.update(()=>answer.book,"Copied the reviewed protocol to the draft. Recheck timing and physical limits.","Interfaces","");
        } else {
          pick(answer.data.report.request);
          set(answer.data);
          if(job.kind==="restore")actions.current.notify("Reproduced the interface evidence on this system.");
        }
      };
      w.postMessage({book:a.book,job});
    }catch{problem("Could not start the interface checker.");}
  },[a.book,cancel]);
  useEffect(()=>{
    if(first)run({kind:"compare",plan:first});
    return ()=>{current.current?.terminate();current.current=null;};
  },[run,first]);
  const change=(patch:Partial<Request>,offset=0)=>{
    if(plan)run({kind:"compare",plan:{...plan,...patch},offset});
  };
  return {plan,data,busy,issue,warn,run,cancel,change};
}
