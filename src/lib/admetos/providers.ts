import {z} from "zod";
import {boundedJson} from "@/lib/api/body";
import {childTraceparent, TRACEPARENT_HEADER} from "./trace";
import {connectionsConfig} from "./connection-settings";
export {connectionsConfig};
import {basicAuth, BusTokenCache} from "./bus";
import {unchecked,type ReadProviders} from "@/domain/cloud/providers/check";

const tokenResponse=z.object({access_token:z.string().min(1).max(16_384),expires_in:z.number().positive().optional()});
const catalogue=z.object({toolkits:z.array(z.object({
  slug:z.string().min(1).max(160),kind:z.enum(["connect","instant"]),usable:z.boolean()
})).max(8_192)});
const cache=new BusTokenCache();
const audience="urn:admetos:connections";
const scope="connections:read";
type Environment=Record<string,string|undefined>;
type Dependencies={
  orgOfWorkspace:(workspace:string)=>Promise<string|null>;
  fetch:typeof fetch; now:()=>number; cache:BusTokenCache;
};

/** Only the machine token is reusable. Re-read the catalog on every decision.
 * No actor parameter, personal connection, Instant usage or provider action. */
export function providerReader(env:Environment,deps:Dependencies):ReadProviders {
  const config=connectionsConfig(env);
  return async(workspace,req)=>{
    const hold=(reason:"unconfigured"|"unknown"="unknown")=>unchecked(req,workspace,deps.now(),reason);
    if(!config)return hold("unconfigured");
    const {issuer,target,id,secret}=config;
    const signal=AbortSignal.timeout(4_000);
    const get=(url:string,headers:Record<string,string>,body?:string)=>deps.fetch(url,{
      headers:{...headers,accept:"application/json",[TRACEPARENT_HEADER]:childTraceparent()},
      signal,redirect:"error",credentials:"omit",cache:"no-store",...(body?{method:"POST",body}:{method:"GET"})
    });
    try{
      const org=await deps.orgOfWorkspace(workspace);
      if(!org||!/^org_[A-Za-z0-9]{8,64}$/.test(org))return hold("unconfigured");
      const key=JSON.stringify([issuer,id,org,audience,target,scope]);
      for(let i=0;i<2;i++){
        let token=deps.cache.get(key,deps.now());
        if(!token){
          const res=await get(issuer+"/oauth2/token",{
            authorization:basicAuth(id,secret),"content-type":"application/x-www-form-urlencoded"
          },new URLSearchParams({grant_type:"client_credentials",org,resource:audience,scope}).toString());
          if(!res.ok){await res.body?.cancel();return hold();}
          const data=tokenResponse.parse(await boundedJson(res,32_768));
          token=data.access_token;
          if(data.expires_in)deps.cache.set(key,token,deps.now()+Math.min(data.expires_in,300)*1000);
        }
        const at=deps.now();
        const res=await get(target+"/v1/toolkits",{authorization:"Bearer "+token});
        if(res.status===401){
          deps.cache.evict(key);await res.body?.cancel();continue;
        }
        if(!res.ok){await res.body?.cancel();return hold();}
        const {toolkits}=catalogue.parse(await boundedJson(res,1_048_576));
        if(new Set(toolkits.map(k=>k.slug)).size!==toolkits.length)return hold();
        const allowed=new Set(toolkits.filter(k=>k.kind==="connect"&&k.usable).map(k=>k.slug));
        if(signal.aborted||await deps.orgOfWorkspace(workspace)!==org)return hold();
        return {workspace,version:req.version,org,at,result:"checked",usable:req.tools.filter(t=>allowed.has(t))};
      }
    }catch{/* Omit provider response text, tokens and internal errors. */}
    return hold();
  };
}

export const readProviders:ReadProviders=async(workspace,req)=>{
  const env=process.env;
  if(!connectionsConfig(env))return unchecked(req,workspace,Date.now(),"unconfigured");
  const {admetosStore}=await import("./server");
  return providerReader(env,{fetch,cache,now:Date.now,orgOfWorkspace:id=>admetosStore(env).orgOfWorkspace(id)})(workspace,req);
};
