import {assemble} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import {study} from "@/domain/studio/study";
import type {Plan} from "@/domain/studio/sweep/plan";
import {finalRequest,checkReplay,type Result} from "@/domain/studio/sweep/reduce";

// Separate from the screening pool. The selection is already fixed.
self.onmessage=async({data}:{data:{book:Book;plan:Plan;result:Result}})=>{
  try{
    const {book,plan,result}=data;
    const a=assemble(book);
    const spec=await finalRequest(a,plan,result);
    const s=study(a,spec);
    await checkReplay(s,result);
    self.postMessage({study:s});
  }catch(err){self.postMessage({error:err instanceof Error?err.message:"Confirmation failed."});}
};
