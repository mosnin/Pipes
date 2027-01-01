import {z} from "zod";
import {MAX_PASS_BYTES,openPass,passId,runReceipt,role,type RunReceipt} from "../../src/domain/cloud/signals/pass";
import {executePass,type PassRunner} from "../../src/domain/cloud/signals/execute-pass";
import {checkedJson} from "../../src/domain/cloud/rule";
import {readJson,authorized,Stop,type Binding,type Env,type Net} from "../fleet/transport";
import {openWorkSession} from "./session";
import {reading,type Store} from "./reader";

type Journal=Store&{
  put:(key:string,body:string,options:{onlyIf:{etagDoesNotMatch:"*"}})=>Promise<unknown|null>
};
export type SignalEnv=Pick<Env,"DISPATCH_SECRET"|"FABRIC_MCP_URL"|"CREDENTIALS"|"FABRIC_WORKER_TOKEN"|"FABRIC_MANDATE_ID">&{
  SIGNAL_ROLE?:string;ALLOW_SIGNAL_PASSES?:string;MAX_PASS_MICROS?:string;TASK_COST_MICROS?:string;
  APPROVALS:Store;JOURNAL:Journal;ACQUISITION?:Binding;
};
const body=z.strictObject({reference:passId});
const reply=(value:unknown,status=200,repeat=false)=>Response.json(value,{status,headers:{
  "cache-control":"no-store","x-content-type-options":"nosniff","x-fabric1-replay":repeat?"1":"0"
}});
function price(text?:string){
  if(!text||!/^\d{1,14}$/.test(text))throw new Stop("set_cost_limits",503);
  return Number(text);
}

async function append(journal:Journal,key:string,data:unknown){
  return !!await journal.put(key,JSON.stringify(data),{onlyIf:{etagDoesNotMatch:"*"}});
}
async function existing(env:SignalEnv,ref:string):Promise<RunReceipt|undefined>{
  const object=await env.JOURNAL.get("receipts/"+ref+".json");
  if(!object)return;
  if(object.size>32768)throw new Stop("check_journal",409);
  const report=runReceipt.safeParse(checkedJson(await object.text()));
  if(!report.success||report.data.reference!==ref||report.data.role!==env.SIGNAL_ROLE||report.data.environment!=="workspace")
    throw new Stop("check_journal",409);
  return report.data;
}
const busy=(reference:string)=>reply({status:"check_pending",reference,external_action_authorized:false},409,true);

// Only an approved content address may cross the trigger boundary. A pass
// names the whole batch. No request can substitute a task or a destination.
export async function dispatch(request:Request,env:SignalEnv,send:Net=fetch,now=Date.now){
  try{
    const url=new URL(request.url);
    if(request.method!=="POST"||url.search||!["/v1/dispatch","/v1/status"].includes(url.pathname))return reply({},404);
    authorized(request,env);
    if(!role.safeParse(env.SIGNAL_ROLE).success||!env.JOURNAL)throw new Stop("check_role",503);
    const ask=body.safeParse(await readJson(request,256,checkedJson));
    if(!ask.success)return reply({status:"check_request"},400);
    const {reference}=ask.data;
    const lock="starts/"+reference+".json";
    const recorded=await existing(env,reference);
    if(recorded)return reply(recorded,200,true);
    if(await env.JOURNAL.get(lock))return busy(reference);
    if(url.pathname==="/v1/status")return reply({status:"not_started"},404);
    if(env.ALLOW_SIGNAL_PASSES!=="true"||!env.APPROVALS)throw new Stop("disabled",503);
    const costMicros=price(env.TASK_COST_MICROS),maximum=price(env.MAX_PASS_MICROS);
    const object=await env.APPROVALS.get("approved/"+reference+".json");
    if(!object||object.size>MAX_PASS_BYTES)throw new Stop("check_approval",403);
    const file=await openPass(checkedJson(await object.text())).catch(()=>{throw new Stop("check_approval",403);});
    const {pass}=file;
    if(file.reference!==reference||pass.environment!=="workspace"||pass.role!==env.SIGNAL_ROLE||
      pass.budgetMicros>maximum||pass.tasks.some(t=>t.cap<costMicros)||pass.issuedAt>now()||now()>=pass.before)
      throw new Stop("check_pass",409);
    if((pass.role==="Collector")!==!!env.ACQUISITION)throw new Stop("check_binding",503);
    const session=await openWorkSession(env,send);
    // Check operator withdrawal before the first claim. The server checks
    // grants again on each call. No R2 write can authorize a closed project.
    if(now()>=pass.before||(await env.APPROVALS.get("approved/"+reference+".json"))?.version!==object.version)
      throw new Stop("check_approval",403);
    if(!await append(env.JOURNAL,lock,{reference,at:now(),before:pass.before})){
      const result=await existing(env,reference);
      return result?reply(result,200,true):busy(reference);
    }
    const runner:PassRunner={session,now,costMicros,
      save:async(key,data)=>{
        if(!await append(env.JOURNAL,"evidence/"+key+".json",data))throw new Stop("duplicate_evidence");
      }};
    if(pass.role==="Collector")runner.read=async(q,expires)=>{
      const {ticket,expected,path,unit,timeUnit,issuedAt}=q;
      const r=await env.ACQUISITION!.fetch(new Request("https://signals.internal/v1/read",{
        method:"POST",redirect:"error",signal:AbortSignal.timeout(5500),headers:{"content-type":"application/json"},
        body:JSON.stringify({ticket,expected,path,unit,timeUnit,issuedAt,expires})
      }));
      if(!r.ok)throw new Stop("check_sample");
      return reading.parse(await readJson(r,8192,checkedJson));
    };
    const result=await executePass(file,runner);
    if(!await append(env.JOURNAL,"receipts/"+reference+".json",result))return busy(reference);
    return reply(result);
  }catch(e){
    if(e instanceof Stop)return reply({status:e.code},e.status);
    return reply({status:"check_service_and_journal"},503);
  }
}
const service={fetch:(request:Request,env:SignalEnv)=>dispatch(request,env)};
export default service;
