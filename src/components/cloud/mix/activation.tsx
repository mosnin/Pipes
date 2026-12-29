"use client";

import {useMemo,useState} from "react";
import type {FollowUp} from "@/domain/loops/follow-up";
import {activationCounts} from "../../../../integrations/fabric1/work-mix.mjs";
import {Action,Quiet,Section} from "../ui";
import {WorkReview} from "./review";

export function ActivationMix({result}:{result:FollowUp}){
  const [open,toggle]=useState(false);
  const rows=useMemo(()=>{
    if(!open||!result.comparison)return null;
    const {phase,groups,change}=result;
    try{
      const counts=activationCounts({id:change.id,phase,groups},change.id);
      return counts.groups.map((row,i)=>({...row,label:groups[i].group,weight:row.before[0]}));
    }catch{return null;}
  },[result,open]);
  if(!result.comparison)return null;
  return <Section title="Work mix" actions={<Action aria-expanded={open}
    onClick={()=>toggle(!open)}>{open?"Hide comparison":"Test another mix"}</Action>}>
    {open?(rows?<WorkReview key={result.change.id} live rows={rows} initial={{targetBP:0,shiftBP:1000}}/>:
      <Quiet>Refresh the activation and check both admission windows.</Quiet>):
      <Quiet>Keep the trigger shares equal across the two periods and check how far they can move.</Quiet>}
  </Section>;
}
