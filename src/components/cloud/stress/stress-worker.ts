import {decisionReceipt,evidence,type Limits} from "@/domain/cloud/stress/assess";
import {trialCounts} from "@/domain/cloud/stress/counts";
import {challenge} from "@/domain/cloud/stress/trials";
import type {Report,Version} from "@/domain/cloud/records";

self.onmessage=async({data}:{data:{source:Pick<Version,"id"|"plan"|"state"|"parent"|"stress">;report:Report;limits?:Limits&{counts?:boolean};comparisons?:number}})=>{
  try{
    const study=await challenge(data.source,data.report,data.limits?.comparisons??data.comparisons);
    if(!data.limits)self.postMessage({study});
    else {
      const result=decisionReceipt(await evidence(study,data.limits),data.source,data.report);
      self.postMessage({decision:data.limits.counts?{...result,counts:trialCounts(study)}:result});
    }
  }
  catch(e){self.postMessage({error:e instanceof Error?e.message:"Could not run the workload study."});}
};
