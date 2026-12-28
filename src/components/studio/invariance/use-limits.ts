"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {Q} from "@/domain/studio/invariance/fraction";
import {useStudio} from "../context";
import type {Query,Answer,Ready} from "./worker";

// Structured clone transfers bigint exactly and drops class prototypes.
// Reconstruct only rational fields from the local worker.
function hydrate(value:unknown):unknown{
  if(!value||typeof value!=="object")return value;
  if(Array.isArray(value))return value.map(hydrate);
  if("n" in value&&typeof value.n==="bigint"&&"d" in value&&typeof value.d==="bigint")return new Q(value.n,value.d);
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,hydrate(v)]));
}
export function useLimits(){
  const {a,update,notify}=useStudio();
  const [active,set]=useState<{book:typeof a.book;result:Ready}>();
  const data=active?.book===a.book?active.result:undefined;
  const [busy,wait]=useState(true);
  const [issue,warn]=useState("");
  const current=useRef<Worker|null>(null);
  const actions=useRef({update,notify});
  useEffect(()=>{actions.current={update,notify};},[update,notify]);
  const run=useCallback((query:Query)=>{
    current.current?.terminate();
    current.current=null;
    wait(true);warn("");
    const problem=(msg:string)=>{warn(msg);wait(false);};
    try{
      const worker=new Worker(new URL("./worker.ts",import.meta.url),{type:"module"});
      current.current=worker;
      worker.onerror=()=>{if(current.current===worker){worker.terminate();current.current=null;problem("The limits worker stopped. Reopen this check to retry.");}};
      worker.onmessage=({data:answer}:{data:Answer})=>{
        if(current.current!==worker)return;
        worker.terminate();current.current=null;
        wait(false);
        if(answer.kind==="issue")return problem(answer.message);
        if(answer.kind==="draft"){
          actions.current.update(()=>answer.book,"Applied the tested setting to this draft.","Invariance","");
        }else{
          set({book:a.book,result:hydrate(answer.data) as Ready});
          if(query.kind==="restore")actions.current.notify("Reproduced this operating check.");
        }
      };
      worker.postMessage({book:a.book,query});
    }catch{problem("Could not start the operating check. Retry in a compatible browser.");}
  },[a.book]);
  useEffect(()=>{
    run({kind:"check"});
    return ()=>{current.current?.terminate();current.current=null;};
  },[run]);
  return {data,issue,busy,run,warn};
}
