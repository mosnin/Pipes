import {z} from "zod";
import {invalid,parse} from "../plan";
import type {Version,Report} from "../records";
import {mixSchema} from "./schema";
import {inventory,batchFrom} from "./library";

const selection=mixSchema.extend({show:z.literal("batch")});
/** Return a compact read assignment. Re-read each release in caller scope.
 * Never silently truncate the tree or replace a missing report with a write. */
export async function assignedBatch(source:Version,report:Report,raw:unknown,read:(id:string)=>Promise<Version>){
  const q=parse(selection,raw);
  const items=inventory(source,report);
  if(items.length>32)invalid("More than 32 distinct versions. Plan a smaller explicit batch.");
  for(let start=1;start<items.length;start+=4){
    await Promise.all(items.slice(start,start+4).map(async item=>{
      const v=await read(item.version);
      if(v.id!==item.version||!v.evaluationId)invalid("A pinned component lacks a review report. Inspect the assembly first.");
      item.report=v.evaluationId;
    }));
  }
  return batchFrom(items,q);
}
