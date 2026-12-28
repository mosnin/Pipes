import {authorized,connectScreen,integer,readJson,Stop,type Env,type Net} from "../fleet/transport";

const reply=(data:unknown,status=200,retry?:number)=>Response.json(data,{
  status,headers:{"cache-control":"no-store","x-content-type-options":"nosniff",...(retry?{"retry-after":String(retry)}:{})}
});

/** Private, operator-invoked relay for a single group. No model keys, user
 * input, queue mutation, background polling, or client-provided tool names. */
export async function handleScreen(req:Request,env:Env,send:Net=r=>fetch(r)){
  try{
    const url=new URL(req.url);
    if(url.pathname!=="/screen"||url.search)throw new Stop("not_found",404);
    if(req.method!=="POST")throw new Stop("method_not_allowed",405);
    authorized(req,env);
    if(req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")
      throw new Stop("expected_json",415);
    const input=await readJson(req,512);
    const {id,part}=input;
    if(Object.keys(input).length!==2||typeof id!=="string"||!/^sw_[0-9a-f]{40}$/.test(id)||!integer(part,0,191))
      throw new Stop("invalid_group",400);
    const run=await connectScreen(env,send);
    const r=await run(id,part);
    if(r.id!==id||r.part!==part||!integer(r.attempts,1,Number.MAX_SAFE_INTEGER))throw new Stop("mismatched_response");
    const attempts=r.attempts;
    if(r.state==="busy"&&integer(r.retryAt,1,Number.MAX_SAFE_INTEGER))
      return reply({state:"busy",id,part,attempts,retryAt:r.retryAt},202,Math.max(1,Math.min(90,Math.ceil((r.retryAt-Date.now())/1000))));
    if(r.state!=="accepted"||typeof r.receipt!=="string"||!/^sp_[0-9a-f]{40}$/.test(r.receipt))
      throw new Stop("invalid_receipt");
    return reply({id,part,attempts,state:"accepted",receipt:r.receipt,replayed:r.replayed===true});
  }catch(err){
    const failure=err instanceof Stop?err:new Stop("unavailable",503);
    return reply({error:failure.code},failure.status,failure.retry);
  }
}
const worker={fetch:(request:Request,env:Env)=>handleScreen(request,env)};
export default worker;
