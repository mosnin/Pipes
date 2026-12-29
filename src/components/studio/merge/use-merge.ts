"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useCloud} from "@/components/cloud/data";
import {sourceId} from "@/domain/studio/merge/contract";
import {message,useStudio} from "../context";
import {controlWorker,sendControl,type ControlWorker} from "../control-thread";
import type {useLibrary} from "../library";
import type {Answer,Query,Sheet} from "./worker";

export type Library=ReturnType<typeof useLibrary>;

export function useReview(library:Library){
  const {a}=useStudio();
  const {params}=useCloud();
  const initial=params.get("case"),record=params.get("record");
  const [sheet,store]=useState<Sheet>();
  const [busy,mark]=useState(false);
  const [issue,warn]=useState("");
  const [select,choose]=useState(!(initial==="teams"||initial==="alternatives"||initial==="conflict"||record));
  const [confirmed,approve]=useState("");
  const active=useRef<ControlWorker<Answer>|undefined>(undefined);
  const stamp=useRef(0);
  const stop=useCallback(()=>{
    stamp.current++;
    active.current?.terminate();
    active.current=undefined;
  },[]);
  const cancel=()=>{stop();mark(false);if(!sheet)choose(true);};
  const run=useCallback(async(input:Query|(()=>Promise<Query>))=>{
    stop();
    const turn=stamp.current;
    mark(true);warn("");approve("");
    try{
      const query=typeof input==="function"?await input():input;
      if(turn!==stamp.current)return;
      const worker=controlWorker<Answer>();
      active.current=worker;
      worker.onerror=err=>{
        if(turn!==stamp.current)return;
        stop();mark(false);warn(err);
      };
      worker.onmessage=({data})=>{
        if(turn!==stamp.current)return;
        stop();mark(false);
        if("issue" in data){warn(data.issue);return;}
        if("record" in query&&query.record&&(!query.verify||data.outcome?.expected!==query.verify||data.outcome.target!==query.record)){
          warn("This saved decision no longer matches. Review the sources again.");return;
        }
        store(data);choose(false);
      };
      sendControl(worker,{view:"merge",query});
    }catch(e){
      if(turn===stamp.current){stop();mark(false);warn(message(e));}
    }
  },[stop]);
  const [start]=useState(()=>async()=>{
    if(record){
      await run(async()=>{
        if(!sourceId.safeParse(record).success)throw Error("Choose a saved merge from the library.");
        const version=await library.get(record);
        const note=version.merge;
        if(!note||!version.parent||![note.left,note.right,version.parent].every(id=>sourceId.safeParse(id).success))throw Error("Open a saved merge to review it.");
        const [base,left,right]=await Promise.all([version.parent,note.left,note.right].map(id=>library.get(id)));
        return {books:[base.book,left.book,right.book],picks:note.picks,scenario:note.scenario,verify:note.expected,record};
      });
    }else if(initial==="teams"||initial==="alternatives"||initial==="conflict")await run({example:a.book,conflict:initial==="conflict"});
  });
  useEffect(()=>{
    let here=true;
    void Promise.resolve().then(()=>{if(here)void start();});
    return ()=>{here=false;stop();};
  },[start,stop]);
  return {alternatives:initial==="alternatives",sheet,run,issue,warn,busy,cancel,select,choose,confirmed,approve};
}
export type Controller=ReturnType<typeof useReview>;
