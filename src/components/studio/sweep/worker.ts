import type {Book} from "@/domain/studio/format";
import type {Plan} from "@/domain/studio/sweep/plan";
import {openScreening} from "@/domain/studio/sweep/reduce";

let session:ReturnType<typeof openScreening>|undefined;
// A worker receives the book and the sanitized plan once. Subsequent
// messages select a group by ordinal. It never receives reserved inputs.
self.onmessage=async({data}:{data:{book?:Book;plan?:Plan;part:number}})=>{
  try{
    if(data.book||data.plan){
      if(!data.book||!data.plan||session)throw Error("Start a new worker for a different search.");
      session=openScreening(data.book,data.plan);
    }
    if(!session)throw Error("Load the screening plan before selecting a group.");
    const screen=await session;
    self.postMessage({receipt:await screen(data.part)});
  }catch(err){self.postMessage({error:err instanceof Error?err.message:"Group failed."});}
};
