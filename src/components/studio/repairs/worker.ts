import {ready} from "@/components/studio/calculation";
import {assemble} from "@/domain/studio/assemble";
import {canonicalJson} from "@/domain/runs/version";
import type {Book} from "@/domain/studio/format";
import type {Index,RepairModel} from "@/domain/studio/repairs/model";
import {forecast,type Study} from "@/domain/studio/repairs/forecast";
import {exportPolicy} from "@/domain/studio/repairs/advice";

export type Job={model:RepairModel;check?:File};
type Packet=Omit<Study,"index">&{index:Omit<Index,"dispatch">};
export type Policy=Awaited<ReturnType<typeof exportPolicy>>;
export type Result={record:Policy;study:Packet;verified?:boolean};
export type Reply=Result|{error:string};
type Message={book:Book;path:string;job:Job};
self.onmessage=async ({data:{book,path,job}}:MessageEvent<Message>)=>{
  try{
    const a=assemble(book),r=forecast(a,path,job.model);
    const record=await exportPolicy(a,r);
    const {dispatch,...index}=r.index;
    void dispatch;
    const packet:Result={record,study:{...r,index}};
    if(job.check){
      // Always display the recomputed model. Uploaded figures never enter the live study.
      const file=JSON.parse(await job.check.text());
      packet.verified=canonicalJson(record)===canonicalJson(file);
    }
    self.postMessage(packet);
  }catch(e){
    self.postMessage({error:e instanceof Error?e.message.slice(0,320):"Check hourly rates and priorities."});
  }
};

self.postMessage(ready);
