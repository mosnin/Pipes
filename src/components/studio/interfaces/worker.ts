import { assemble } from "@/domain/studio/assemble";
import type { Book } from "@/domain/studio/format";
import { alternatives, type Catalog } from "@/domain/studio/interfaces/catalog";
import { propose, reviewCopy, type Review } from "@/domain/studio/interfaces/copy";
import { assess, type Report, type Request } from "@/domain/studio/interfaces/model";
import { pin, replay, type File } from "@/domain/studio/interfaces/record";

export type Job =
  | {kind:"compare"; plan: Request; offset?:number}
  | {kind:"restore"; raw:string}
  | {kind:"copy"; plan: Request; expected:string};
export type Ready = { report:Report; file?: File; review:Omit<Review,"copy">; catalog:Catalog };
export type Response = {kind:"ready"; data:Ready} | {kind:"copy";book:Book} | {kind:"issue";error:string};
const send = (message:Response) => self.postMessage(message);

self.onmessage=async ({data}:{data:{book:Book; job:Job}})=>{
  try {
    const a=assemble(data.book), job=data.job;
    if(job.kind==="copy") {
      const draft=await propose(a,{plan:job.plan,expected:job.expected});
      return send({kind:"copy",book:draft.book});
    }
    const report=job.kind==="restore"?(await replay(a,job.raw)).report:assess(a,job.plan);
    const file=await pin(a,report);
    const {boundaries,changed,reason}=reviewCopy(a,report);
    const catalog=alternatives(a,report,job.kind==="compare"?job.offset:0);
    return send({kind:"ready", data:{report,file,catalog,review:{boundaries,changed,reason}}});
  } catch(e) {
    send({kind:"issue",error:e instanceof Error?e.message:"The protocols could not be checked."});
  }
};
