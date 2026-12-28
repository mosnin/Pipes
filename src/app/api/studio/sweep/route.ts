import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import {releaseKey} from "@/domain/studio/service";
import {sweepKey} from "@/domain/studio/sweep/plan";
import {sweepService} from "@/domain/studio/sweep/service";
import {commandSchema,taskSchema} from "@/domain/studio/sweep/types";
import {boundedJson} from "@/lib/api/body";
import {HttpError} from "@/lib/api/errors";
import {getWorkflowApp,ok,workflowError} from "@/lib/api/workflow";
import {classify,replayed,timeOperation,traceResponse} from "@/lib/cloud/monitoring";

const post=z.union([
  z.strictObject({release:releaseKey,quote:z.record(z.string(),z.unknown())}),
  z.strictObject({release:releaseKey,command:commandSchema}),
  z.strictObject({task:taskSchema})
]);
const query=z.union([
  z.strictObject({id:sweepKey,view:z.enum(["status","result","screening"]).default("status")}),
  z.strictObject({release:releaseKey.optional()})
]);

async function route(request:Request,write:boolean){
  let finish:ReturnType<typeof timeOperation>|undefined;
  try{
    if(write){
      if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/json")
        throw new HttpError(415,"json_required","Use JSON.");
      // Match the public origin checked by src/proxy.ts. Next's URL can
      // point at an internal listener when the request is forwarded.
      const url=new URL(request.url);
      const origin=request.headers.get("origin");
      const host=request.headers.get("x-forwarded-host")??request.headers.get("host")??url.host;
      const protocol=request.headers.get("x-forwarded-proto")??url.protocol.slice(0,-1);
      if(request.headers.get("sec-fetch-site")==="cross-site"||(origin&&origin!==protocol+"://"+host))
        throw new HttpError(403,"cross_site","Use the same site to edit a search.");
    }
    const {ctx,repositories}=await getWorkflowApp();
    finish=timeOperation(repositories.documents,ctx.workspaceId,"workspace");
    const api=sweepService(repositories);
    const input=write?parse(post,await boundedJson(request,96*1024)):undefined;
    const get=input?undefined:parse(query,Object.fromEntries(new URL(request.url).searchParams));
    const heavy=input&&("task" in input||("command" in input&&input.command.op==="confirm"));
    const result=get&&"id" in get&&get.view==="result";
    const rate=await repositories.rateLimits.consume({
      bucket:"cloud:"+ctx.workspaceId+":"+ctx.actorId+":"+(heavy?"simulation":result?"sweep-results":"sweep"),
      limit:heavy?12:result?15:120,windowSeconds:60,now:new Date().toISOString()
    });
    if(!rate.allowed)throw new HttpError(429,"rate_limited","Try again shortly.",{retryAfterSeconds:rate.retryAfterSeconds});
    const data=input?
      "quote" in input?(await api.plan(ctx,input.release,input.quote)).quote:
        "task" in input?await api.work(ctx,input.task):await api.command(ctx,input.release,input.command):
      get&&"id" in get?get.view==="result"?await api.verified(ctx,get.id):
        get.view==="screening"?await api.screening(ctx,get.id):await api.status(ctx,get.id):
      await api.history(ctx,get?.release);
    finish("ok",replayed(data));
    return traceResponse(request,ok(data));
  }catch(error){
    finish?.(classify(error));
    return traceResponse(request,workflowError(error));
  }
}

export function GET(request:Request){return route(request,false);}
export function POST(request:Request){return route(request,true);}
