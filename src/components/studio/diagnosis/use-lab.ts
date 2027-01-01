"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import type {Assembly} from "@/domain/studio/assemble";
import type {Request} from "@/domain/studio/diagnosis/model";
import {dispatchTests} from "@/domain/studio/diagnosis/sample";
import {controlWorker,sendControl,type ControlWorker} from "../control-thread";
import {stocks} from "../equivalence/use-comparison";
import type {Ready as Comparison} from "../equivalence/types";
import type {Answer,Query,Ready} from "./worker";

export function reason(q:Comparison){
  const trace=q.timed.trace;
  if(!trace)return "A timed example is required to start a test. Review the response timing.";
  if(trace.visits.length>12)return "A test can have up to twelve visits. This route is longer.";
  const input=q.sources[q.input],reading=q.readings[q.reading];
  if(input.left.path===reading.left.path&&input.right.path!==reading.right.path)
    return "Choose a single candidate address for this stock across input and reading.";
  return "";
}
export function startingPlan(a:Assembly,compare?:Comparison):Request{
  const paths=stocks(a);
  if(!compare&&a.book.root==="handoff"&&paths.includes("east.pool.offset"))return dispatchTests();
  const src=compare?.sources[compare.input],sensor=compare?.readings[compare.reading];
  const plan=compare?.file.plan;
  const switching=plan?.switching??!!a.book.switching;
  const modes=switching?a.book.switching?.modes:undefined;
  const visits=compare?.timed.trace?.visits.map(v=>{
    const [n,d]=v.duration.split("/");
    return {mode:compare.modes[v.mode].id,duration:Number(n)/Number(d??1)};
  })??[{mode:modes?.[0].id??"fixed",duration:Math.max(1,modes?.[0].hold??1)}];
  const path=src?.left.path??paths[0];
  const reading=sensor?.left.path??path;
  const map:Record<string,string>={};
  if(src&&src.right.path!==path)map[path]=src.right.path;
  if(sensor&&sensor.right.path!==reading)map[reading]=sensor.right.path;
  return {
    switching,missing:0,faulty:0,budget:10,fees:{},
    designs:[{id:"original"},{id:"proposed",settings:plan?.settings,install:plan?.install,addresses:map}],
    tests:path?[{id:"first",station:"bench",input:path,pulse:1,reading,visits,cost:1,tolerance:.01}]:[]
  };
}

export function useLab(a:Assembly,base:Request){
  const [ready,store]=useState<{book:Assembly["book"];data:Ready;revision:number}>();
  const [busy,wait]=useState(false),[issue,warn]=useState("");
  const current=useRef<ControlWorker<Answer>|null>(null);
  const cancel=useCallback(()=>{
    current.current?.terminate();current.current=null;wait(false);
  },[]);
  const run=useCallback((query:Query)=>{
    cancel();warn("");wait(true);
    try{
      const worker=controlWorker<Answer>();
      current.current=worker;
      worker.onerror=message=>{
        if(current.current!==worker)return;
        cancel();warn(message);
      };
      worker.onmessage=({data})=>{
        if(current.current!==worker)return;
        cancel();
        if("issue" in data)warn(data.issue);
        else store(old=>({book:a.book,data,revision:(old?.revision??0)+1}));
      };
      sendControl(worker,{view:"diagnose",book:a.book,query});
    }catch{cancel();warn("The test planner could not start.");}
  },[a,cancel]);
  useEffect(()=>{
    if(base.tests.length)run({plan:base});
    else warn("Choose a system with a stock and a declared unit.");
    return cancel;
  },[base,run,cancel]);
  return {busy,issue,warn,run,cancel,revision:ready?.revision,ready:ready?.book===a.book?ready.data:undefined};
}
