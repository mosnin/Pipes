// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { convexWorld } from "../support/convex-world";
import { correctionRepos, person, refundFlow } from "../support/run-corrections";
import { catalog } from "@/domain/cloud/catalog";
import {queue} from "@/domain/cloud/overview";
import { projects } from "@/domain/cloud/projects";
import { planOf, type PlanInput } from "@/domain/cloud/plan";
import { createRunService } from "@/domain/runs/service";
import { providerReader, connectionsConfig } from "@/lib/admetos/providers";
import { decisionOf } from "@/domain/cloud/providers/guard-metrics";
import { type ReadProviders } from "@/domain/cloud/providers/check";
import { createSwitchService } from "@/domain/rails/switches";

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});
const org="org_Fixture7";
const input:PlanInput={name:"Release evidence",goal:"Retain a local copy while delivering a release",tasks:[
  {id:"review",title:"Approve delivery",kind:"approval",costMicros:0,failureRate:0},
  {id:"delivery",title:"Send release",role:"Publisher",instructions:"Controlled evidence",needs:["review"],effect:"external",toolkit:"github",costMicros:60,failureRate:0},
  {id:"archive",title:"Record locally",role:"Archivist",failureRate:0,costMicros:10}
]};
async function setup(db:boolean,plan=input){
  const dbState=db?await convexWorld():undefined;
  const owner=dbState?.owner??person;
  const repos=dbState?.repos??correctionRepos(refundFlow).repos;
  const workspaceId=owner.workspaceId as Id<"workspaces">;
  if(dbState)await dbState.t.run(ctx=>ctx.db.patch(workspaceId,{admetosOrgId:org}));
  let allowed=true,calls=0,age=0;
  let interrupt:(()=>Promise<void>)|undefined;
  const readProviders:ReadProviders=async(workspace,req)=>{
    calls++;
    expect(workspace).toBe(workspaceId);
    expect(req.tools).toEqual(["github"]);
    await interrupt?.();
    return {workspace,version:req.version,at:Date.now()-age,usable:allowed?["github"]:[],org,result:"checked"};
  };
  const runtime={repos,runs:createRunService(repos),now:Date.now,readProviders};
  const versions=catalog(runtime),jobs=projects(runtime);
  const v=await versions.draft(owner,{plan});
  const evaluation=await versions.evaluateVersion(owner,v.id);
  await versions.review(owner,v.id,"publish",evaluation.id);
  const {id}=await jobs.start(owner,v.id,"Release notes","setup");
  const send=(cmd:object,key:string)=>jobs.execute(owner,id,cmd,key);
  const detail=()=>jobs.detail(owner,id);
  return {owner,repos,send,detail,dbState,workspaceId,get calls(){return calls;},
    enable:(state:boolean)=>allowed=state,delay:(ms:number)=>age=ms,onRead:(fn:()=>Promise<void>)=>interrupt=fn};
}
const approve={op:"decide",taskId:"review",approve:true,result:"Decision A"};
const pick={op:"claim",taskId:"delivery"};
const begin={op:"begin",taskId:"delivery",attempt:1};
const finish={op:"report",taskId:"delivery",attempt:1,costMicros:40,success:true,result:"Receipt 31"};
describe.each([false,true])("provider gates on transactional storage %s",db=>{
  it("scans past a held role without disclosing its restrictions and retries after thirty seconds",async()=>{
    const s=await setup(db);
    const {repos,owner}=s;
    await s.send(approve,"grant");
    const offer=(at:number,list:string[])=>queue(repos,owner,at,"Publisher",5,false,false,undefined,false,list);
    expect((await offer(Date.now(),[])).ready).toEqual([]);
    expect((await s.send({op:"claim",role:"Publisher"},"no-connector")).change.type).toBe("idle");
    expect((await s.send({...pick,toolkits:[]},"unsupported")).change.type).toBe("idle");
    const before=await offer(Date.now(),["github"]);
    expect(before.ready).toHaveLength(1);
    expect(JSON.stringify(before)).not.toMatch(/restrictions|github|pools/);
    s.enable(false);
    const refusal=await s.send(pick,"test");
    const at=refusal.change.connection!.at;
    expect((await s.send({op:"claim",role:"Publisher",toolkits:["github"]},"retry")).change.type).toBe("idle");
    expect((await offer(at+29999,["github"])).ready).toEqual([]);
    expect((await offer(at+30000,["github"])).ready).toHaveLength(1);
    expect((await queue(repos,owner,at,"Archivist")).ready).toHaveLength(1);
    expect(s.calls).toBe(1);
  });
  it("records removal, allows unrelated work and requires a fresh check before release",async()=>{
    const s=await setup(db);
    await s.send(approve,"approve");
    expect(s.calls).toBe(0);
    s.enable(false);
    const blocked=await s.send(pick,"missing");
    expect(blocked.change).toMatchObject({type:"connection_hold",connection:{status:"unavailable",stage:"claim"}});
    expect(decisionOf(blocked)).toEqual({stage:"claim",granted:0,stopped:true,missing:1,unverified:0});
    expect(blocked.work).toBeUndefined();
    expect((await s.detail()).project.work.delivery).toMatchObject({phase:"pending",attempt:0,charged:0});
    const control=await s.send({op:"claim"},"other");
    expect(control.work?.taskId).toBe("archive");
    await s.send({...finish,taskId:"archive",costMicros:1},"local");
    s.enable(true);
    const reserved=await s.send(pick,"claim");
    expect(reserved.work).toBeUndefined();
    expect(reserved.reservation).toMatchObject({taskId:"delivery",toolkit:"github",next:"begin"});
    await expect(s.send(finish,"skip")).rejects.toMatchObject({code:"conflict"});
    s.enable(false);
    await expect(s.send({...finish,success:false},"charge")).rejects.toMatchObject({code:"conflict"});
    const denied=await s.send(begin,"deny");
    expect(decisionOf(denied)).toMatchObject({stage:"begin",stopped:true,missing:1});
    expect(denied.change).toMatchObject({type:"connection_hold",connection:{status:"unavailable",stage:"begin"}});
    const until=(await s.detail()).project.work.delivery.until;
    expect((await s.send({...begin,op:"renew",leaseSeconds:600},"extend")).change.type).toBe("connection_hold");
    expect((await s.detail()).project.work.delivery.until).toBe(until);
    s.enable(true);
    const count=s.calls;
    expect(await s.send(begin,"deny")).toMatchObject({replayed:true,change:denied.change});
    expect(s.calls).toBe(count);
    const started=await s.send(begin,"resume");
    expect(started.work).toMatchObject({instructions:"Controlled evidence",toolkit:"github"});
    expect((await s.send(begin,"resume")).work).toBeUndefined();
    expect((await s.send(pick,"claim")).work).toBeUndefined();
    await expect(s.send(begin,"twice")).rejects.toMatchObject({code:"conflict"});
    s.enable(false);
    expect((await s.send(finish,"write")).change.type).toBe("completed");
    expect((await s.detail()).info).toMatchObject({state:"completed",spent:41});
  });
  it("rejects grants supplied inside commands, rejects stale reads, and handles duplicate starts",async()=>{
    const s=await setup(db);
    await s.send(approve,"review");
    await expect(s.send({...pick,providers:{usable:["github"]}},"forged")).rejects.toMatchObject({code:"bad_request"});
    s.delay(6000);
    if(db)await expect(s.send(pick,"old")).rejects.toMatchObject({code:"not_allowed"});
    else expect((await s.send(pick,"old")).change.connection?.status).toBe("stale");
    s.delay(0);
    await s.send(pick,"take");
    const results=await Promise.all(Array.from({length:8},()=>s.send(begin,"once")));
    expect(results.filter(x=>!!x.work)).toHaveLength(1);
    expect(results.filter(x=>x.replayed)).toHaveLength(7);
  });
});

it("rechecks the workspace stop and organization while the network answer is in flight",async()=>{
  for(const change of ["org","pause"]){
    const s=await setup(true);
    await s.send(approve,"approve");
    await s.send(pick,"reserve");
    s.onRead(async()=>{
      if(change==="org")await s.dbState!.t.run(ctx=>ctx.db.patch(s.workspaceId,{admetosOrgId:"org_Fixture9"}));
      else await createSwitchService(s.repos).set(s.workspaceId,{scope:"workspace",targetId:s.workspaceId,mode:"pause",setBy:s.owner.userId});
    });
    await expect(s.send(begin,"start")).rejects.toMatchObject({code:change==="org"?"not_allowed":"kill_switch"});
    expect((await s.detail()).project.work.delivery.begunAt).toBeUndefined();
  }
});
it("reaches a guarded read once, preserves its receipt, and withholds work on every replay",async()=>{
  const s=await setup(true,{...input,tasks:[{id:"delivery",title:"Check the release",toolkit:"github",failureRate:0}]});
  const first=await s.send(pick,"once");
  expect(first.work?.toolkit).toBe("github");
  expect(first.reservation).toBeUndefined();
  await expect(s.send(begin,"invalid")).rejects.toMatchObject({code:"conflict"});
  s.enable(false);
  const replay=await s.send(pick,"once");
  expect(replay.replayed).toBe(true);
  expect(replay.work).toBeUndefined();
  expect((await s.send({...begin,op:"renew"},"keep")).change.type).toBe("connection_hold");
});
it("rejects incompatible links before design approval",()=>{
  for(const override of [{toolkit:"/path"},{toolkit:"app:credentials"},{toolkit:"foo.bar"},{kind:"approval"}])
    expect(()=>planOf({...input,tasks:[{id:"op",title:"Action",toolkit:"github",...override}]})).toThrow();
});
const env={NODE_ENV:"production",ADMETOS_CLIENT_ID:"pipes",ADMETOS_CLIENT_SECRET:"test-only",
  ADMETOS_ISSUER:"https://issuer.example.test",ADMETOS_CONNECTIONS_URL:"https://resources.example.test"};
const req={tools:["github","slack","weather"],version:"release1"};
const catalogRows=[
  {slug:"github",kind:"connect",usable:true,name:"Private title"},
  {slug:"slack",kind:"connect",usable:false},
  {slug:"weather",kind:"instant",usable:true},
  {slug:"unrelated",kind:"connect",usable:true}
];
const token=()=>Response.json({access_token:"fixture",expires_in:120});
const table=()=>Response.json({toolkits:catalogRows});
it("uses only product-scoped catalog reads, keeps the machine token private and never caches grant state",async()=>{
  const ops:string[]=[];
  const responses=[token(),table(),token(),new Response(null,{status:401}),token(),Response.json({toolkits:[]}),token(),table()];
  const read=providerReader(env,{now:()=>9012,orgOfWorkspace:async id=>id==="w1"?org:"org_Fixture9",
    fetch:async(url,options)=>{
      ops.push(String(url));
      expect(options?.redirect).toBe("error");
      expect(options?.cache).toBe("no-store");
      if(String(url).includes("/token")){
        expect(options?.method).toBe("POST");
        const args=new URLSearchParams(String(options?.body));
        expect(Object.fromEntries(args)).toEqual({org:ops.length>6?"org_Fixture9":org,scope:"connections:read",resource:"urn:admetos:connections",grant_type:"client_credentials"});
      }else{
        expect(options?.method).toBe("GET");
        expect(new Headers(options?.headers).get("authorization")).toBe("Bearer fixture");
      }
      return responses.shift()!;
    }});
  const first=await read("w1",req);
  expect(first).toEqual({version:req.version,workspace:"w1",org,result:"checked",usable:["github"],reasons:{weather:"instant"},at:9012});
  expect((await read("w1",req)).usable).toEqual([]);
  expect((await read("w2",req)).org).toBe("org_Fixture9");
  const t=env.ADMETOS_ISSUER+"/oauth2/token",c=env.ADMETOS_CONNECTIONS_URL+"/v1/toolkits";
  expect(ops).toEqual([t,c,t,c,t,c,t,c]);
});
it("fails closed on account changes, transport errors, duplicate slugs, invalid bodies and unsafe origins",async()=>{
  for(const prefix of ["http://127.0.0.1","https://user@host.test","https://host.test/path"]){
    expect(connectionsConfig({...env,ADMETOS_CONNECTIONS_URL:prefix}),prefix).toBeNull();
  }
  for(const mode of ["swap","duplicate","html","oversized","bad","offline","denied","unlinked","empty"]){
    let count=0;
    const reader=providerReader(mode==="empty"?{}:env,{now:Date.now,
      orgOfWorkspace:async()=>mode==="unlinked"?null:mode==="swap"&&count?"org_Fixture9":org,
      fetch:async()=>{
        if(++count===1)return token();
        if(mode==="duplicate")return Response.json({toolkits:[...catalogRows,catalogRows[0]]});
        if(mode==="html")return new Response("<html>unknown</html>");
        if(mode==="oversized")return new Response(" ".repeat(1048577)+JSON.stringify({toolkits:[]}));
        if(mode==="bad")return Response.json({toolkits:[{kind:"connect",slug:"github",usable:"yes"}]});
        if(mode==="offline")throw new Error("private upstream details");
        if(mode==="denied")return new Response(null,{status:403});
        return table();
      }});
    const got=await reader("w1",req);
    expect(got.result,mode).toBe(["empty","unlinked"].includes(mode)?"unconfigured":"unknown");
    expect(got.usable).toEqual([]);
    if(got.result==="unconfigured")expect(count).toBe(0);
  }
});
