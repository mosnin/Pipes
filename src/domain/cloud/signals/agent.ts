import { invalid, type Plan } from "../plan";
import type { Project } from "../runtime";
import { groups } from "./protocol";
import { roundState } from "./round";

import { snapshot } from "./file";

export async function roundPage(plan:Plan,p:Project,id:string,offset=0,limit=6){
  const group=groups(plan).find(g=>g.review.id===id||g.samples.some(t=>t.id===id)||g.controls.some(t=>t.id===id));
  if(!group)return invalid("Use a task in a signal round or its review.");
  const {receipts,decisions,...state}=await snapshot(p,roundState(plan,p,group));
  const items=[...receipts.map(r=>({...r,kind:"reading"})),...decisions.map(d=>({...d,kind:"control"}))];
  const end=offset+Math.min(limit,12);
  return {...state,count:items.length,
    items:items.slice(offset,end),next:end<items.length?end:null};
}
