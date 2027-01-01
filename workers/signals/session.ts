import {contract} from "../../integrations/fabric1/assignment.mjs";
import type {WorkSession} from "../../integrations/fabric1/signals.mjs";
import {sha256Hex} from "../../src/domain/runs/version";
import {checkedJson} from "../../src/domain/cloud/checked-json";
import {identity,object,readJson,Stop,type Data,type Env,type Net} from "../fleet/transport";

// Bound to work_project's complete input and annotations. CI rebuilds this
// from live discovery. A new contract needs an explicit deployment decision.
export const workContract="9481d3026bdeff6f32342704d0771bbe7e6f60794ddd5e90d37371485d967cb3";

export async function openWorkSession(env:Env,send:Net):Promise<WorkSession>{
  const {url,managed,token,mandate}=await identity(env);
  if(!managed){
    // A filtered profile can hide authority. Direct grants must be restricted
    // at issuance, independent of what the worker is willing to call.
    url.search="";
  }
  if((managed&&!mandate)||token===env.DISPATCH_SECRET||token.length>8192)throw new Stop("check_identity",503);
  let seq=0;
  async function rpc(method:string,params:Data){
    const id=++seq;
    const response=await send(new Request(url,{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(9000),
      headers:{"content-type":"application/json",accept:"application/json, text/event-stream",authorization:"Bearer "+token},
      body:JSON.stringify({jsonrpc:"2.0",id,method,params})
    }));
    if(!response.ok){
      if(response.status===429)throw new Stop("backoff",429);
      if(response.status>=500)throw new Stop("service_unavailable",503);
      throw new Stop("grant_denied",403);
    }
    const body=await readJson(response,262144,checkedJson);
    if(body.id!==id||body.jsonrpc!=="2.0"||body.error||!object(body.result)||
      body.result.isError||JSON.stringify(body.result).includes(token))throw new Stop("reply_refused",409);
    return body.result;
  }
  const name="work_project";
  const lookup=await (managed?rpc("tools/call",{name:"admetos_describe",arguments:{name:"pipes_"+name}}):rpc("tools/list",{}));
  const tool=managed?lookup.structuredContent:
    Array.isArray(lookup.tools)&&lookup.tools.length===1&&!Object.hasOwn(lookup,"nextCursor")?lookup.tools[0]:null;
  if(!object(tool)||(managed?(tool.name!=="pipes_"+name||tool.app!=="pipes"):tool.name!==name))
    throw new Stop("check_grant",409);
  let matches=false;
  try{matches=await sha256Hex(contract(tool))===workContract;}catch{matches=false;}
  if(!matches)throw new Stop("check_contract",409);
  return {
    tools:async()=>[{name,inputSchema:tool.inputSchema}],
    call:async(key,args)=>{
      if(key!==name||!["claim","report"].includes(String(args.op)))throw new Stop("not_assigned",403);
      return rpc("tools/call",managed?{name:"admetos_call",arguments:{name:"pipes_"+name,arguments:args,mandate}}:{name,arguments:args});
    }
  };
}
