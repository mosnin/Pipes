import { nestedPolicy, type NestRequest } from "@/domain/studio/schedules/nested";

// One isolated request per worker. The caller can cancel a long graph
// search at any time, including during a synchronous fixed point.
self.onmessage=({data}:MessageEvent<NestRequest>)=>{
  try {
    self.postMessage({result:nestedPolicy(data)});
  } catch(e) {
    self.postMessage({reason:e instanceof Error?e.message:"Could not test the nested policy."});
  }
};
