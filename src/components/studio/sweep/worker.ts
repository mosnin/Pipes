import {assemble,type Assembly} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import type {Plan} from "@/domain/studio/sweep/plan";
import {screen} from "@/domain/studio/sweep/reduce";

let a:Assembly,p:Plan;
// A worker receives the book and the sanitized plan once. Subsequent
// messages select a group by ordinal. It never receives reserved inputs.
self.onmessage=async({data}:{data:{book?:Book;plan?:Plan;part:number}})=>{
  try{
    if(data.book&&data.plan){
      if(data.plan.request.study.validation.length)throw Error("Remove reserved loads before screening.");
      a=assemble(data.book);
      p=data.plan;
    }
    self.postMessage({receipt:await screen(a,p,data.part)});
  }catch(err){self.postMessage({error:err instanceof Error?err.message:"Group failed."});}
};
