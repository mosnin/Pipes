// @vitest-environment node
import {expect,it,vi} from "vitest";
import {handleScreen} from "../../workers/sweep";
import type {Env,Net} from "../../workers/fleet/transport";
const env={FABRIC_MCP_URL:"https://fabric1.si/api/mcp",DISPATCH_SECRET:"s".repeat(40),FABRIC_WORKER_TOKEN:"p".repeat(32)};
const id="sw_"+"a".repeat(40),part=15,receipt="sp_"+"b".repeat(40);
const request=(args:unknown={id,part},key=env.DISPATCH_SECRET)=>new Request("https://relay.internal/screen",{
  method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+key},body:JSON.stringify(args)});
const accepted={state:"accepted",id,part,receipt,attempts:1};
const simulate=(result:object,settings:Env=env,inspect?:(req:Request)=>Promise<void>)=>handleScreen(request(),settings,async req=>{
  await inspect?.(req);
  return Response.json({id:1,jsonrpc:"2.0",result:{structuredContent:result}});
});

it("pins the input, operation and response on a direct binding",async()=>{
  const res=await simulate({...accepted,secret:"private"},env,async req=>{
    expect(req.url).toBe(env.FABRIC_MCP_URL+"?profile=screen");
    expect(req.redirect).toBe("error");
    expect((await req.json()).params).toEqual({name:"screen_sweep",arguments:{id,part}});
  });
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toEqual({...accepted,replayed:false});
  const busy=await simulate({state:"busy",part,id,retryAt:Date.now()+55_000,attempts:2});
  expect(busy.status).toBe(202);
  expect(Number(busy.headers.get("retry-after"))).toBeGreaterThan(0);
  for(const v of [{id:"other"},{part:14},{attempts:0},{receipt:"unexpected"}])
    expect((await simulate({...accepted,...v})).status).toBe(502);
});
it("uses a short-lived Admetos binding and propagates only the reviewed mandate",async()=>{
  const mandate="mnd_"+"a".repeat(26);
  const settings={...env,FABRIC_MCP_URL:"https://admetos.si/mcp/engineering",
    CREDENTIALS:{fetch:async()=>Response.json({access_token:"temporary-agent-key",mandate})}};
  const res=await simulate(accepted,settings,async req=>{
    expect(req.url).toEqual(settings.FABRIC_MCP_URL);
    expect(req.headers.get("authorization")).toBe("Bearer temporary-agent-key");
    expect((await req.json()).params).toEqual({name:"admetos_call",arguments:{name:"pipes_screen_sweep",arguments:{id,part},mandate}});
  });
  expect(res.status).toBe(200);
});
it("cannot route arbitrary input, leak upstream failures or retry automatically",async()=>{
  const net=vi.fn<Net>(async()=>new Response("sensitive",{status:429,headers:{"retry-after":"9"}}));
  for(const args of [{part,id,body:{}},{id,part:-1},{id,part:192},{id,part:0.1},{id:"sw_test",part},{id,part,tool:"run_experiment"}]){
    expect((await handleScreen(request(args),env,net)).status).toBe(400);
  }
  expect((await handleScreen(request(undefined,"wrong"),env,net)).status).toBe(401);
  expect((await handleScreen(request(),{...env,FABRIC_MCP_URL:"http://untrusted.local/api/mcp"},net)).status).toBe(503);
  expect(net).not.toHaveBeenCalled();
  const res=await handleScreen(request(),env,net);
  expect(res.status).toBe(429);expect(res.headers.get("retry-after")).toBe("9");
  expect(await res.text()).not.toMatch(/sensitive/);
  expect(net).toHaveBeenCalledTimes(1);
});
