"use client";
import {useEffect,useRef,useState} from "react";
import {useSWRConfig} from "swr";
import {isCloudKey} from "@/components/shell/activity";
import {chime} from "@/lib/sounds";
import {Saved} from "@/components/ui/icon";
import {planBatch,runBatch,validBounds,remainingBatch,
  type Batch,type BatchStep,type BatchResult} from "../../../../integrations/fabric1/batch.mjs";
import type {StudyResult,StudyRequest} from "../../../../integrations/fabric1/study.mjs";
import {useCloud} from "../data";
import {studyBridge} from "./study-bridge";

export type Launch={input:Batch;draft:boolean;budget:number;parallel:number};
type LiveRow={
  status:"running"|"pending"|StudyResult["status"];
  used:number;checkpoint?:StudyRequest;result?:StudyResult;
};
type Progress={calls:number;reserved:number;rows:Record<string,LiveRow>};
export function useBatch(workspace:string,edit:boolean){
  const transport=useCloud();
  const {guest}=transport;
  const {mutate}=useSWRConfig();
  const [result,finish]=useState<BatchResult>();
  const [rest,defer]=useState<Batch>();
  const [launch,freeze]=useState<Launch>();
  const [running,run]=useState(false);
  const [pausing,stop]=useState(false);
  const [live,update]=useState<Progress>({calls:0,reserved:0,rows:{}});
  const active=useRef<AbortController|null>(null);
  const keys=useRef(new Map<string,string>());
  useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
  function reset(){
    if(active.current)return;
    finish(undefined);freeze(undefined);defer(undefined);
    update({calls:0,reserved:0,rows:{}});stop(false);
  }
  async function start(task:Launch){
    if(active.current)return;
    const {input,budget,parallel,draft}=task;
    const plan=planBatch(input,draft);
    if(plan.error||!validBounds(budget,parallel)||!plan.items.some(i=>i.maximum<=budget)||
      (!edit&&plan.methods.some(t=>t!=="get_evaluation")))return;
    reset();
    const controller=new AbortController();
    const here=()=>active.current===controller;
    active.current=controller;
    const bridge=studyBridge(transport,workspace,keys.current);
    run(true);freeze(task);
    let wrote=false;
    let calls=0;
    function event(e:BatchStep){
      if(!here())return;
      calls=e.calls;
      update(last=>{
        const prior=last.rows[e.id];
        const row:LiveRow={
          status:e.status??"running",used:(prior?.used??0)+(e.stage==="call"?1:0),
          checkpoint:e.stage==="finish"?e.result?.resume:e.checkpoint??prior?.checkpoint,
          result:e.result
        };
        return {calls:e.calls,reserved:e.reserved,rows:{...last.rows,[e.id]:row}};
      });
    }
    try{
      const result=await runBatch(input,async(name,args)=>{
        const response=await bridge(name,args);
        if(name!=="get_evaluation")wrote=true;
        return response;
      },{budget,parallel,draft,capture:true,signal:controller.signal,onEvent:event});
      if(!here())return;
      finish(result);
      if(result.counts?.pending){
        const remaining=await remainingBatch(input,result).catch(()=>undefined);
        if(here())defer(remaining);
      }
      if(wrote&&here())chime(Saved);
    }catch{
      if(here())finish({format:"fabric1.study-batch-result.v1",status:"stopped",calls,reason:"interrupted",rows:[]});
    }finally{
      if(here()){
        active.current=null;run(false);
      }
      if(wrote)void mutate(key=>guest?typeof key==="string"&&key.startsWith("guest:/api/cloud"):isCloudKey(key)).catch(()=>undefined);
    }
  }
  return {start,reset,rest,launch,running,pausing,result,live,
    pause:()=>{stop(true);active.current?.abort();}};
}
