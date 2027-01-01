"use client";

import {controlWorker, sendControl, type ControlWorker} from "../control-thread";
import {useCallback,useEffect,useRef,useState} from "react";
import {useStudio} from "../context";
import {hydrate} from "../invariance/hydrate";
import type {Query,Answer,Ready} from "./worker";

export function usePolicy(){
  const {a,update,notify}=useStudio();
  const [active,set]=useState<{book:typeof a.book;result:Ready}>();
  const data=active?.book===a.book?active.result:undefined;
  const [busy,wait]=useState<Query["kind"]|undefined>("check");
  const [issue,warn]=useState("");
  const current=useRef<ControlWorker<Answer>|null>(null);
  const actions=useRef({update,notify});
  useEffect(()=>{actions.current={update,notify};},[update,notify]);
  const cancel=useCallback(()=>{
    current.current?.terminate();
    current.current=null;
    wait(undefined);
  },[]);
  const run=useCallback((query:Query)=>{
    cancel();
    wait(query.kind);
    warn("");
    const problem=(msg:string)=>{cancel();warn(msg);};
    try{
      const w=controlWorker<Answer>();
      current.current=w;
      w.onerror=msg=>{if(current.current===w)problem(msg);};
      w.onmessage=({data:answer}:{data:Answer})=>{
        if(w!==current.current)return;
        cancel();
        if(answer.kind==="issue")return warn(answer.message);
        if(answer.kind==="draft"){
          actions.current.update(()=>answer.book,"Kept the measurement plan in this draft.","Adaptive","");
        }else{
          const next=hydrate(answer.data) as Ready;
          set(prior=>{
            const old=prior?.book===a.book?prior.result:undefined;
            return {book:a.book,result:old?.file.expected===next.file.expected?{...old,...next}:next};
          });
          if(query.kind==="restore")actions.current.notify("Reproduced this policy on the current system.");
        }
      };
      sendControl(w, {view:"policy",book:a.book,query});
    }catch{problem("Could not start the policy worker.");}
  },[a.book,cancel]);
  useEffect(()=>{
    run({kind:"check"});
    return ()=>{current.current?.terminate();current.current=null;};
  },[run]);
  return {data,busy,issue,warn,run,cancel};
}
