"use client";

import {useEffect,useRef,useState} from "react";
import {useSWRConfig} from "swr";
import {requested} from "@/domain/studio/study";
import type {StudyRecord} from "@/domain/studio/release";
import {callApi} from "@/components/runs/run-format";
import {useShell} from "@/components/shell/preferences";
import {useCloud} from "@/components/cloud/data";
import {message,useStudio} from "./context";

/** Evidence and the dispatch handoff share the same archive and cache
 * behavior. An old response cannot replace a newly selected study. */
export function useArchive(){
  const {saved,dirty,study,session,remember,notify}=useStudio();
  const {guest}=useCloud();
  const {workspaceId}=useShell();
  const {mutate}=useSWRConfig();
  const [saving,wait]=useState(false);
  const generation=useRef(0);
  useEffect(()=>()=>{generation.current++;},[study,saved,dirty,workspaceId]);
  async function archive(){
    if(!saved || dirty || !study || saving)return;
    const stamp=generation.current;
    wait(true);
    try{
      const spec=requested(study);
      let receipt:StudyRecord|undefined;
      if(guest)receipt=await session?.archive(saved,spec);
      else{
        const r=await callApi<StudyRecord>("/api/studio",{method:"POST",body:{release:saved,spec}});
        if(!r.ok)throw new Error(r.message);
        receipt=r.data;
      }
      if(!receipt)throw new Error("This workspace is unavailable.");
      void mutate(guest?"guest:/api/cloud":"/api/cloud");
      if(!guest)void mutate(["/api/studio?history",workspaceId]);
      if(stamp===generation.current){
        remember(receipt.study,receipt);
        notify(guest?"Experiment saved in this tab.":"Experiment saved to the workspace library.");
      }
    }catch(error){if(stamp===generation.current)notify(message(error),true);}
    finally{wait(false);}
  }
  return {archive,saving};
}
