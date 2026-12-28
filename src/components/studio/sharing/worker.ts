import { assemble } from "@/domain/studio/assemble";
import type { Book } from "@/domain/studio/format";
import { compareStorage, type StorageRequest } from "@/domain/studio/sharing/compare";

// Terminating this worker cancels both enumeration and integration.
self.onmessage=async({data}:MessageEvent<{book:Book;request:StorageRequest;exercise?:string}>)=>{
  try{
    self.postMessage({result:await compareStorage(assemble(data.book),data.request,data.exercise,true)});
  }catch(e){
    self.postMessage({reason:e instanceof Error?e.message:"Could not compare shared stocks."});
  }
};
