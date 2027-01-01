import {z} from "zod";
import {readJson,Stop} from "../fleet/transport";
import {checkedJson} from "../../src/domain/cloud/rule";

export const requestReading=z.strictObject({
  ticket:z.string().regex(/^prj_[a-f0-9]{32}\.[A-Za-z][a-zA-Z0-9_-]{0,47}\.[1-4]$/),
  expected:z.string().regex(/^frc_[a-f0-9]{64}$/),path:z.string().min(1).max(1024),
  unit:z.string().max(80),timeUnit:z.string().max(80),
  issuedAt:z.number().int().positive(),expires:z.number().int().positive()
});
export const instrumentSample=requestReading.omit({issuedAt:true,expires:true}).extend({
  format:z.literal("fabric1.instrument.v1"),value:z.number(),atMs:z.number().int().positive()
});
export const reading=instrumentSample.pick({ticket:true,unit:true,value:true,atMs:true})
  .extend({record:z.string().regex(/^r2\.[A-Za-z0-9_-]{1,90}$/)});
export type Store={get:(key:string)=>Promise<{version:string;size:number;text:()=>Promise<string>}|null>};
const reply=(status:number,body:unknown={})=>Response.json(body,{status,headers:{"cache-control":"no-store","x-content-type-options":"nosniff"}});

// Internal-only service. Store one acquisition per exact ticket, outside the
// Worker that holds the Fabric1 grant. The bucket belongs to one workspace.
export async function acquire(request:Request,env:{INSTRUMENTS:Store},
  now=Date.now,wait:(ms:number)=>Promise<void>=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  if(request.method!=="POST"||request.url!=="https://signals.internal/v1/read")return reply(404);
  try{
    const parsed=requestReading.safeParse(await readJson(request,8192,checkedJson));
    if(!parsed.success)return reply(400);
    const q=parsed.data;
    if(q.issuedAt>now()||q.expires<=now()||q.expires-q.issuedAt>61_000)return reply(409);
    const [project,task,attempt]=q.ticket.split(".");
    const key="samples/"+project+"/"+task+"/"+attempt+".json";
    for(const delay of [0,200,500,900,1400]){
      if(now()+delay>=q.expires)return reply(409);
      if(delay)await wait(delay);
      const object=await env.INSTRUMENTS.get(key);
      if(!object)continue;
      if(object.size>8192||!/^[-A-Za-z0-9_]{1,90}$/.test(object.version))return reply(409);
      const stored=instrumentSample.safeParse(checkedJson(await object.text()));
      if(!stored.success)return reply(409);
      const s=stored.data;
      if(s.ticket!==q.ticket||s.path!==q.path||s.expected!==q.expected||s.timeUnit!==q.timeUnit||
        s.unit!==q.unit||s.atMs>now()||now()>=q.expires)return reply(409);
      if(s.atMs<q.issuedAt)continue;
      return reply(200,{ticket:q.ticket,unit:s.unit,value:s.value,atMs:s.atMs,record:"r2."+object.version});
    }
    return reply(404);
  }catch(e){return reply(e instanceof Stop?e.status:503);}
}
const service={fetch:(request:Request,env:{INSTRUMENTS:Store})=>acquire(request,env)};
export default service;
