import {z} from "zod";
import {boundedJson} from "@/lib/api/body";
import {childTraceparent, TRACEPARENT_HEADER} from "./trace";
import {connectionsConfig} from "./connection-settings";
export {connectionsConfig};
import {basicAuth} from "./bus";
import type {AccessIssue,Block} from "@/domain/cloud/providers/access";
import {unchecked,type ReadProviders} from "@/domain/cloud/providers/check";

const tokenResponse=z.object({access_token:z.string().min(1).max(16_384),expires_in:z.number().positive().optional()});
const catalogue=z.object({toolkits:z.array(z.object({
  slug:z.string().min(1).max(160),kind:z.enum(["connect","instant"]),usable:z.boolean()
})).max(8_192)});
const audience="urn:admetos:connections";
const scope="connections:read";
type Environment=Record<string,string|undefined>;
type Dependencies={
  orgOfWorkspace:(workspace:string)=>Promise<string|null>;
  fetch:typeof fetch; now:()=>number;
};

/** Accounts checks the active installation when issuing this token. Connections
 * validates its signature and audience but cannot infer a later uninstall.
 * Mint and discard one credential for each decision, regardless of its TTL.
 * One catalog request checks all required toolkits for this version.
 * No actor parameter, personal connection, Instant usage or provider action. */
export function providerReader(env:Environment,deps:Dependencies):ReadProviders {
  const config=connectionsConfig(env);
  return async(workspace,req)=>{
    let phase:Block="workspace";
    const hold=(block:Block=phase)=>({...unchecked(req,workspace,deps.now(),block==="setup"||block==="workspace"?"unconfigured":"unknown"),block});
    if(!config)return hold("setup");
    const {issuer,target,id,secret}=config;
    const signal=AbortSignal.timeout(4_000);
    const get=(url:string,headers:Record<string,string>,body?:string)=>deps.fetch(url,{
      headers:{...headers,accept:"application/json",[TRACEPARENT_HEADER]:childTraceparent()},
      signal,redirect:"error",credentials:"omit",cache:"no-store",...(body?{method:"POST",body}:{method:"GET"})
    });
    try{
      const org=await deps.orgOfWorkspace(workspace);
      if(!org||!/^org_[A-Za-z0-9]{8,64}$/.test(org))return hold("workspace");
      for(let i=0;i<2;i++){
        phase="accounts";
        const at=deps.now();
        const grant=await get(issuer+"/oauth2/token",{
          authorization:basicAuth(id,secret),"content-type":"application/x-www-form-urlencoded"
        },new URLSearchParams({grant_type:"client_credentials",org,resource:audience,scope}).toString());
        if(!grant.ok){
          await grant.body?.cancel();
          return hold(grant.status===429?"busy":[400,401,403].includes(grant.status)?"denied":"accounts");
        }
        const {access_token:token}=tokenResponse.parse(await boundedJson(grant,32_768));
        if(signal.aborted)return hold();
        phase="catalog";
        const res=await get(target+"/v1/toolkits",{authorization:"Bearer "+token});
        if(res.status===401){
          await res.body?.cancel();if(i)return hold("refused");continue;
        }
        if(!res.ok){
          await res.body?.cancel();
          return hold(res.status===429?"busy":res.status===403?"refused":"catalog");
        }
        phase="invalid";
        const {toolkits}=catalogue.parse(await boundedJson(res,1_048_576));
        if(new Set(toolkits.map(k=>k.slug)).size!==toolkits.length)return hold();
        const catalog=new Map(toolkits.map(t=>[t.slug,t]));
        const usable:string[]=[],reasons:Record<string,AccessIssue>=Object.create(null);
        for(const name of req.tools){
          const entry=catalog.get(name);
          if(!entry)reasons[name]="absent";
          else if(entry.kind==="instant")reasons[name]="instant";
          else if(entry.usable)usable.push(name);
        }
        phase="changed";
        if(await deps.orgOfWorkspace(workspace)!==org)return hold();
        if(signal.aborted)return hold("expired");
        return {workspace,version:req.version,org,at,result:"checked",usable,...(Object.keys(reasons).length?{reasons}:{})};
      }
    }catch{return hold(signal.aborted?"expired":phase);}
    return hold();
  };
}

export const readProviders:ReadProviders=async(workspace,req)=>{
  const env=process.env;
  if(!connectionsConfig(env))return unchecked(req,workspace,Date.now(),"unconfigured");
  const {admetosStore}=await import("./server");
  return providerReader(env,{fetch,now:Date.now,orgOfWorkspace:id=>admetosStore(env).orgOfWorkspace(id)})(workspace,req);
};
