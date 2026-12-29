"use client";

import {controlWorker, sendControl} from "../control-thread";
import {useCallback,useEffect,useRef,useState} from "react";
import {hydrate} from "./hydrate";
import {useStudio} from "../context";
import type {Query,Answer,Ready} from "./worker";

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
      const worker=controlWorker();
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
      sendControl(worker, {view:"limits",book:a.book,query});
    }catch{problem("Could not start the operating check. Retry in a compatible browser.");}
  },[a.book]);
  useEffect(()=>{
    run({kind:"check"});
    return ()=>{current.current?.terminate();current.current=null;};
  },[run]);
  return {data,issue,busy,run,warn};
}
