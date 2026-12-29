"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import type {Assembly} from "@/domain/studio/assemble";
import type {Plan} from "@/domain/studio/equivalence/model";
import {useStudio} from "../context";
import {controlWorker,sendControl,type ControlWorker} from "../control-thread";
import type {Answer,Query,Ready} from "./types";

export function stocks(a:Assembly){
  return [...a.variables].flatMap(([key,v])=>v.part.kind==="stock"&&v.part.unit?[key]:[]);
}
export function initial(a:Assembly):Plan{
  const choices=stocks(a);
  const desks=["east.backlog.offset","west.backlog.offset"];
  const sample=a.book.root==="handoff"&&a.controls.get("east.gain")===4&&desks.every(x=>choices.includes(x));
  const sources=sample?desks:choices.slice(0,3);
  const readings=sample?[...desks,"east.pool.offset","west.pool.offset"].filter(x=>choices.includes(x)):choices.slice(0,6);
  return {sources,readings,switching:!!a.book.switching,install:{},settings:sample?{"east.gain":1.5}:{}};
}

export function useComparison(){
  const {a}=useStudio();
  const [active,set]=useState<{book:typeof a.book;result:Ready}>();
  const [busy,wait]=useState<Query["kind"]>();
  const [issue,warn]=useState("");
  const current=useRef<ControlWorker<Answer>|null>(null);
  const cancel=useCallback(()=>{
    current.current?.terminate();current.current=null;wait(undefined);
  },[]);
  const run=useCallback((query:Query)=>{
    cancel();warn("");wait(query.kind);
    try{
      const worker=controlWorker<Answer>();
      current.current=worker;
      worker.onerror=message=>{
        if(current.current!==worker)return;
        cancel();warn(message);
      };
      worker.onmessage=({data:answer})=>{
        if(current.current!==worker)return;
        cancel();
        if("issue" in answer)warn(answer.issue);
        else set({book:a.book,result:answer.data});
      };
      sendControl(worker,{view:"match",book:a.book,query});
    }catch{cancel();warn("The comparison worker could not start.");}
  },[a,cancel]);
  useEffect(()=>{
    const plan=initial(a);
    if(plan.sources.length)run({kind:"compare",plan});
    else warn("Declare a stock with a unit in the system before comparing responses.");
    return cancel;
  },[a,run,cancel]);
  const data=active?.book===a.book?active.result:undefined;
  return {data,busy,issue,warn,run,cancel};
}
