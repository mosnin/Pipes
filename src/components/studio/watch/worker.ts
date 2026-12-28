import { assemble } from "@/domain/studio/assemble";
import type { Book } from "@/domain/studio/format";
import { evaluate, packet, reopen, type Packet, type Plan, type Report } from "@/domain/studio/watch/report";

export type Request={book:Book;job:{raw:string}|{plan?:Plan}};
export type Ready={report:Report;file:Packet};
export type Reply=Ready|{error:string};

self.onmessage=async({data:{book,job}}:MessageEvent<Request>)=>{
  try{
    const a=assemble(book);
    if("raw" in job){
      self.postMessage(await reopen(a,job.raw));
    }else{
      const report=evaluate(a,job.plan);
      self.postMessage({report,file:await packet(a,report)});
    }
  }catch(e){
    const error=e instanceof Error?e.message:"Unable to check this plan.";
    self.postMessage({error:error.length>320?"Invalid system or review. Check the format and version.":error});
  }
};
