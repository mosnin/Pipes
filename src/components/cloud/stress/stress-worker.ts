import {decisionReceipt,evidence,type Limits} from "@/domain/cloud/stress/assess";
import {challenge} from "@/domain/cloud/stress/trials";
import type {Report,Version} from "@/domain/cloud/records";

self.onmessage=async({data}:{data:{source:Pick<Version,"id"|"plan"|"state"|"parent"|"stress">;report:Report;limits?:Limits;comparisons?:number}})=>{
  try{
    const study=await challenge(data.source,data.report,data.limits?.comparisons??data.comparisons);
    self.postMessage(data.limits?{decision:decisionReceipt(await evidence(study,data.limits),data.source,data.report)}:{study});
  }
  catch(e){self.postMessage({error:e instanceof Error?e.message:"Could not run the workload study."});}
};
