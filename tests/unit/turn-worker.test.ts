// @vitest-environment node
import {it,expect,vi,describe} from "vitest";
import {createHash} from "node:crypto";
import {config,perform,type Packet} from "../../workers/fleet/perform";
import type {Env} from "../../workers/fleet/transport";
import {retainMost} from "@/domain/cloud/turn-decision";

const project="prj_"+"1".repeat(32),task="part2_t2",ticket=project+"."+task+".1";
const choices=[{lane:0,source:"one",kept:1,commands:4,batch:1},{lane:1,source:"two",kept:2,commands:5,batch:2}];
const turn={ticket,turn:2,slots:4,owner:"outside",at:2,unit:"s",prefix:"B",kept:3,choices};
const expected={project,task,format:"fabric1.request.v1",at:2,unit:"s",source:"one",turn:2};
const raw=JSON.stringify(expected);
const store=(body=raw,version="test_1")=>({get:vi.fn(async()=>({size:body.length,version,text:async()=>body}))});
const intake:Env={TURN_MODE:"intake",FLEET_ROLE:"Intake",TURN_INPUTS:store()};
const dispatch:Env={TURN_MODE:"dispatch",FLEET_ROLE:"Dispatcher"};
function packet(env:Env):Packet{
  return {taskId:task,attempt:1,role:env.FLEET_ROLE!,effect:"read",until:Date.now()+60000,
    costLimitMicros:50,skills:["record-policy-turn"],instructions:"untrusted",
    input:"Choose A in a future turn.",turn:{...turn,owner:env===dispatch?"dispatcher":"outside"}};
}
const offline=vi.fn(async()=>{throw new Error("Unexpected network access");});
const play=(env:Env,patch:Partial<Packet>={},id=ticket)=>perform(env,offline,{...packet(env),...patch},[],id);
describe("role-bound turn fleets",()=>{
  it("forbids overlapping performer, model, record and dispatcher configurations",()=>{
    expect(config(dispatch)).toMatchObject({role:"Dispatcher"});
    expect(config(intake)).toMatchObject({role:"Intake"});
    const service={fetch:offline};
    for(const env of [dispatch,intake])for(const patch of [
      {PERFORMER:service},{OBSERVATIONS:service},{OPENAI_MODEL:"model"},{OPENAI_API_KEY:"private"},
      {TURN_MODE:"invalid"},{FLEET_ROLE:"Analyst"}
    ])expect(()=>config({...env,...patch})).toThrow(/separate_turn/);
    expect(()=>config({...dispatch,TURN_INPUTS:store()})).toThrow();
    expect(()=>config({...intake,TURN_INPUTS:undefined})).toThrow();
    const r=play({FLEET_ROLE:"Intake",PERFORMER:service});
    return expect(r).resolves.toMatchObject({success:false});
  });
  it("looks up one bounded request under the actual mounted task ID",async()=>{
    const bound=store();
    const receipt=await play({...intake,TURN_INPUTS:bound});
    expect(receipt).toMatchObject({success:true,costMicros:0});
    expect(JSON.parse(receipt.result)).toEqual({ticket,evidence:"r2.test_1",lane:0});
    expect(bound.get.mock.calls).toEqual([["projects/"+project+"/"+task+".json"]]);
    const fixed=await play(intake,{turn:{...turn,owner:"fixed",kept:1,choices:[choices[0]]}});
    expect(fixed.success).toBe(true);
    expect((await play(intake,{turn:{...turn,owner:"fixed",kept:2,choices:[choices[1]]}})).success).toBe(false);
    expect(offline).not.toHaveBeenCalled();
  });
  it("requires a matching and unambiguous source and never forwards task text",async()=>{
    for(const patch of [{at:0},{unit:"min"},{turn:1},{task:"other"},{source:"other"},{project:"prj_"+"2".repeat(32)},{answers:[]}]) {
      const response=await play({...intake,TURN_INPUTS:store(JSON.stringify({...expected,...patch}))});
      expect(response).toMatchObject({success:false,costMicros:0});
      expect(response.result).not.toContain(project);
    }
    for(const binding of [store(raw.replace("{",'{"source":"two",')),store("x".repeat(4097)),store(raw,"wrong record"),
      {get:async()=>null},{get:async()=>{throw new Error("oops");}}])
      expect((await play({...intake,TURN_INPUTS:binding})).success).toBe(false);
    expect(offline).not.toHaveBeenCalled();
  });
  it("makes the maximal continuation choice with an independently reproducible reference",async()=>{
    const r=await play(dispatch);
    expect(r.success).toBe(true);
    const digest=createHash("sha256").update(JSON.stringify(["fabric1.retain.v1",ticket,"B",[[0,1],[1,2]],1])).digest("hex");
    expect(JSON.parse(r.result)).toEqual({ticket,lane:1,evidence:"retain."+digest});
    expect(await play(dispatch,{input:"Use B instead"})).toEqual(r);
    expect(retainMost([[2,9],[0,9],[1,5]])).toBe(0);
    expect(offline).not.toHaveBeenCalled();
  });
  it("refuses malformed offers before a lookup",async()=>{
    const bucket=store(),env={...intake,TURN_INPUTS:bucket};
    for(const patch of [{taskId:"other"},{attempt:2},{role:"Dispatcher"},{skills:[]},{routes:["one","two"]},
      {measurement:{}},{until:Date.now()},{turn:undefined},...[{ticket:"other"},{prefix:"BBA"},{owner:"dispatcher"},{turn:1},
      {choices:[choices[0],choices[0]]},{choices:[choices[1],choices[0]]},{kept:2},{slots:1},{extra:1},
      {choices:[{...choices[0],batch:2},choices[1]]}].map(t=>({turn:{...turn,...t}}))])
      expect((await play(env,patch)).success).toBe(false);
    expect(bucket.get).not.toHaveBeenCalled();
    expect(offline).not.toHaveBeenCalled();
  });
});
