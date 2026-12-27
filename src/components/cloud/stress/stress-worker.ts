import {challenge} from "@/domain/cloud/stress/trials";
import type {Report,Version} from "@/domain/cloud/records";

self.onmessage=async({data}:{data:{source:Pick<Version,"id"|"plan">;report:Report}})=>{
  try{self.postMessage({study:await challenge(data.source,data.report)});}
  catch(e){self.postMessage({error:e instanceof Error?e.message:"Could not run the workload study."});}
};
