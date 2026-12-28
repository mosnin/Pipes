import {
  acceptsRecord,openObservation,runObservation,validReceipt,recordDigest,type ObservationReceipt
} from "../../integrations/fabric1/observations.mjs";
import {readJson,authorized,Stop,type Binding,type Env,type Net} from "../fleet/transport";
import {checkedJson} from "../../src/domain/cloud/checked-json";
import {openWorkSession} from "../signals/session";
import type {Store} from "../signals/reader";
import {recordPath} from "./reader";

type Journal=Store&{
  put:(key:string,body:string,options:{onlyIf:{etagDoesNotMatch:"*"}})=>Promise<unknown|null>
};
export type ObserverEnv=Pick<Env,"DISPATCH_SECRET"|"FABRIC_MCP_URL"|"CREDENTIALS"|"FABRIC_WORKER_TOKEN"|"FABRIC_MANDATE_ID">&{
  ALLOW_OBSERVATIONS?:string;MAX_OBSERVER_MICROS?:string;TASK_COST_MICROS?:string;
  APPROVALS:Store;JOURNAL:Journal;RECORDS:Binding;
};
const parse=(s:string)=>checkedJson(s,true);
const reply=(value:unknown,status=200,replay=false)=>Response.json(value,{status,headers:{
  "cache-control":"no-store","x-content-type-options":"nosniff","x-fabric1-replay":replay?"1":"0"
}});
function price(text?:string){
  if(!text||!/^(?:0|[1-9][0-9]{0,12})$/.test(text)||Number(text)>1e12)throw new Stop("set_cost_limits",503);
  return Number(text);
}
async function append(journal:Journal,key:string,data:unknown){
  return !!await journal.put(key,JSON.stringify(data),{onlyIf:{etagDoesNotMatch:"*"}});
}
async function receipt(journal:Journal,ref:string):Promise<ObservationReceipt|undefined>{
  const object=await journal.get("receipts/"+ref+".json");
  if(!object)return;
  if(object.size>2048)throw new Stop("check_journal",409);
  const r=parse(await object.text());
  if(!validReceipt(r)||r.reference!==ref||r.environment!=="workspace")throw new Stop("check_journal",409);
  return r;
}

export async function dispatch(request:Request,env:ObserverEnv,send:Net=fetch,now=Date.now){
  try{
    const url=new URL(request.url);
    if(request.method!=="POST"||url.search||!["/v1/dispatch","/v1/status"].includes(url.pathname))return reply({},404);
    authorized(request,env);
    const ask=await readJson(request,256,parse);
    const {reference}=ask;
    if(Object.keys(ask).length!==1||typeof reference!=="string"||!/^fho_[a-f0-9]{64}$/.test(reference))
      throw new Stop("check_request",400);
    const journal=env.JOURNAL;
    const previous=await receipt(journal,reference);
    if(previous)return reply(previous,200,true);
    const key="approved/"+reference+".json";
    const item=await env.APPROVALS.get(key);
    if(!item||!item.version||item.size>8192)throw new Stop("check_approval",403);
    const file=await openObservation(parse(await item.text())).catch(()=>{throw new Stop("check_approval",403);});
    const {order}=file;
    if(file.reference!==reference||order.environment!=="workspace")throw new Stop("check_approval",403);
    const {issuedAt,before,cap,subject}=order;
    // Reissuing the same job with a later expiry cannot buy another report.
    // All roles serving a workspace share one write-once attempt journal.
    const lock="starts/"+recordPath(subject);
    async function pending(){
      const prior=await receipt(journal,file.reference);
      return prior?reply(prior,200,true):reply({status:"check_pending",reference,external_action_authorized:false},409,true);
    }
    if(await journal.get(lock))return pending();
    if(url.pathname==="/v1/status")return reply({status:"not_started"},404);
    if(env.ALLOW_OBSERVATIONS!=="true"||!env.RECORDS)throw new Stop("disabled",503);
    const costMicros=price(env.TASK_COST_MICROS);
    if(cap>price(env.MAX_OBSERVER_MICROS)||costMicros>cap)throw new Stop("check_budget",409);
    const checkWindow=()=>{
      const at=now();
      if(at<issuedAt||at>before-15000)throw new Stop("check_window",409);
    };
    checkWindow();
    // Missing evidence never creates a lease. Obtain one private snapshot
    // and retain its fingerprint before sending any command.
    const source=await env.RECORDS.fetch(new Request("https://records.internal/v1/read",{
      method:"POST",redirect:"error",headers:{"content-type":"application/json"},
      signal:AbortSignal.timeout(4500),body:JSON.stringify(subject)
    }));
    if(source.status===404)throw new Stop("await_record",409);
    if(!source.ok)throw new Stop("check_source",409);
    const record=await readJson(source,8192,parse);
    if(!acceptsRecord(subject,record))throw new Stop("check_source",409);
    const evidence=await recordDigest(subject,record);
    const session=await openWorkSession(env,send);
    if((await env.APPROVALS.get(key))?.version!==item.version)throw new Stop("check_approval",403);
    checkWindow();
    if(!await append(journal,lock,{reference,evidence,at:now(),before}))return pending();
    const report=await runObservation(session,file,record,{now,costMicros});
    if(!validReceipt(report)||!await append(journal,"receipts/"+reference+".json",report))return pending();
    return reply(report);
  }catch(e){
    if(e instanceof Stop)return reply({status:e.code},e.status);
    return reply({status:"check_service_and_journal"},503);
  }
}
const service={fetch:(request:Request,env:ObserverEnv)=>dispatch(request,env)};
export default service;
