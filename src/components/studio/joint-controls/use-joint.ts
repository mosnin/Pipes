"use client";

import {controlWorker, sendControl} from "../control-thread";
import {useCallback,useEffect,useRef,useState} from "react";
import {useStudio} from "../context";
import {hydrate} from "../invariance/hydrate";
import type {Query,Answer,Ready} from "./worker";

export function useJoint(){
  const {a,update,notify}=useStudio();
  const [data,set]=useState<Ready>();
  const [busy,wait]=useState<Query["kind"]|undefined>("solve");
  const [issue,warn]=useState("");
  const current=useRef<Worker|null>(null);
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
      const w=controlWorker();
      current.current=w;
      w.onerror=()=>{if(current.current===w)problem("The allocation worker stopped. Try fewer conditions.");};
      w.onmessage=({data:answer}:{data:Answer})=>{
        if(w!==current.current)return;
        cancel();
        if(answer.kind==="issue")return warn(answer.message);
        if(answer.kind==="save"){
          actions.current.update(()=>answer.book,query.kind==="save"&&query.save==="allocation"?"Applied the checked allocation to this draft.":"Kept the control design in this draft.","Joint","");
        }else{
          const next=hydrate(answer.data) as Ready;
          set(old=>query.kind==="trace"&&old?.file.expected===next.file.expected?{...old,...next}:next);
          if(query.kind==="restore")actions.current.notify("Reproduced this allocation on the current system.");
        }
      };
      sendControl(w, {view:"joint",book:a.book,query});
    }catch{problem("Could not start the allocation worker.");}
  },[a.book,cancel]);
  useEffect(()=>{
    run({kind:"solve"});
    return ()=>{current.current?.terminate();current.current=null;};
  },[run]);
  return {data,busy,issue,warn,run,cancel};
}
