"use client";

import {controlWorker, sendControl} from "../control-thread";
import {useCallback,useEffect,useRef,useState} from "react";
import {useStudio} from "../context";
import {hydrate} from "../invariance/hydrate";
import type {Query,Answer,Ready} from "./worker";

export function useSwitching(){
  const {a,update,notify}=useStudio();
  const [data,set]=useState<Ready>();
  const [busy,wait]=useState<Query["kind"]|undefined>(a.book.switching?"solve":undefined);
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
      w.onerror=()=>{if(current.current===w)problem("The switching worker stopped. Try fewer conditions.");};
      w.onmessage=({data:answer}:{data:Answer})=>{
        if(w!==current.current)return;
        cancel();
        if(answer.kind==="issue")return warn(answer.message);
        if(answer.kind==="save"){
          actions.current.update(()=>answer.book,"Saved the reviewed handoff policy in the draft.","Stability","");
        }else{
          const next=hydrate(answer.data) as Ready;
          set(next);
          if(query.kind==="restore")actions.current.notify("Reproduced the switching result on the current system.");
        }
      };
      sendControl(w, {view:"switching",book:a.book,query});
    }catch{problem("Could not start the switching worker.");}
  },[a.book,cancel]);
  useEffect(()=>{
    if(a.book.switching)run({kind:"solve"});
    return ()=>{current.current?.terminate();current.current=null;};
  },[run,a.book.switching]);
  return {data,busy,issue,warn,run,cancel};
}
