// @vitest-environment node
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {connectionCase} from "@/domain/cloud/providers/fixture";
import { describe,expect,it,vi } from "vitest";
import { createSample } from "@/app/preview/sample";
import { exampleTools } from "@/app/preview/delivery";
import { chain,impactOf,requiredTools,snapshot,type Source,type Snapshot } from "@/domain/cloud/providers/impact";
import type { ReadProviders } from "@/domain/cloud/providers/check";
import { planOf } from "@/domain/cloud/plan";
import type { Version } from "@/domain/cloud/records";
import { checklistLimit } from "@/domain/cloud/operate";
import type { Project } from "@/domain/cloud/runtime";
import { inspectConnections } from "@/lib/admetos/inspection";
import { convexWorld } from "../support/convex-world";

async function setup(){
  const sample=createSample({id:"test",name:"Space",seed:"empty"});
  const version=sample.exampleDelivery();
  const {plan,hierarchy}=await sample.read("/?version="+version) as Version;
  const source={plan,hierarchy,version};
  const check=async(id?:string)=>sample.read("/?connections&"+(id?"project="+id:"version="+version)) as Promise<Snapshot>;
  const basis=await check();
  return {sample,version,source,basis,check};
}

describe("Dependency propagation, minimal repairs and nested paths",()=>{
  it("explains each downstream hold without following skipped exits, sharing results through wait edges or rerouting",async()=>{
    const {source,basis}=await setup();
    expect(basis.tools.map(t=>t.name)).toEqual(exampleTools);
    expect(source.hierarchy?.frames).toHaveLength(6);
    const baseline=impactOf(source,basis);
    expect(baseline).toMatchObject({open:3,total:3,hypothetical:false,loss:{cut:["gmail","googledrive"],status:"exact"}});
    expect(baseline.tools.map(t=>t.lost)).toEqual([2,2,2]);
    const scenario=impactOf(source,basis,{lose:["googledrive"]});
    expect(scenario).toMatchObject({open:1,total:3,hypothetical:true,repairs:[{group:["googledrive"],opens:[1,3]}]});
    const [direct,support]=scenario.routes;
    expect(support).toMatchObject({id:2,missing:[],direct:0,waiting:0});
    expect(direct).toMatchObject({id:1,missing:["googledrive"],direct:1,waiting:6});
    const close=direct.steps.find(s=>s.path==="log")!;
    expect(close.cause).toBe("googledrive");
    expect(chain(direct,close.id)).toHaveLength(5);
    expect(direct.steps.filter(s=>s.cause&&s.original==="review")).toHaveLength(2);
    expect(direct.steps.find(s=>s.path==="archive")?.cause).toBeUndefined();
    expect(direct.steps.find(s=>s.original==="supportSend")).toBeUndefined();
    expect(checklistLimit(planOf({name:"Read",goal:"Check",tasks:[{id:"r",title:"Read",toolkit:"gmail"}]}))).toContain("connection");
    const down=impactOf(source,basis,{lose:exampleTools});
    expect(down.loss.status).toBe("blocked");
    expect(down.repairs.map(r=>r.group)).toEqual([["gmail","googledrive"],["gmail","slack"],["googledrive","slack"]]);
    expect(()=>impactOf(source,basis,{lose:["gmail"],restore:["gmail"]})).toThrow(/at most once/);
    expect(()=>impactOf(source,basis,{restore:["stranger"]})).toThrow(/at most once/);
  });
  it("narrows a committed route, retains archived work and never replays a simulated external packet",async()=>{
    const {sample,version,source,basis,check}=await setup();
    const {id}=await sample.write({action:"launch",version,input:"direct"}) as {id:string};
    const read=async()=>({...(await sample.read("/?project="+id) as Pick<Source,"plan"|"hierarchy"|"project">),version});
    const p=async()=>(await read()).project!;
    const {plan}=source;
    const task=(title:string)=>plan.tasks.find(t=>t.title===title)!.id;
    sample.setExampleTools([{name:"googledrive",available:false}]);
    sample.team(id);
    const selected=await read();
    expect((await p()).work[task("Archive the original request")].phase).toBe("done");
    expect((await p()).work[task("Find approved release notes")].connection?.status).toBe("unavailable");
    expect(()=>impactOf(selected,basis)).toThrow(/revision/);
    const snapshot=await check(id);
    expect(impactOf(selected,snapshot)).toMatchObject({open:0,total:1,restoreAll:["googledrive"]});
    expect(impactOf(selected,snapshot,{restore:["googledrive"]})).toMatchObject({open:1,total:1});
    expect(await check(id)).toEqual(expect.objectContaining({tools:snapshot.tools}));
    sample.setExampleTools([{name:"googledrive",available:true}]);
    sample.team(id);
    expect(requiredTools(await read())).toEqual(["gmail"]);
    expect(()=>impactOf({ ...selected,project:{...selected.project!,rev:selected.project!.rev+1}},snapshot)).toThrow(/revision/);
    const approval=task("Approve direct delivery"),send=task("Email the requester");
    await sample.write({action:"command",project:id,command:{op:"decide",taskId:approval,approve:true,result:"Approved"}});
    const reservation=await sample.write({action:"command",project:id,command:{op:"claim",taskId:send,leaseSeconds:120}});
    expect(reservation).toMatchObject({reservation:{next:"begin",attempt:1,toolkit:"gmail"}});
    expect(reservation).not.toHaveProperty("work");
    const begin={action:"command",project:id,key:"first",command:{op:"begin",taskId:send,attempt:1}} as const;
    sample.setExampleTools([{name:"gmail",available:false}]);
    expect(await sample.write(begin)).toMatchObject({change:{type:"connection_hold"}});
    sample.setExampleTools([{name:"gmail",available:true}]);
    const start={...begin,key:"second"};
    expect(await sample.write(start)).toMatchObject({work:{taskId:send,attempt:1,effect:"external"}});
    const replay=await sample.write(start);
    expect(replay).toMatchObject({replayed:true});
    expect(replay).not.toHaveProperty("work");
    await sample.write({action:"command",project:id,command:{op:"report",taskId:send,attempt:1,costMicros:10,result:"Local test reference",success:true}});
    sample.team(id);
    expect((await p()).state).toBe("completed");
    expect(requiredTools(await read())).toEqual([]);
    expect(impactOf(await read(),await check(id))).toMatchObject({open:1,total:1,loss:{status:"exact",cut:null}});
    expect((await setup()).basis.tools).toEqual(basis.tools);
  });
  it("checks scope, role, rate limits and redaction before returning paged agent observations",async()=>{
    const {source}=await setup();
    const {repos,owner:person}=await convexWorld();
    const read=vi.fn<ReadProviders>(async(workspace,req)=>({workspace,version:req.version,org:"private_organization",at:Date.now(),
      result:"checked",usable:[...req.tools,"private_unused_provider"]}));
    const call=(options:object,offset=0,limit=6,ctx=person)=>inspectConnections(ctx,repos,source,options,offset,limit,read);
    await expect(call({},0,1,{...person,role:"Viewer"})).rejects.toThrow();
    await expect(call({},0,1,{...person,actorType:"agent",capabilities:["runs:read"]})).rejects.toThrow();
    await expect(call({path:3})).rejects.toThrow();
    await expect(call({org:"other"})).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
    const row=await call({lose:["gmail"]});
    expect(row).toMatchObject({open:1,total:3,cut:["googledrive"],missing:["gmail"],hypothetical:true});
    expect(JSON.stringify(row)).not.toMatch(/private_|instructions|goal|role/);
    expect(await call({show:"steps",path:2},2,1)).toMatchObject({next:3,path:2});
    expect(await call({show:"counts",lost:1})).toMatchObject({items:[{survive:1,count:"3"}]});
    expect(await call({show:"losses"},3)).toMatchObject({items:[{lost:3,cases:"1",none:"1"}],next:null});
    read.mockImplementationOnce(async(_,req)=>({workspace:"other",org:"hidden",version:req.version,at:Date.now(),result:"checked",usable:req.tools}));
    expect(await call({})).toMatchObject({open:0});
    const hits=read.mock.calls.length;
    vi.spyOn(repos.rateLimits,"consume").mockResolvedValue({allowed:false,retryAfterSeconds:60,remaining:0});
    await expect(call({})).rejects.toThrow(/Wait/);
    expect(read.mock.calls).toHaveLength(hits);
  });
  it("checks three routes and eight provider combinations against the optional Systems Pro reader",async()=>{
    const {source,basis}=await setup();
    const cases=Array.from({length:8},(_,k)=>{
      const r=impactOf(source,basis,{lose:exampleTools.filter((_,i)=>k&(1<<i))});
      return r.routes.map(p=>connectionCase(source.plan,r,p.id));
    }).flat();
    expect(cases.filter(c=>!!c.expected.held.length)).toHaveLength(18);
    expect(JSON.stringify(cases)).not.toMatch(/Email the requester|Publisher|delivery\\.channels|bp_|prj_/);
    if(!process.env.SYSTEMS_PRO)return;
    const root=mkdtempSync(join(tmpdir(),"verification-"));
    try{
      const file=join(root,"cases.json");
      const run=()=>execFileSync("python3",["-IB","scripts/verify-connections.py","--systems-pro",process.env.SYSTEMS_PRO!,file,"--summary"],
        {encoding:"utf8",timeout:12_000,stdio:"pipe"});
      writeFileSync(file,JSON.stringify(cases));
      expect(JSON.parse(run())).toEqual({held:18,checked:24,tasks:216,external_action_authorized:false});
      cases[0].expected.held=["t1"];
      writeFileSync(file,JSON.stringify(cases));
      expect(run).toThrow(/different holds/);
    }finally{rmSync(root,{recursive:true,force:true});}
  });
  it("recognizes a live project even if completed inputs and active tasks coexist",()=>{
    const source:Source={version:"v",plan:planOf({name:"Assembly",goal:"Separate settled work.",tasks:[
      {id:"a",title:"read",toolkit:"slack"},{id:"b",title:"use",needs:["a"]},{id:"c",title:"parallel",toolkit:"gmail"}
    ]}),project:{id:"p",rev:3,work:{a:{phase:"done"},b:{phase:"pending"},c:{phase:"pending"}}} as unknown as Project};
    const basis=snapshot(source,undefined,3);
    expect(basis.tools).toEqual([{name:"gmail",status:"unconfigured"}]);
    expect(impactOf(source,basis).routes[0]).toMatchObject({direct:1,waiting:0});
  });
});
