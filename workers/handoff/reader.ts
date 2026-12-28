import {acceptsRecord,validLookup,type Subject} from "../../integrations/fabric1/observations.mjs";
import {checkedJson} from "../../src/domain/cloud/checked-json";
import {readJson,Stop} from "../fleet/transport";
import type {Store} from "../signals/reader";

export const recordPath=({project,task,attempt}:Subject)=>project+"/"+task+"/"+attempt+".json";
const reply=(status:number,value:unknown={})=>Response.json(value,{status,headers:{
  "cache-control":"no-store","x-content-type-options":"nosniff"
}});

// Only an internal service binding can look up one retained job record.
// No endpoint, target, projected time, caller credential or task text.
export async function lookup(request:Request,env:{SOURCE:Store}){
  if(request.method!=="POST"||request.url!=="https://records.internal/v1/read")return reply(404);
  try{
    const subject=await readJson(request,8192,s=>checkedJson(s,true));
    if(!validLookup(subject)||request.headers.has("authorization"))return reply(400);
    const object=await env.SOURCE.get("records/"+recordPath(subject));
    if(!object)return reply(404);
    if(object.size>8192||!/^[-A-Za-z0-9_]{1,90}$/.test(object.version))return reply(409);
    const record=checkedJson(await object.text(),true);
    return acceptsRecord(subject,record)?reply(200,record):reply(409);
  }catch(e){return reply(e instanceof Stop?e.status:503);}
}
const service={fetch:(request:Request,env:{SOURCE:Store})=>lookup(request,env)};
export default service;
