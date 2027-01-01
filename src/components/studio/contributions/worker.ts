import {ready} from "@/components/studio/calculation";
import { assemble } from "@/domain/studio/assemble";
import type { Book } from "@/domain/studio/format";
import { explain, matches, packet, type Packet, type Spec } from "@/domain/studio/contributions/model";

export type Job = { spec:Spec; file?:File };
export type Reply = { progress:number } | { error:string } | { evidence:Packet; verified?:boolean };

self.onmessage=async ({data}:{data:{book:Book;job:Job}})=>{
  try {
    const a=assemble(data.book), task=explain(a,data.job.spec);
    let step=task.next(), previous=performance.now();
    while(!step.done) {
      if (performance.now()-previous>130) {
        self.postMessage({progress:step.value});
        previous=performance.now();
      }
      step=task.next();
    }
    const evidence=await packet(a,step.value);
    const result:Reply={evidence};
    if (data.job.file) {
      try { result.verified=matches(evidence,JSON.parse(await data.job.file.text())); }
      catch { result.verified=false; }
    }
    self.postMessage(result);
  } catch(e) {
    const error=e instanceof Error?e.message:"Unable to compare these settings.";
    self.postMessage({error:error.slice(0,400)});
  }
};

self.postMessage(ready);
