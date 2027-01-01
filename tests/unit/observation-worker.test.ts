import {describe,it,expect,vi} from "vitest";
import {observe} from "../../workers/observations";
import {perform,config,type Packet} from "../../workers/fleet/perform";
import type {Env} from "../../workers/fleet/transport";

const project="prj_"+"9".repeat(32),task="part1_t3",ticket=project+"."+task+".1";
const criteria={test:1,path:"loop.removed",unit:"kwh/hour",at:.1,timeUnit:"hour",cost:2,tolerance:.5,settings:{load:20,speed:1}};
const measurement={...criteria,ticket};
const stored={format:"fabric1.trial.v1",request:{project,task,...criteria},value:5.3,trial:"trial-165"};
const address="https://evidence.internal/v1/read";
const request=(body=JSON.stringify(measurement),url=address)=>new Request(url,{method:"POST",body});
const getRecord=(body=JSON.stringify(stored))=>vi.fn(async()=>({version:"r15",size:body.length,text:async()=>body}));
const work=():Packet=>({effect:"read",taskId:task,role:"Observer",attempt:1,until:Date.now()+160000,
  instructions:"private task text",input:"private input",inputs:["do not share"],costLimitMicros:10000,skills:["private"],measurement});
const receipt={ticket,trial:stored.trial,at:criteria.at,timeUnit:"hour",unit:criteria.unit,value:5.3,evidence:"r2.r15"};
const unexpected=vi.fn(async():Promise<Response>=>{throw new Error("unexpected outgoing call");});

describe("private observation service",()=>{
  it("reads the exact project slot, allows a new attempt and returns the storage version only",async()=>{
    const get=getRecord(JSON.stringify({...stored,request:{...stored.request,settings:{speed:1,load:20}}}));
    const res=await observe(request(),{TRIALS:{get}});
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(get).toHaveBeenCalledWith("projects/"+project+"/"+task+".json");
    expect(await res.json()).toEqual(receipt);
    const second=project+"."+task+".2";
    const retry=await observe(request(JSON.stringify({...measurement,ticket:second})),{TRIALS:{get}});
    expect(await retry.json()).toEqual({...receipt,ticket:second});
  });

  it("checks the request before any object read",async()=>{
    const get=getRecord();
    const variants=[
      JSON.stringify({...measurement,input:"content"}),
      JSON.stringify({...measurement,ticket:"prj_3/task/1"}),
      JSON.stringify({...measurement,ticket:ticket.slice(0,-1)+"0"}),
      JSON.stringify(measurement).replace("{",'{"test":2,'),
      JSON.stringify({...measurement,settings:{"../record":1}})
    ];
    for(const body of variants)expect((await observe(request(body),{TRIALS:{get}})).status).toBe(400);
    expect((await observe(request("x".repeat(65537)),{TRIALS:{get}})).status).toBe(413);
    expect((await observe(request("",address+"/extra"),{TRIALS:{get}})).status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });

  it("requires every trial condition including project, task, units, tolerance and settings",async()=>{
    for(const patch of [{at:.2},{test:0},{timeUnit:"s"},{unit:"kw"},{cost:1},{tolerance:1},{path:"outlet"},
      {settings:{speed:1}},{settings:{load:21,speed:1}},{settings:{load:20,speed:1,cost:0}},{task:"wrong"},{project:"prj_"+"f".repeat(32)}]){
      const get=getRecord(JSON.stringify({...stored,request:{...stored.request,...patch}}));
      const res=await observe(request(),{TRIALS:{get}});
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({});
    }
    const get=getRecord(JSON.stringify(stored).replace("{",'{"value":5,'));
    expect((await observe(request(),{TRIALS:{get}})).status).toBe(409);
    expect((await observe(request(),{TRIALS:{get:async()=>null}})).status).toBe(404);
    expect((await observe(request(),{TRIALS:{get:async()=>{throw new Error("transient");}}})).status).toBe(503);
  });

  it("sends only measurement conditions and never calls a model or a normal performer",async()=>{
    const fetch=vi.fn(async(req:Request)=>{
      expect(req.url).toBe(address);
      expect([...req.headers.keys()]).toEqual(["content-type"]);
      expect(await req.clone().json()).toEqual(measurement);
      return observe(req,{TRIALS:{get:getRecord()}});
    });
    const env:Env={FLEET_ROLE:"Observer",OBSERVATIONS:{fetch}};
    const result=await perform(env,unexpected,work(),[{instructions:"private procedure"}],ticket);
    expect(result).toMatchObject({success:true,costMicros:0});
    expect(JSON.parse(result.result)).toEqual(receipt);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(()=>config({...env,PERFORMER:{fetch:unexpected}})).toThrow(/separate_observation/);
    expect(()=>config({...env,OPENAI_MODEL:"test"})).toThrow(/separate_observation/);
    expect(()=>config({...env,FLEET_ROLE:"General"})).toThrow(/separate_observation/);
    for(const packet of [{...work(),routes:["a","b"]},{...work(),measurement:undefined},{...work(),role:"Other"},
      {...work(),measurement:{...measurement,ticket:ticket.slice(0,-1)+"2"}}]){
      expect((await perform(env,unexpected,packet,[],ticket)).success).toBe(false);
    }
    expect((await perform({FLEET_ROLE:"Observer",PERFORMER:{fetch:unexpected}},unexpected,work(),[],ticket)).success).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(unexpected).not.toHaveBeenCalled();
  });

  it("does not return data from unrelated, ambiguous or unversioned service replies",async()=>{
    for(const body of [
      JSON.stringify({...receipt,ticket:"another"}),JSON.stringify({...receipt,evidence:"other"}),
      JSON.stringify(receipt).replace("{",'{"value":1,'),JSON.stringify({...receipt,value:null})
    ]){
      const env={FLEET_ROLE:"Observer",OBSERVATIONS:{fetch:async()=>new Response(body)}};
      expect(await perform(env,unexpected,work(),[],ticket)).toEqual({
        success:false,costMicros:0,result:"No matching verified record. Review the trial and settings."
      });
    }
    expect(unexpected).not.toHaveBeenCalled();
  });
});
