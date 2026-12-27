import type {CallStudy} from "../../../../integrations/fabric1/study.mjs";
import type {Report,Version} from "@/domain/cloud/records";
import type {Limits,Claim} from "@/domain/cloud/stress/assess";
import type {EvalOptions} from "@/domain/cloud/evaluation";
import type {Operations,RequestBody,Transport} from "../data";
import {workspaceHeaders} from "@/lib/workspace-request";

type Analyze=(source:Version,report:Report,limits:Limits)=>Promise<unknown>;

export function inWorker(source:Version,report:Report,limits:Limits){
  return new Promise<ReturnType<typeof import("@/domain/cloud/stress/assess").decisionReceipt>>((resolve,reject)=>{
    const agent=new Worker(new URL("./stress-worker.ts",import.meta.url),{type:"module"});
    const fail=()=>{finish();reject(new Error("Simulation unavailable."));};
    const timer=setTimeout(fail,1000*120);
    function finish(){
      clearTimeout(timer);
      agent.terminate();
    }
    agent.onerror=fail;
    agent.onmessageerror=fail;
    agent.onmessage=({data})=>{
      if(!data?.decision)return fail();
      finish();
      resolve(data.decision);
    };
    try {agent.postMessage({source:{id:source.id,plan:source.plan,state:source.state,parent:source.parent,stress:source.stress},report,limits});}
    catch {fail();}
  });
}

/** Adapt the existing signed workspace or isolated sample to the same
 * operations as the Node client. No token ever enters the browser. */
export function studyBridge(transport:Pick<Transport,"read"|"write"|"guest">,workspace:string,
  guestKeys:Map<string,string>,analyze:Analyze=inWorker):CallStudy {
  function inContext() {
    if(!transport.guest && workspaceHeaders()["X-Fabric-Workspace"]!==workspace)
      throw new Error("check_workspace_and_grant");
  }
  async function write<K extends "evaluate"|"design"|"combine"|"refine">(action:K,fields:Operations[K][0]){
    inContext();
    const body={action,...fields} as RequestBody;
    if(transport.guest){
      const ref=JSON.stringify(body);
      const key=guestKeys.get(ref)??crypto.randomUUID();
      guestKeys.set(ref,key);
      body.key=key;
    }
    return await transport.write(body) as Operations[K][1];
  }
  return async (method,args)=>{
    inContext();
    switch(method) {
      case "get_evaluation":{
        const entry=await transport.read("/api/cloud?report="+encodeURIComponent(String(args.report))) as Report;
        if(entry.id!==args.report)throw new Error("different_evidence");
        inContext();
        const v=await transport.read("/api/cloud?version="+encodeURIComponent(entry.version)) as Version;
        if(v.id!==entry.version)throw new Error("different_evidence");
        const result=await analyze(v,entry,args.stress as Limits);
        inContext();
        return result;
      }
      case "design_system":{
        const built=await write("design",{intent:args as Operations["design"][0]["intent"]});
        return {version:built.version.id,report:built.evaluation.id,state:built.version.state,warnings:built.study.warnings};
      }
      case "draft_system":{
        const v=await write("combine",{spec:args as Operations["combine"][0]["spec"]});
        return {version:v.id,state:v.state};
      }
      case "evaluate_system":{
        const {version,...options}=args;
        const e=await write("evaluate",{version:String(version),options:options as EvalOptions});
        return {id:e.id,version:e.version,trials:e.report.trials,objective:e.report.objective};
      }
      case "refine_system":{
        const {version,evaluation}=await write("refine",{report:String(args.report),stress:args.stress as Claim});
        return {version:version.id,state:version.state,evaluation};
      }
      default:throw new Error("outside_profile");
    }
  };
}
