// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, expect, it, vi } from "vitest";
import { POST, GET, DELETE } from "@/app/api/mcp/route";
import { createSwitchService } from "@/domain/rails/switches";
import { catalog } from "@/domain/cloud/catalog";
import { createRunService } from "@/domain/runs/service";
import { createBoundedServices } from "@/domain/services/bounded";
import { AGENT_CAPABILITIES } from "@/lib/protocol/capabilities";
import { createMockRepositories } from "@/lib/repositories/mock";
import * as server from "@/lib/admetos/server";
import { mockAdmetosStore } from "@/lib/admetos/store";
import manifest from "../../public/.well-known/admetos-app.json";
import { handle } from "../../workers/fleet";
import { connect } from "../../workers/fleet/transport";
import { importBundled } from "./stubs/bundle-contracts";

afterEach(() => vi.restoreAllMocks());
const url = manifest.mcp.url;
const headers = (token: string) => ({ authorization: "Bearer " + token, "content-type": "application/json" });
const message = (method: string, params = {}) => ({ jsonrpc: "2.0", id: 7, method, params });
function send(token: string, body: unknown, suffix = "") {
  return POST(new Request(url + suffix, { method: "POST", headers: headers(token), body: JSON.stringify(body) }));
}
async function rpc(token: string, name: string, args: object, refused = false) {
  const result = await (await send(token, message("tools/call", { name, arguments: args }))).json();
  if (refused) { expect(result.result?.isError ?? !!result.error).toBe(true); return; }
  expect(result.error).toBeUndefined();
  expect(result.result.isError, result.result.content[0]?.text).toBeFalsy();
  return result.result.structuredContent;
}
async function setup(externalId = "mock|test") {
  const repos = createMockRepositories();
  const services = createBoundedServices(repos);
  const user = await repos.users.provision({ externalId, name: "A", email: "member@example.test" });
  const ctx = { ...user, plan: "Builder" as const };
  await repos.entitlements.upsertPlanState({ workspaceId: ctx.workspaceId, plan: ctx.plan, status: "active" });
  const issue = async (name: string, systemId?: string) => (await services.protocol.createToken(ctx, {
    name, capabilities: [...AGENT_CAPABILITIES], systemId
  })).secret;
  return { repos, services, ctx, issue, token: await issue("operator") };
}

it("lets an agent opt in to a guarded role, recheck on begin, and request a minimal connection case",async()=>{
  const {repos,ctx,token}=await setup();
  const service=await import("@/lib/admetos/providers");
  let usable:string[]=[];
  const read=vi.spyOn(service,"readProviders").mockImplementation(async(workspace,req)=>({
    workspace,version:req.version,at:Date.now(),result:"checked",usable
  }));
  const {version}=await rpc(token,"draft_system",{name:"Released note",goal:"Record a reference",tasks:[
    {id:"allow",title:"Review",kind:"approval",failureRate:0},
    {id:"send",title:"Release",role:"Publisher",effect:"external",toolkit:"slack",needs:["allow"],failureRate:0}
  ]});
  const env={repos,runs:createRunService(repos),now:Date.now};
  const summary=await rpc(token,"get_system",{version,connections:{}});
  expect(summary).toMatchObject({total:1,open:0,missing:["slack"],loss:"blocked"});
  expect(await rpc(token,"get_system",{version,connections:{show:"access"}})).toMatchObject({
    state:"missing",first:"slack",required:1,available:0,reason:"unavailable",external_action_authorized:false});
  await rpc(token,"get_system",{version,connections:{show:"access",restore:["slack"]}},true);
  const idea=await rpc(token,"get_system",{version,connections:{restore:["slack"]}});
  expect(idea).toMatchObject({hypothetical:true,open:1,cut:["slack"]});
  await rpc(token,"get_system",{version,connections:{},full:true},true);
  expect(read).toHaveBeenCalledTimes(3);
  const held=()=>read.mockImplementationOnce(async(workspace,req)=>({
    workspace,version:req.version,at:Date.now(),result:"unknown",block:"denied",usable:[]
  }));
  held();
  const unresolved=await rpc(token,"get_system",{version,connections:{}});
  expect(unresolved).toMatchObject({open:0,unverified:["slack"],block:"denied"});
  expect(unresolved).not.toHaveProperty("repair");
  expect(unresolved).not.toHaveProperty("missing");
  held();
  expect(await rpc(token,"get_system",{version,connections:{show:"repairs"}})).toMatchObject({block:"denied",items:[]});
  held();
  expect(await rpc(token,"get_system",{version,connections:{show:"access"}})).toMatchObject({
    state:"unverified",reason:"denied",required:1,available:0,external_action_authorized:false});
  const score=await rpc(token,"evaluate_system",{version,seed:27,trials:192});
  await catalog(env).review(ctx,version,"publish",score.id);
  const {id:project}=await rpc(token,"launch_project",{version,key:"job"});
  const {projects}=await import("@/domain/cloud/projects");
  await projects(env).execute(ctx,project,{op:"decide",taskId:"allow",approve:true,result:"Approved"},"decision");
  const role="Publisher",toolkits=["slack"];
  const find=(extra:object)=>rpc(token,"project_queue",{role,...extra});
  expect((await find({})).ready).toEqual([]);
  expect((await find({toolkits:["gmail"]})).ready).toEqual([]);
  expect((await find({toolkits})).ready).toMatchObject([{id:project,roles:[role]}]);
  const claim={project,op:"claim",role,key:"offer"};
  expect((await rpc(token,"work_project",claim)).change.type).toBe("idle");
  const decline=await rpc(token,"work_project",{...claim,toolkits,key:"denied"});
  expect(decline.change.type).toBe("connection_hold");
  expect((await find({toolkits})).ready).toEqual([]);
  const summary2=await rpc(token,"get_project",{project,connections:{show:"pro",path:1}});
  expect(summary2).toMatchObject({external_action_authorized:false,expected:{held:["t2"],tasks:1}});
  usable=["slack"];
  expect((await rpc(token,"work_project",{...claim,toolkits,key:"delay"})).change.type).toBe("idle");
  const fresh=await rpc(token,"work_project",{...claim,toolkits,key:"explicit",taskId:"send"});
  expect(fresh).toMatchObject({reservation:{taskId:"send",attempt:1,next:"begin",toolkit:"slack"}});
  expect(fresh.work).toBeUndefined();
  const start={project,op:"begin",taskId:"send",attempt:1,key:"check"};
  const begun=await rpc(token,"work_project",start);
  expect(begun).toMatchObject({work:{toolkit:"slack",effect:"external",taskId:"send"},change:{type:"begun"}});
  expect((await rpc(token,"work_project",start)).work).toBeUndefined();
  const detail=await rpc(token,"get_project",{project,taskId:"send"});
  expect(detail).toMatchObject({connection:{status:"available",stage:"begin"},begunAt:expect.any(Number)});
  const finish={project,op:"report",taskId:"send",attempt:1,key:"success",success:true,result:"Stored reference",costMicros:0};
  expect((await rpc(token,"work_project",finish)).state).toBe("completed");
},30_000);

it("traces numbered work paths through paired read grants with no payloads or write access",async()=>{
  const {ctx,services,token,repos}=await setup();
  const {version}=await rpc(token,"draft_system",{name:"Resolve a notice",goal:"Keep the ticket private",
    steps:"@Reviewer Choose action"});
  const score=await rpc(token,"evaluate_system",{version,trials:192,seed:13});
  await catalog({repos,runs:createRunService(repos),now:Date.now}).review(ctx,version,"publish",score.id);
  const {id}=await rpc(token,"launch_project",{version,input:"Ticket contains private details",key:"case-51"});
  const focus="project:"+id, direction="origins";
  const issued=await services.protocol.createToken(ctx,{name:"Trace",capabilities:["systems:read","runs:read"],mcpTools:["get_work_graph"]});
  const call=(q:object,deny=false)=>rpc(issued.secret,"get_work_graph",{focus,trace:{direction,...q}},deny);
  const first=await call({});
  expect(first).toMatchObject({direction,linked:1,remaining:1,depth:1,external_action_authorized:false});
  const expected=first.expected;
  const page=await call({expected,show:"list"});
  expect(page).toMatchObject({items:[{key:"system:"+version,paths:"1",hops:1}],next:null});
  const target=page.items[0].n;
  const path=await call({expected,show:"path",target});
  expect(path.items).toMatchObject([{key:focus,required:true},{key:"system:"+version,links:["<launches"]}]);
  expect(JSON.stringify({first,page,path})).not.toMatch(/private|notice|Ticket|Reviewer/);
  expect(await call({expected,omit:[target]})).toMatchObject({remaining:0,hidden:1});
  await call({show:"path",target},true);
  await rpc(issued.secret,"get_work_graph",{focus,trace:{},admetos:true},true);
  await rpc(issued.secret,"get_work_graph",{focus,trace:{},depth:1},true);
  await rpc(issued.secret,"work_project",{op:"cancel",project:id,key:"stop"},true);
  await rpc(issued.secret,"get_project",{project:id},true);
  await rpc(token,"evaluate_system",{version,trials:128,seed:8});
  await call({expected,show:"list"},true);
  await services.protocol.revokeToken(ctx,issued.id);
  expect((await send(issued.secret,message("tools/list"))).status).toBe(401);
},30000);

it("supports a bounded fleet cycle without granting delegated human decisions", async () => {
  const { repos, ctx, token, issue } = await setup();
  const designed = await rpc(token, "design_system", { name: "Study", goal: "Evaluate release quality" });
  expect(designed).toMatchObject({ structures: 3, state: "draft" });
  expect((await rpc(token, "get_system", { version: designed.version, full: true })).study.candidates).toHaveLength(3);
  const draft = await rpc(token, "draft_system", { name: "Summarize", goal: "Compare sources", steps: "@Analyst Compare -> approve: Review" });
  const { version } = draft;
  const score = await rpc(token, "evaluate_system", { version, trials: 192, seed: 13 });
  expect(score.trials).toEqual(192);
  expect(await rpc(token, "get_evaluation", { report: score.id })).toMatchObject({ version });
  const options = { version, input: "Two sources", key: "case-43" };
  await rpc(token, "launch_project", options, true);
  await catalog({ repos, runs: createRunService(repos), now: Date.now }).review(ctx, version, "publish", score.id);
  const { id: project } = await rpc(token, "launch_project", options);
  expect(await rpc(token, "launch_project", options)).toMatchObject({ id: project });
  expect((await rpc(token, "project_queue", { role: "Analyst" })).ready[0].id).toEqual(project);
  const claim = { project, op: "claim", key: "claim-1", role: "Analyst" };
  const { work } = await rpc(token, "work_project", claim);
  expect(work.attempt).toBe(1);
  expect((await rpc(token, "work_project", claim)).replayed).toBe(true);
  const receipt = { project, key: "result-1", op: "report", taskId: work.taskId, attempt: work.attempt, success: true, result: "agree", costMicros: 25 };
  await rpc(await issue("different"), "work_project", receipt, true);
  await rpc(token, "work_project", receipt);
  const status = await rpc(token, "get_project", { project });
  expect(status.completed).toBe(1);
  expect(status.reviews).toHaveLength(1);
  await rpc(token, "work_project", { project, key: "gate", op: "decide", taskId: status.reviews[0] }, true);
  expect((await rpc(token, "get_work_graph", { focus: "project:" + project })).nodes).toEqual(
    expect.arrayContaining([expect.objectContaining({ key: "system:" + version })]));
}, 20_000);

it("runs answer trials using compact agent calls, without returning a key to the performer", async () => {
  const { repos, ctx, token, issue } = await setup();
  const { version } = await rpc(token, "draft_system", { name: "Classify", goal: "Classify requests", tasks: [{ id: "route", title: "Route", failureRate: 0 }] });
  const score = await rpc(token, "evaluate_system", { version });
  const spec = { version, output: "route", name: "Labels", grader: "label", repetitions: 1,
    cases: [{ input: "Charge dispute", expected: "Accounts" }], key: "test" };
  await rpc(token, "register_benchmark", spec, true);
  await catalog({ repos, runs: createRunService(repos), now: Date.now }).review(ctx, version, "publish", score.id);
  const info = await rpc(token, "register_benchmark", spec);
  expect(info.source).toBe("agent");
  const benchmark = info.id;
  const range = { benchmark, start: 0, count: 1, maxCostMicros: info.maxCostMicros };
  const { items } = await rpc(token, "launch_trials", range);
  const performer = await issue("reader");
  expect((await rpc(performer, "launch_trials", range)).items).toEqual(items);
  const project = items[0].project;
  const { work } = await rpc(performer, "work_project", { project, op: "claim", key: "take", readOnly: true });
  expect(work.input).toBe("Charge dispute");
  expect(JSON.stringify([work, info])).not.toContain("Accounts");
  await rpc(performer, "work_project", { project, op: "report", key: "post", taskId: work.taskId, attempt: 1,
    result: "Finances", success: true, costMicros: 20 });
  const result = await rpc(token, "get_benchmark", { benchmark });
  expect(result).toMatchObject({ complete: true, next: null, candidate: { passed: 0, executionFailures: 0 } });
  expect(result).not.toHaveProperty("trials");
  const all = await rpc(token, "get_benchmark", { benchmark, full: true });
  expect(all.trials[0]).toMatchObject({ project, pass: false });
  expect(JSON.stringify(all)).not.toMatch(/Accounts|Finances|dispute/);
  const pair = await rpc(token, "register_benchmark", { ...spec, repetitions: 2, key: "pair" });
  await createSwitchService(repos).saveSettings(ctx.workspaceId, { tokenLimits: { startsPerHour: 1 } });
  const limited = await issue("one-start");
  await rpc(limited, "launch_trials", { benchmark: pair.id, start: 0, count: 2, maxCostMicros: pair.maxCostMicros }, true);
  expect((await rpc(token, "get_benchmark", { benchmark: pair.id })).started).toBe(0);
}, 20_000);

it("pins exact MCP tool names per grant across profiles, batches, REST and revocation",async()=>{
  const {ctx,token,services,repos}=await setup();
  const {hashAgentToken}=await import("@/lib/protocol/tokens");
  const {getProtocolContext}=await import("@/lib/protocol/auth");
  const {version}=await rpc(token,"draft_system",{name:"Pinned",goal:"Evaluate",steps:"Observe -> Record"});
  const allowed=["evaluate_system","get_evaluation"];
  const request={name:"Evaluation",capabilities:["systems:read","systems:design"] as ("systems:read"|"systems:design")[],mcpTools:allowed};
  const grant=await services.protocol.createToken(ctx,request);
  const key=grant.secret;
  const saved=await repos.agentTokens.authenticate(hashAgentToken(key));
  expect(saved).toMatchObject({capabilities:[],mcp:{tools:allowed,capabilities:request.capabilities}});
  await expect(getProtocolContext(new Request(url,{headers:headers(key)}))).rejects.toMatchObject({status:403});
  const list=async (suffix="")=>(await (await send(key,message("tools/list"),suffix)).json()).result.tools.map((t:{name:string})=>t.name);
  expect(await list()).toEqual(allowed);
  expect(await list("?profile=guide")).toEqual([]);
  const titles=await (await send(key,message("prompts/list"))).json();
  expect(titles.result.prompts).toEqual([]);
  expect((await (await send(key,message("prompts/get",{name:"walk-a-run"}))).json()).error).toBeDefined();
  const score=await rpc(key,"evaluate_system",{version,seed:18,trials:256});
  const calls=[
    {name:"draft_system",arguments:{name:"Denied",goal:"Do not save",steps:"Read -> Record"}},
    {name:"get_evaluation",arguments:{report:score.id}},
    {name:"get_system",arguments:{version}}
  ];
  const batch=await send(key,calls.map((params,id)=>({...message("tools/call",params),id})),"?profile=guide");
  const records=await batch.json();
  expect(records.map((r:{result:{isError?:boolean}})=>!!r.result.isError)).toEqual([true,false,true]);
  expect(records[1].result.structuredContent.version).toBe(version);
  const summary=(await services.protocol.listTokens(ctx)).find(t=>t.id===grant.id);
  expect(summary).toMatchObject({capabilities:request.capabilities,mcp:{tools:allowed}});
  expect(summary!.usageCount).toBeGreaterThanOrEqual(2);
  for(const mcpTools of [[],["not_a_tool"],["launch_project"],["pipes_evaluate_system"],["evaluate_system","evaluate_system"]]){
    await expect(services.protocol.createToken(ctx,{...request,mcpTools})).rejects.toThrow();
  }
  await services.protocol.changeGrant(ctx,grant.id,{action:"pause",revision:0});
  expect((await send(key,message("tools/list"))).status).toBe(401);
  await services.protocol.changeGrant(ctx,grant.id,{action:"resume",revision:1});
  expect(await list()).toEqual(allowed);
  await services.protocol.revokeToken(ctx,grant.id);
  expect((await send(key,message("tools/list"))).status).toBe(401);
  expect(JSON.stringify(summary)).not.toContain(key);
});

it("inspects installation differences and reuses pinned rules under one read-only grant",async()=>{
  const {ctx,services}=await setup();
  const {secret,id}=await services.protocol.createToken(ctx,{name:"Interfaces",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const pair={focus:"delivery",fromPort:"depth",toPort:"stored"};
  const ports={...pair,rules:[{from:"depth",to:"stored",expect:"no-return"}]};
  const read=(q:object,deny=false)=>rpc(secret,"inspect_assembly",{
    view:"structure",source:"water",limit:2,structure:{ports,...q}},deny);
  const brief=await read({});
  expect(brief).toMatchObject({copies:2,level:1,selected:"external",status:"fail",different:1,external_action_authorized:false});
  expect(JSON.stringify(brief).length).toBeLessThan(1000);
  const pin={expected:brief.source,expectedStudy:brief.study};
  const exceptions=await read({...pin,section:"exceptions"});
  expect(exceptions).toMatchObject({total:1,items:[{path:"delivery",level:1,status:"fail"}]});
  const {contract}=await read({...pin,section:"contract"});
  expect(await read({contract,ports:{...pair,focus:"source"}})).toMatchObject({focusStatus:"pass",status:"fail"});
  expect(await read({...pin,section:"outside"})).toMatchObject({total:5,next:2,items:[{rank:25},{rank:6}]});
  for(const q of [{section:"checks"},{...pin,ports:pair,section:"exceptions"},{...pin,commit:true},
    {ports:pair,contract:{...contract,external_action_authorized:true}}])await read(q,true);
  await rpc(secret,"simulate_assembly",{source:"water"},true);
  await services.protocol.revokeToken(ctx,id);
  expect((await send(secret,message("tools/list"))).status).toBe(401);
},30000);

it("confirms protection evidence under one read-only grant and refuses stale or cross-study IDs",async()=>{
  const {ctx,services}=await setup();
  const token=await services.protocol.createToken(ctx,{name:"Protection",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const route={focus:"primary",to:"loss",causes:{mode:"definition"},protection:{tolerance:1}};
  const ask=(fields:object,denied=false)=>rpc(token.secret,"inspect_assembly",{
    view:"structure",source:"transfers",limit:1,structure:{...route,...fields}},denied);
  const baseline=await ask({});
  expect(baseline).toMatchObject({status:"optimal",upper:1,controls:73,chosen:1,external_action_authorized:false});
  expect(JSON.stringify(baseline).length).toBeLessThan(900);
  const {twinSupply}=await import("@/domain/studio/separation/twins");
  const run={...twinSupply,expected:baseline.source};
  const checked=await ask(run);
  expect(checked).toMatchObject({status:"optimal",proof:"packing",lower:7,upper:7,duties:3,controls:6,chosen:3});
  const pinned={...run,expectedStudy:checked.study};
  expect(await ask({...pinned,section:"selection"})).toMatchObject({
    total:3,next:1,items:[{name:"Split supply",cost:3,chosen:true}],external_action_authorized:false
  });
  expect(await ask({...pinned,section:"coverage",control:5})).toMatchObject({total:2,items:[{wire:{rank:90,shielded:true}}]});
  expect(await ask({...pinned,section:"obstacles"})).toMatchObject({total:5,items:[{duty:0,loss:8}]});
  expect(await ask({...pinned,section:"survivor",duty:1})).toMatchObject({total:1,items:[{rank:90}]});
  for(const bad of [
    twinSupply,{...run,section:"selection"},{...pinned,protection:{...run.protection,tolerance:0}},
    {...pinned,section:"options",obstacle:500},{...pinned,section:"coverage",control:33},
    {...pinned,section:"events",obstacle:1,expectedStudy:baseline.study},
    {...pinned,section:"selection",expectedStudy:"fc_"+"b".repeat(64)},
    {...pinned,section:"summary",commit:true}
  ])await ask(bad,true);
  await rpc(token.secret,"simulate_assembly",{source:"transfers"},true);
  await services.protocol.revokeToken(ctx,token.id);
  expect((await send(token.secret,message("tools/list"))).status).toBe(401);
},30000);

it("checks shared design risks, evidence pinning and recovery under one inspection grant", async()=>{
  const {ctx,services}=await setup();
  const token=await services.protocol.createToken(ctx,{name:"Causes",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const causes={mode:"definition"};
  const ask=(fields:object,denied=false)=>rpc(token.secret,"inspect_assembly",{
    view:"structure",source:"transfers",limit:1,structure:{focus:"primary",to:"loss",causes,...fields}},denied);
  const summary=await ask({});
  expect(summary).toMatchObject({status:"optimal",proof:"packing",disjoint:2,lower:1,upper:1,external_action_authorized:false});
  expect(JSON.stringify(summary).length).toBeLessThan(900);
  const expectedStudy=summary.study,expected=summary.source;
  const page=await ask({expectedStudy,section:"selection"});
  expect(page).toMatchObject({total:1,items:[{name:"armature.loss",active:4}]});
  const event=page.items[0].id;
  expect(await ask({expectedStudy,section:"membership",event})).toMatchObject({total:4,next:1});
  const excluded={...causes,excluded:[event]};
  const safe=await ask({expected,causes:excluded});
  expect(safe).toMatchObject({status:"immune",lower:null,upper:null,survivor:1});
  expect(await ask({expected,causes:excluded,section:"survivor",expectedStudy:safe.study})).toMatchObject({items:[{rank:171}]});
  for(const bad of [{causes:excluded},{section:"selection"},{causes:{mode:"source"},section:"selection",expectedStudy},
    {expectedStudy,section:"membership",event:3000},{causes:{mode:"custom",events:[{name:"Example",wires:[171]}]}}])
    await ask(bad,true);
  await rpc(token.secret,"simulate_assembly",{source:"transfers"},true);
  await services.protocol.revokeToken(ctx,token.id);
  expect((await send(token.secret,message("tools/list"))).status).toBe(401);
},20000);

it("certifies directed routes with a single inspection grant and checks the revision for outages",async()=>{
  const {ctx,services}=await setup();
  const grant=await services.protocol.createToken(ctx,{name:"Routes",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const ask=(fields:object,denied=false)=>rpc(grant.secret,"inspect_assembly",{
    view:"structure",source:"drive",limit:1,structure:{focus:"shaft",to:"motor",...fields}},denied);
  const summary=await ask({});
  expect(summary).toMatchObject({direction:"influence",disjoint:2,minimum:2,always:1,sometimes:6,external_action_authorized:false});
  const expected=summary.source;
  const all=await ask({expected,section:"always"});
  expect(all.total).toBe(1);
  const rank=all.items[0].rank;
  expect(await ask({expected,omit:[rank]})).toMatchObject({baseline:2,disjoint:1,omitted:1});
  expect(await ask({expected,section:"routes"})).toMatchObject({next:1,total:2});
  expect(await ask({expected,section:"steps",route:0})).toMatchObject({items:[{rank}]});
  expect(await ask({expected,section:"including",rank})).toMatchObject({total:2});
  expect(await ask({expected,section:"pairs"})).toMatchObject({total:1,items:[{rank:6,count:3,first:4}]});
  expect(await ask({expected,section:"partners",rank:6})).toMatchObject({total:3,next:1,items:[{rank:4,inMinimum:"never"}]});
  expect(await ask({expected,omit:[6,4]})).toMatchObject({baseline:2,disjoint:1,omitted:2});
  for(const bad of [{expected,section:"partners",rank},{section:"partners",rank:6},{expected,section:"pairs",rank:6},
    {omit:[rank]},{expected,omit:[rank,rank]},{expected,section:"omitting",rank},
    {expected,section:"routes",rank},{to:"shaft.omega"},{to:"unknown"},{expected:"fs_"+"0".repeat(64)}])await ask(bad,true);
  const folded=await rpc(grant.secret,"inspect_assembly",{view:"structure",source:"research",
    structure:{focus:"screen.first",to:"screen.err_a"}});
  expect(folded).toMatchObject({verdict:"folded",disjoint:0,break:{at:"methods"}});
  await rpc(grant.secret,"simulate_assembly",{source:"drive"},true);
  await services.protocol.revokeToken(ctx,grant.id);
  expect((await send(grant.secret,message("tools/list"))).status).toBe(401);
},20000);

it("reads one installed branch and its crossing wires without a simulation grant",async()=>{
  const {ctx,services}=await setup();
  const grant=await services.protocol.createToken(ctx,{name:"Structure",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const focus="cooling.pack.coil.temperature";
  const query={view:"structure",source:"drive",path:"cooling"};
  const request={focus,depth:1};
  const ask=(fields:object,offset=0)=>rpc(grant.secret,"inspect_assembly",{...query,offset,limit:1,structure:{...request,...fields}});
  const summary=await ask({});
  expect(summary).toMatchObject({boundary:{systems:4,quantities:24,inside:26,incoming:1,outgoing:1},focus,
    selected:{incoming:3,outgoing:2,checks:1},occurrences:2,external_action_authorized:false});
  const expected=summary.source;
  const page=await ask({section:"occurrences",expected});
  expect(page).toMatchObject({source:expected,total:2,next:1,items:[{path:focus}]});
  expect(await ask({section:"occurrences",expected},1)).toMatchObject({items:[{path:"cooling.pack.shell.temperature"}]});
  const list=await ask({section:"links",expected});
  const wires=await ask({section:"wires",expected,link:list.items[0].id});
  expect(wires.total).toBe(list.items[0].count);
  expect(await ask({section:"incoming",expected})).toMatchObject({total:3,next:1});
  expect(await ask({section:"summary",expected,direction:"influence"})).toMatchObject({boundary:{inside:24}});
  for(const other of [{path:"power"},{source:undefined},{view:"levels"},{target:focus},{risk:{}},{levels:{}},
    {structure:{expected:"fs_"+"0".repeat(64)}},{structure:{focus,depth:0}},{structure:{section:"wires"}}])
    await rpc(grant.secret,"inspect_assembly",{...query,structure:request,...other},true);
  await rpc(grant.secret,"simulate_assembly",{source:"drive"},true);
  expect(JSON.stringify(summary)).not.toContain(grant.secret);
  await services.protocol.revokeToken(ctx,grant.id);
  expect((await send(grant.secret,message("tools/list"))).status).toBe(401);
});

it("keeps map inspection read-only and binds every drilldown to a revision",async()=>{
  const {ctx,services}=await setup();
  const grant=await services.protocol.createToken(ctx,{name:"Topology review",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const root={source:"drive",view:"levels"};
  const pin=["cooling.pack.coil.temperature"];
  const settings={budget:24,pin};
  const ask=(levels:object,refused=false)=>rpc(grant.secret,"inspect_assembly",{...root,levels:{settings,...levels}},refused);
  const summary=await ask({});
  expect(summary).toMatchObject({points:22,minimum:22,checks:3,shown:27,internal:53,external_action_authorized:false});
  const expected=summary.source;
  expect(expected).toMatch(/^fs_[a-f0-9]{64}$/);
  const links=await ask({section:"links",point:pin[0],expected});
  expect(links.total).toBeGreaterThan(0);
  const bundle=links.items[0];
  const wires=await ask({section:"connections",bundle:bundle.id,expected});
  expect(wires.total).toBe(bundle.count);
  expect([wires.from,wires.to]).toContain(pin[0]);
  expect(wires.items.length).toBeGreaterThan(0);
  expect(await rpc(grant.secret,"inspect_assembly",{...root,path:"cooling",levels:{expected,settings}})).toMatchObject({path:"cooling",source:expected});
  expect(await rpc(grant.secret,"inspect_assembly",{...root,limit:1,levels:{section:"profile",expected,settings}}))
    .toMatchObject({next:1,items:[[22,22,3,27,3]]});
  await ask({settings:{...settings,fold:["cooling.pack"]}},true);
  await ask({expected:"fs_"+"0".repeat(64)},true);
  await ask({section:"connections",bundle:-1},true);
  for(const extra of [{target:"cooling"},{view:"summary"},{source:undefined},{path:"control"},{reverse:false}])
    await rpc(grant.secret,"inspect_assembly",{...root,levels:{settings},...extra},true);
  await rpc(grant.secret,"simulate_assembly",{source:"drive"},true);
  const full=await rpc(grant.secret,"inspect_assembly",{source:"drive",view:"book"});
  expect(JSON.stringify(summary).length*10).toBeLessThan(JSON.stringify(full).length);
  if(process.env.FABRIC1_LEVELS_EVIDENCE==="1"){
    const {writeFileSync}=await import("node:fs");
    writeFileSync("map-sizes.json",JSON.stringify({summary,links,wires,full}));
  }
},60000);

it("accepts a local clock summary for a quoted model and rejects the event log",async()=>{
  const {ctx,services}=await setup();
  const grant=await services.protocol.createToken(ctx,{name:"Rate review",capabilities:["systems:read"],mcpTools:["plan_repairs"]});
  const ask=(query:object,refused=false)=>rpc(grant.secret,"plan_repairs",{source:"inference",query},refused);
  const {ref}=await ask({preset:"inference",show:"quote"});
  const q={preset:"inference",expected:ref};
  const layout=await ask({...q,show:"rate-layout"});
  expect(layout).toMatchObject({request:ref,sizes:[1,1,1,1,3,3],crews:1});
  const {clockExample}=await import("@/domain/studio/repairs/rates/example");
  const {tallyClocks}=await import("../../integrations/fabric1/clocks.mjs");
  const log=clockExample(ref);
  const clocks=await tallyClocks(log);
  const input={...q,show:"rate-review",clocks};
  const summary=await ask(input);
  expect(summary).toMatchObject({request:ref,reference:clocks.reference,flagged:5,validation:"candidate",external_action_authorized:false});
  expect(JSON.stringify(summary)).not.toContain(grant.secret);
  expect(summary).not.toHaveProperty("changes");
  await ask({...input,clocks:{...clocks,peak:0}},true);
  await ask({...input,clocks:{...log,changes:[]}},true);
  await ask({...input,expected:undefined},true);
  await rpc(grant.secret,"save_assembly",{source:"inference"},true);
});

it("checks a nested part's outage budget with the same single-tool grant and pin",async()=>{
  const {ctx,services}=await setup();
  const grant=await services.protocol.createToken(ctx,{name:"Parts study",capabilities:["systems:read"],mcpTools:["plan_repairs"]});
  const ask=(query:object,refused=false)=>rpc(grant.secret,"plan_repairs",{source:"inference",query},refused);
  const path="east.alpha";
  const causes=await ask({show:"causes",path});
  expect(causes.items).toHaveLength(1);
  const spec={hours:2,crews:1,reviews:1,groups:[{id:"part",name:"Replica",failed:1,
    causes:[causes.items[0].key],failPerHour:0,repairPerHour:1}],
    policies:[{id:"only",name:"Restore",priority:["part"]}]};
  const {digest:expected}=await ask({spec,path});
  const request={spec,path,risk:{budget:60,level:.95,allowed:.4},expected};
  await ask({...request,show:"exposure",expected:undefined},true);
  await ask({...request,show:"exposure",spec:{...spec,hours:3}},true);
  expect(await ask({...request,show:"exposure-cost"})).toMatchObject({within:true,states:2,periods:1});
  const decision=await ask({...request,show:"exposure"});
  expect(decision.risk.chance).toBeCloseTo(Math.exp(-1),8);
  expect(decision.risk.status).toBe("within");
  expect(decision.tail.minutes).toBe(120);
  const file=await ask({...request,show:"exposure-file"});
  expect(file.record).toMatchObject({policy:expected,reference:decision.reference,external_action_authorized:false});
  expect(JSON.stringify(file)).not.toContain(grant.secret);
});

it("restricts repair lookups to one granted tool and requires a matching reviewed policy",async()=>{
  const {ctx,services}=await setup();
  const grant=await services.protocol.createToken(ctx,{name:"Repair lookup",capabilities:["systems:read"],mcpTools:["plan_repairs"]});
  const key=grant.secret;
  const list=await (await send(key,message("tools/list"),"?profile=studio")).json();
  expect(list.result.tools.map((t:{name:string})=>t.name)).toEqual(["plan_repairs"]);
  const ask=(query:object,refused=false)=>rpc(key,"plan_repairs",{source:"inference",query},refused);
  const causes=await ask({show:"causes"});
  expect(causes.items).toContainEqual(expect.objectContaining({key:"@identity",uses:2}));
  const base={preset:"inference"};
  const quote=await ask({...base,show:"quote",expected:causes.source});
  expect(quote).toMatchObject({states:256,configurations:"1024",teams:1,rules:4,external_action_authorized:false});
  const summary=await ask({...base,expected:quote.ref});
  expect(summary.afterInspection.minutes).toBeCloseTo(31.23,2);
  expect(summary.bestFixed.id).toBe("power");
  const {digest:expected}=summary;
  const query={...base,show:"choice",counts:[0,0,1,1,1,0],step:4,expected};
  expect(await ask(query)).toMatchObject({down:true,state:28,choice:{rule:"west",teams:[0,0,0,1,0,0]},external_action_authorized:false});
  await ask({...query,expected:quote.ref},true);
  await ask({...query,counts:[0,0,2,1,1,0]},true);
  await ask({...query,expected:"frp_"+"1".repeat(64)},true);
  await rpc(key,"save_assembly",{source:"inference"},true);
  expect(JSON.stringify(summary)).not.toContain(key);
});

it("checks obligations for every completion order without a write grant or another operation",async()=>{
  const {ctx,services}=await setup();
  const grant=await services.protocol.createToken(ctx,{name:"Changeover",capabilities:["systems:read"],mcpTools:["check_transition"]});
  const key=grant.secret;
  const list=await (await send(key,message("tools/list"),"?profile=studio")).json();
  expect(list.result.tools.map((t:{name:string})=>t.name)).toEqual(["check_transition"]);
  const check=(query:object,refused=false)=>rpc(key,"check_transition",{source:"changeover",query},refused);
  const {source}=await check({show:"targets"});
  const args={preset:"changeover"};
  const quote=await check({...args,show:"quote",expected:source});
  const {digest,selected}=await check({...args,expected:quote.request});
  expect(selected).toBe(2);
  const hazard=await check({...args,show:"hazard",expected:digest});
  expect(hazard).toMatchObject({check:"outside",external_action_authorized:false,combinations:16});
  expect(await check({...args,show:"case",at:hazard.witness,expected:digest})).toMatchObject({value:-4,total:3});
  expect(await check({...args,show:"follow",expected:digest,journal:{plan:digest,entries:[]}}))
    .toMatchObject({external_action_authorized:false,position:{status:"waiting",round:1}});
  await check({...args,rule:{bound:4},expected:digest},true);
  const timed=(timing:object,refused=false)=>rpc(key,"check_transition",
    {source:"transfer",query:{preset:"transfer",show:"timed",timing}},refused);
  const windows=await timed({show:"quote"});
  expect(windows).toMatchObject({runnable:true,cells:9,setup:8,calls:18});
  const proof=await timed({expected:windows.request});
  expect(proof).toMatchObject({external_action_authorized:false,passes:3});
  expect(proof.compare.map((x:{state:string})=>x.state)).toEqual(["fail","pass","pass"]);
  expect(await timed({expected:proof.digest,show:"certificate",game:"responsive"}))
    .toMatchObject({items:[{world:0,choose:0},{world:1,choose:1},{world:2,choose:2}]});
  expect(await timed({expected:proof.digest,show:"follow",history:{now:0,completed:[],digest:proof.digest}}))
    .toMatchObject({external_action_authorized:false,status:"due",tick:0,items:["east.moved"]});
  await timed({expected:"fag_"+"a".repeat(64)},true);
  await timed({expected:proof.digest,show:"follow",history:{now:0,policy:"hindsight",completed:[],digest:proof.digest}},true);
  await rpc(key,"explain_change",{source:"packing",query:{preset:"packing"}},true);
  await rpc(key,"save_assembly",{source:"changeover"},true);
  await services.protocol.revokeToken(ctx,grant.id);
  expect((await send(key,message("tools/list"))).status).toBe(401);
},30_000);

it("accounts for a system change with one read tool and rejects mixing evidence across requests",async()=>{
  const {ctx,services}=await setup();
  const grant=await services.protocol.createToken(ctx,{name:"Explain",capabilities:["systems:read"],mcpTools:["explain_change"]});
  const key=grant.secret;
  const list=await (await send(key,message("tools/list"),"?profile=studio")).json();
  expect(list.result.tools.map((t:{name:string})=>t.name)).toEqual(["explain_change"]);
  const explain=(query:object,offset=0,limit=6,refused=false) =>
    rpc(key,"explain_change",{source:"packing",query,offset,limit},refused);
  const {source}=await explain({show:"settings"});
  const {request,cases}=await explain({show:"quote",preset:"packing",expected:source});
  expect(cases).toBe(24);
  const args={preset:"packing",expected:request};
  const result=await explain(args);
  expect(result).toMatchObject({delta:48,baseline:128,changed:176,external_action_authorized:false,missed:17});
  expect(JSON.stringify(result).length).toBeLessThan(1000);
  expect((await explain({...args,show:"parts",path:"east"})).total).toBe(2);
  const p=await explain({...args,show:"pairs"},1,1);
  expect(p).toMatchObject({total:3,next:2});
  const at=p.items[0].witness.both;
  expect((await explain({...args,show:"case",at})).at).toBe(at);
  const q=await explain({...args,show:"context",path:"carrier"});
  expect(q.items.map((x:{weight:number})=>x.weight)).toHaveLength(4);
  await explain({spec:{target:"delivered",changes:{"carrier.limit":25}},expected:request},0,1,true);
  await rpc(key,"explain_change",{source:"company",query:args},true);
  await rpc(key,"save_assembly",{source:"packing"},true);
  await services.protocol.revokeToken(ctx,grant.id);
  expect((await send(key,message("tools/list"))).status).toBe(401);
},30_000);

it("lets a designer build and simulate without granting project, workflow, memory or publication writes",async()=>{
  const {ctx,services,repos,token}=await setup();
  const caps=["systems:read","systems:design"] as const;
  const grant=await services.protocol.createToken(ctx,{name:"Designer",capabilities:[...caps],expiresInDays:7});
  const key=grant.secret;
  const list=async (auth:string,suffix="")=>(await (await send(auth,message("tools/list"),suffix)).json()).result.tools as {name:string}[];
  const names=(await list(key)).map(t=>t.name);
  const see=await services.protocol.createToken(ctx,{name:"Reader",capabilities:["systems:read"]});
  const read=(await list(see.secret)).map(t=>t.name);
  expect(names.filter(n=>!read.includes(n)).sort()).toEqual([
    "derive_assembly","design_system","draft_system","evaluate_system","refine_system","run_experiment","save_assembly","screen_sweep"
  ]);
  expect((await list(key,"?profile=screen")).map(t=>t.name)).toEqual(["screen_sweep"]);
  expect(await list(see.secret,"?profile=screen")).toEqual([]);
  expect((await list(key,"?profile=designer")).map(t=>t.name)).toContain("draft_system");
  expect((await list(key,"?profile=worker")).map(t=>t.name)).not.toContain("work_project");
  const draft=await rpc(key,"draft_system",{name:"Survey",goal:"Compare notes",steps:"Read + Verify -> Combine"});
  expect(draft.state).toBe("draft");
  const score=await rpc(key,"evaluate_system",{version:draft.version,seed:11,trials:256});
  expect((await rpc(key,"get_evaluation",{report:score.id})).version).toBe(draft.version);
  const lib=catalog({repos,runs:createRunService(repos),now:Date.now});
  const designer={...ctx,actorType:"agent" as const,actorId:grant.id,capabilities:[...caps]};
  await expect(lib.review(designer,draft.version,"publish",score.id)).rejects.toThrow();
  await lib.review(ctx,draft.version,"publish",score.id);
  const request={version:draft.version,key:"only-operator"};
  await rpc(key,"launch_project",request,true);
  const p=await rpc(token,"launch_project",request);
  for(const [name,body] of [
    ["list_projects",{}],["get_project",{project:p.id}],["work_project",{project:p.id,key:"try",op:"claim"}],
    ["register_benchmark",{}],["edit_workflow_graph",{}],["start_run",{}],["create_model",{}],["create_loop",{}]
  ] as const){
    expect(names).not.toContain(name);
    const res=await (await send(key,message("tools/call",{name,arguments:body}),"?profile=designer")).json();
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toMatch(/capability/);
  }
  await expect(services.protocol.createToken(ctx,{name:"Ambiguous",capabilities:["systems:design"]})).rejects.toThrow(/systems:read/);
  const systemId=await services.systems.create(ctx,{name:"Scoped",description:"Fixture"});
  await expect(services.protocol.createToken(ctx,{name:"Wrong",capabilities:[...caps],systemId})).rejects.toThrow(/workspace/);
});

it("minimizes discovery, isolates workflow-scoped tokens and rejects oversized batches", async () => {
  const { services, ctx, token, issue } = await setup();
  const system = await services.systems.create(ctx, { name: "Private", description: "Scoped" });
  const scoped = await issue("scoped", system);
  const list = async (key: string, suffix = "") => (await (await send(key, message("tools/list"), suffix)).json()).result.tools;
  const all = await list(token);
  const guide = await list(token, "?profile=guide");
  expect(guide).toHaveLength(3);
  expect(guide.map((t: { name: string }) => t.name)).toContain("get_product_map");
  expect((await rpc(token, "get_product_map", { area: "answers" })).tools).toContain("launch_trials");
  expect((await rpc(token, "get_product_map", { area: "pipes_register_benchmark" })).area).toBe("answers");
  const reader = await services.protocol.createToken(ctx, { name: "Research", capabilities: ["systems:read"] });
  expect((await rpc(reader.secret, "get_product_map", { area: "answers" })).tools).toEqual([]);
  const worker = await list(token, "?profile=worker");
  const design = await list(token, "?profile=designer");
  expect(worker).toHaveLength(7);
  expect(design.length).toBeLessThan(all.length);
  expect(JSON.stringify(worker).length).toBeLessThan(JSON.stringify(all).length / 3);
  expect(JSON.stringify(await list(scoped))).not.toContain("project_queue");
  await rpc(scoped, "project_queue", {}, true);
  expect((await send(token, Array(13).fill(message("ping")))).status).toBe(400);
  expect((await send(token, message("ping", { data: "x".repeat(524288) }))).status).toBe(413);
  expect((await (await send(token, Array(12).fill(message("ping")))).json()).length).toBe(12);
  if (process.env.ADMETOS_PLATFORM_DIR) console.log("MCP descriptor bytes", [all, worker, design, guide].map((x) => Buffer.byteLength(JSON.stringify(x))));
});

// Use the actual sibling Admetos checkout when present. Accounts and DNS are isolated fixtures.
const platform = process.env.ADMETOS_PLATFORM_DIR;
it.skipIf(!platform)("routes a signed Accounts exchange through Admetos gateway discovery and policy", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pipes-gateway-"));
  try {
    const load = (name: string) => importBundled(path.join(platform!, "apps/mcp/src", name + ".ts"), path.join(dir, name + ".mjs"));
    const { createGateway } = await load("gateway");
    const { memoryPolicy } = await load("policy");
    const origin = "https://mcp.admetos.org";
    const issuer = "https://accounts.admetos.org";
    const org = { id: "org_acme0001", name: "Acme", slug: "acme", role: "owner" as const, membershipVersion: 3 };
    const sub = "usr_ada00001";
    const scope = "org:read context:read context:write";
    const store = mockAdmetosStore();
    const login = await store.signIn({ issuer, org, subject: sub, email: "ada@example.test", emailVerified: true,
      name: "Ada", sid: "session", expiresAt: Date.now() + 600000 });
    if (!login.ok) throw Error(login.reason);
    await createMockRepositories().entitlements.upsertPlanState({ workspaceId: login.workspaceId, plan: "Builder", status: "active" });
    const pair = await generateKeyPair("ES256");
    const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: "accounts", alg: "ES256", use: "sig" }] });
    vi.spyOn(server, "admetosRuntime").mockResolvedValue({ status: "ready", value: { config: { issuer }, jwks, store } } as never);
    const access_token = await new SignJWT({ org, sub, scope, client_id: "test-gateway", jti: "jti_123456" })
      .setProtectedHeader({ typ: "at+jwt", alg: "ES256", kid: "accounts" }).setIssuedAt().setExpirationTime("5m")
      .setAudience("urn:admetos:app:pipes").setIssuer(issuer).sign(pair.privateKey);
    const net: typeof fetch = async (input, init) => {
      const req = new Request(input, init);
      expect(req.url).toEqual(url);
      expect(req.headers.get("authorization")).toEqual("Bearer " + access_token);
      return req.method === "GET" ? GET() : req.method === "DELETE" ? DELETE() : POST(req);
    };
    const workerMandate="mnd_"+"w".repeat(26);
    const govern=memoryPolicy({mandate:(r:{context:{mandate?:string}})=>r.context.mandate===workerMandate});
    const gateway = createGateway({
      origin, issuer, verify: async () => ({ kind: "person", org, sub, scope: "openid offline_access " + scope }),
      accounts: {
        catalog: async () => [{ id: "pipes", name: "Fabric1", mcp: url, scopes: scope.split(" "), tools: manifest.mcp.tools }],
        exchange: async () => ({ access_token, scope, expires_in: 300 })
      },
      policy: govern, fetch: net, resolve: async () => ["93.184.216.34"],
      connect: (target: URL, init: RequestInit) => net(target.toString(), init),
      timeouts: { accounts: 2000, list: 4000, call: 6000 }
    });
    const via = async (method: string, params = {}, slug = "acme") => (await gateway.fetch(new Request(origin + "/" + slug,
      { method: "POST", headers: { ...headers("fixture"), accept: "application/json, text/event-stream" }, body: JSON.stringify(message(method, params)) }))).json();
    const list = await via("tools/list", {}, "acme/all");
    expect(list.result?.tools.some((t: { name: string }) => t.name === "pipes_work_project"), JSON.stringify(list.error)).toBe(true);
    const call = await via("tools/call", { name: "admetos_call", arguments: { name: "pipes_list_systems", arguments: {} } });
    expect(call.result?.isError, JSON.stringify(call)).toBeFalsy();
    expect(JSON.stringify(call.result)).toContain("items");
    const { client } = await import(/* @vite-ignore */ path.resolve("integrations/fabric1/client.mjs"));
    const profiles = (await import("@/lib/mcp/profiles.json")).default;
    const sizes: number[] = [];
    const bridge = client({ profiles, tools: manifest.mcp.tools }, { FABRIC_MCP_URL: origin + "/acme", FABRIC_TOKEN: "managed-fixture-token" },
      async (input: URL, init: RequestInit) => {
        const response = await gateway.fetch(new Request(input, init));
        const message = JSON.parse(String(init.body));
        if (message.method === "tools/list") {
          const key = "com.admetos/tool-filter";
          if (!message.params.cursor) expect(message.params._meta[key]).toEqual({app:"pipes",names:profiles.guide});
          const result = (await response.clone().json()).result;
          // An older sibling checkout can ignore the hint. Request the
          // stronger cross-repository check when releasing the gateway.
          if (process.env.FABRIC_FILTER_CHECK === "1" || result._meta?.[key]) {
            expect(result._meta?.[key]).toEqual({app:"pipes"});
            expect(result.nextCursor).toBeUndefined();
            expect(result.tools).toEqual(list.result.tools.filter((t:{name:string}) =>
              t.name.startsWith("pipes_") && profiles.guide.includes(t.name.slice(6))));
            sizes.push(Buffer.byteLength(JSON.stringify(result)));
          }
        }
        return response;
      });
    const {assignmentBook}=await import("@/lib/skills/assignments");
    const {toolDescriptors}=await import("@/lib/mcp/tools");
    const {assignment}=await import("../../integrations/fabric1/assignment.mjs");
    const assignments=assignmentBook();
    const chosen=assignment(assignments,{mode:"read",skills:["check-stability","verify-handoffs"]});
    const descriptors=toolDescriptors();
    const requested:string[]=[];
    const scoped=client({profiles,tools:manifest.mcp.tools,descriptors,assignments},
      {FABRIC_MCP_URL:origin+"/acme",FABRIC_TOKEN:"managed-fixture-token"},
      (input:URL,init:RequestInit)=>{
        requested.push(JSON.parse(String(init.body)).params.name);
        return gateway.fetch(new Request(input,init));
      },chosen);
    expect(await scoped.verify()).toMatchObject({status:"matched",matched:1,scope:"client_filter",requests:1});
    expect(requested).toEqual(["admetos_describe"]);
    expect((await scoped.tools()).map((t:{name:string})=>t.name)).toEqual(["simulate_assembly"]);
    const growth=await scoped.call("simulate_assembly",{source:"handoff",switching:{}});
    expect(growth.isError).not.toBe(true);
    expect(JSON.stringify(growth.structuredContent)).toContain("cycle");
    await expect(scoped.call("save_assembly",{})).rejects.toThrow("outside_profile");
    expect(requested.filter(t=>t==="admetos_call")).toHaveLength(1);
    expect(await bridge.doctor()).toMatchObject({ available: 3, missingOrRestricted: [] });
    if (sizes.length || process.env.FABRIC_FILTER_CHECK === "1") {
      const total = Buffer.byteLength(JSON.stringify(list.result));
      expect(sizes).toHaveLength(1);
      expect(sizes[0]).toBeLessThan(total / 10);
      console.log("Admetos tools/list result bytes · all and guide", total, sizes[0]);
    }
    const area = await bridge.call("get_product_map", { area: "projects" });
    expect(area.isError).toBeFalsy();
    expect(JSON.stringify(area)).toContain("launch_project");
    const feedback = client({profiles,tools:manifest.mcp.tools},{FABRIC_MCP_URL:origin+"/acme",FABRIC_PROFILE:"feedback",FABRIC_TOKEN:"managed-fixture-token"},
      (input:URL,init:RequestInit)=>gateway.fetch(new Request(input,init)));
    expect(await feedback.doctor()).toMatchObject({available:11,missingOrRestricted:[]});
    expect(JSON.stringify(await feedback.call("get_skill",{name:"run-feedback"}))).toContain("Run feedback");
    const repos=createMockRepositories();
    const user=await repos.users.provision({externalId:login.externalId,workspaceId:login.workspaceId,name:"Ada",email:"ada@example.test"});
    const owner={...user,plan:"Builder" as const};
    const library=catalog({repos,runs:createRunService(repos),now:Date.now});
    const publish=async(id:string)=>{
      const draft=await library.draft(owner,{plan:{name:id,goal:"Check the proposal",tasks:[{id,title:id,failureRate:0}]}});
      const report=await library.evaluateVersion(owner,draft.id,{seed:137,trials:128,rounds:1});
      await library.review(owner,draft.id,"publish",report.id);
      const packet=await feedback.call("get_system",{version:draft.id,feedback:""});
      expect(JSON.stringify(packet)).toContain(id);
      return {version:draft.id,input:id,output:id};
    };
    const build=await publish("Proposal"),review=await publish("Test");
    // Exercise the distributed controller through the actual Admetos
    // catalog, signed exchange, policy check and Fabric1 call handler.
    const studyClient=client({profiles,tools:manifest.mcp.tools},{FABRIC_MCP_URL:origin+"/acme",FABRIC_PROFILE:"designer",FABRIC_TOKEN:"managed-fixture-token"},
      (input:URL,init:RequestInit)=>gateway.fetch(new Request(input,init)));
    const run=await studyClient.study({format:"fabric1.study.v1",source:{assembly:{
      name:"Pair of checks",goal:"Check the proposal",policy:{target:.8},
      wiring:{parts:[{id:"writing",version:build.version},{id:"review",version:review.version}],
        links:[{from:"writing",to:"review",mode:"results"}]}}},
      options:{objective:"balanced",trials:128,seed:32987},mix:[70,20,10],shift:15});
    expect(run.steps.map((s:{tool:string})=>s.tool),JSON.stringify(run)).toEqual(["draft_system","evaluate_system","get_evaluation"]);
    expect(run.status,JSON.stringify(run)).not.toBe("stopped");
    expect(run.initial).toMatchObject({paths:1,target:.8});
    const viaGateway=await library.version(owner,run.initial!.version);
    expect(viaGateway.state).toBe("draft");
    expect(viaGateway.hierarchy?.frames.map(f=>f.path)).toEqual(["writing","review"]);
    const loop=await feedback.call("draft_system",{name:"Commissioning",goal:"Check a proposal",
      feedback:{build,review,rounds:2,accept:{op:"gte",value:80,field:"score"}}});
    expect(loop.isError,JSON.stringify(loop)).toBeFalsy();
    expect(JSON.stringify(loop)).toContain("accepted");
    await expect(feedback.call("work_project",{op:"claim"})).rejects.toThrow("outside_profile");
    const studio = client({ profiles, tools: manifest.mcp.tools }, { FABRIC_MCP_URL: origin + "/acme", FABRIC_PROFILE: "studio", FABRIC_TOKEN: "managed-fixture-token" },
      (input: URL, init: RequestInit) => gateway.fetch(new Request(input, init)));
    const nested = await studio.call("inspect_assembly", { source: "drive", path: "cooling.pack" });
    expect(nested.isError, JSON.stringify(nested)).toBeFalsy();
    expect(JSON.stringify(nested)).toContain("cooling.pack.coil");
    const share = await studio.call("simulate_assembly", {source:"motors",path:"depot.east",
      balance:{also:["depot.west"],first:160,last:320}});
    expect(share.isError,JSON.stringify(share)).toBeFalsy();
    expect(JSON.stringify(share)).toContain("65.073");
    const banks=await studio.call("simulate_assembly",{source:"grid",sharing:{stock:"energy",from:"3",limit:1}});
    expect(banks.isError,JSON.stringify(banks)).toBeFalsy();
    expect(JSON.stringify(banks)).toContain("60.549");
    const checked = await studio.call("check_states", { source:"drive",view:"interlock" });
    expect(JSON.stringify(checked)).toContain("cooling.pack");
    const states=client({profiles,tools:manifest.mcp.tools},{FABRIC_MCP_URL:origin+"/acme",FABRIC_PROFILE:"states",FABRIC_TOKEN:"managed-fixture-token"},
      (input:URL,init:RequestInit)=>gateway.fetch(new Request(input,init)));
    expect(await states.doctor()).toMatchObject({available:5,missingOrRestricted:[]});
    expect(JSON.stringify(await states.call("get_skill",{name:"ensure-progress"}))).toContain("Ensure progress");
    const cycle=["language.served","vision.served","planning.served"];
    const steps=await states.call("check_states",{source:"lab",cycle,view:"progress_goals",limit:1});
    expect(steps.isError,JSON.stringify(steps)).toBeFalsy();
    expect(JSON.stringify(steps)).toContain("language.served");
    expect(JSON.stringify(await states.call("get_skill",{name:"coordinate-service"}))).toContain("Coordinate service");
    const lab=await states.call("save_assembly",{source:"lab",patch:{progress:{cycle,exercise:"two_rounds"}}});
    expect(lab.isError,JSON.stringify(lab)).toBeFalsy();
    expect(JSON.stringify(lab)).toContain("fs_");
    const proposal=await states.call("check_states",{source:"line",view:"progress",rule:"pair",exercise:"two_pairs"});
    expect(proposal.isError,JSON.stringify(proposal)).toBeFalsy();
    expect(JSON.stringify(proposal)).toContain("returnWithin");
    const schedule={rule:"pair",preference:"direct",required:["two_pairs"]};
    const plan=await states.call("check_states",{source:"line",...schedule,view:"progress_requirements",limit:2});
    expect(plan.isError,JSON.stringify(plan)).toBeFalsy();
    expect(JSON.stringify(plan)).toContain("missedBefore");
    expect(JSON.stringify(await states.call("get_skill",{name:"design-from-scenarios"}))).toContain("Design from scenarios");
    const constrained=await states.call("save_assembly",{source:"line",patch:{progress:schedule}});
    expect(constrained.isError,JSON.stringify(constrained)).toBeFalsy();
    expect(JSON.stringify(constrained)).toContain("fs_");
    const applied=await states.call("save_assembly",{source:"line",patch:{progress:{rule:"pair",exercise:"two_pairs"}}});
    expect(applied.isError,JSON.stringify(applied)).toBeFalsy();
    expect(JSON.stringify(applied)).toContain("fs_");
    await expect(states.call("run_experiment",{source:"line"})).rejects.toThrow("outside_profile");
    const origins=await studio.call("simulate_assembly",{source:"water",balance:{origin:{view:"history"}},offset:960,limit:1});
    expect(origins.isError,JSON.stringify(origins)).toBeFalsy();
    expect(JSON.stringify(origins)).toContain("atMaximum");
    expect(JSON.stringify(origins)).toContain("fo_");
    const saved = await studio.call("save_assembly", { source: "water" });
    expect(saved.isError, JSON.stringify(saved)).toBeFalsy();
    expect(JSON.stringify(saved)).toContain("fs_");
    const invoke = await connect({ FABRIC_MCP_URL: origin + "/acme", FABRIC_WORKER_TOKEN: "managed-fixture-token" },
      (request) => gateway.fetch(request));
    expect(await invoke("project_queue", { role: "Analyst", readOnly: true })).toMatchObject({ ready: [], due: [] });
    // Run one blind record through this checkout of the gateway. Only the
    // local operator fixture creates a project and approves publication.
    const {projects}=await import("@/domain/cloud/projects");
    const {studioService}=await import("@/domain/studio/service");
    const {shiftTransfer}=await import("@/domain/studio/examples/shift-transfer");
    const {checkTransition}=await import("@/domain/studio/transitions/agent");
    const {assemble}=await import("@/domain/studio/assemble");
    const {observationOrder}=await import("@/domain/cloud/timed/order");
    const {openWorkSession}=await import("../../workers/signals/session");
    const {runObservation,sealObservation}=await import("../../integrations/fabric1/observations.mjs");
    const model=assemble(shiftTransfer());
    const persistence=studioService(repos),jobs=projects({repos,runs:createRunService(repos),now:Date.now});
    const {id:source}=await persistence.save(owner,model.book);
    const analysis=await checkTransition(model,{preset:"transfer",show:"timed",timing:{}});
    if(!("digest" in analysis))throw Error("Missing study.");
    const v=await library.timed(owner,{source,expected:analysis.digest,preset:"transfer"});
    const ev=await library.evaluateVersion(owner,v.id,{trials:128,seed:11});
    await library.review(owner,v.id,"publish",ev.id);
    const project=await jobs.start(owner,v.id,"Private context","guard");
    const {project:live,plan:verified}=await jobs.detail(owner,project.id);
    const t=verified.tasks.find(t=>t.id==="observe_0_0")!;
    const file=await sealObservation(observationOrder(live,verified,t,Date.now(),5,false));
    const session=await openWorkSession({FABRIC_MCP_URL:origin+"/acme",FABRIC_WORKER_TOKEN:"managed-fixture-token",
      FABRIC_MANDATE_ID:workerMandate},req=>gateway.fetch(req));
    const {subject}=file.order;
    const recorded=await runObservation(session,file,{format:"fabric1.observed-job.v1",subject,issued:0,arrived:3,
      value:1,evidence:"meter.101"},{costMicros:11});
    expect(recorded).toMatchObject({calls:2,status:"recorded",committedMicros:11});
    expect(govern.requests.slice(-2).map((r:{context:{mandate?:string}})=>r.context.mandate)).toEqual([workerMandate,workerMandate]);
    const after=await jobs.detail(owner,project.id);
    expect(after.project.work[t.id]).toMatchObject({phase:"done",evidence:"meter.101",charged:11});
    expect(after.project.work["review_0"].phase).toBe("pending");
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 30_000);

it("dispatches an isolated parallel wave through the real MCP service, replaying only lost receipts", async () => {
  const { repos, ctx, services, token } = await setup();
  const { version } = await rpc(token, "draft_system", { name: "Release", goal: "Compare two analyses", tasks: [
    ...["Latency", "Rollback"].map((id) => ({ id, title: id, role: "Analyst", skills: ["work-a-project"], failureRate: 0 })),
    { id: "Gate", title: "Sign off", kind: "approval", needs: ["Latency", "Rollback"], failureRate: 0, costMicros: 0 }
  ] });
  const evaluation = await rpc(token, "evaluate_system", { version, seed: 120 });
  await catalog({ repos, runs: createRunService(repos), now: Date.now }).review(ctx, version, "publish", evaluation.id);
  const { id: project } = await rpc(token, "launch_project", { version, input: "Sample change 483", key: "case-483" });
  const worker = await services.protocol.createToken(ctx, { name: "Worker", capabilities: ["runs:read", "runs:write", "systems:read"] });
  const processed: string[] = [];
  const env = { DISPATCH_SECRET: "d".repeat(40), FABRIC_MCP_URL: url, FABRIC_WORKER_TOKEN: worker.secret, FLEET_ROLE: "Analyst",
    PERFORMER: { fetch: async (req: Request) => {
      const { task, procedures } = await req.json();
      expect(procedures[0].name).toBe("work-a-project");
      expect(task.input).toBe("Sample change 483");
      expect(req.headers.get("idempotency-key")).toBe(project + "." + task.instructions + ".1");
      expect(req.headers.has("authorization")).toBe(false);
      processed.push(task.instructions);
      return Response.json({ result: "Referenced test report", success: true, costMicros: 200 });
    } } };
  let skillRequests = 0;
  let reports = 0;
  const net = async (req: Request) => {
    const { params } = await req.clone().json();
    if (params.name === "get_skill") skillRequests++;
    const response = await POST(req);
    if (params.arguments.op === "report" && ++reports === 1) throw Error("Lost receipt");
    return response;
  };
  const call = async (payload?: object) => {
    const req = new Request("https://worker.test/v1/" + (payload ? "dispatch" : "queue"), {
      method: payload ? "POST" : "GET", headers: headers(env.DISPATCH_SECRET), body: payload ? JSON.stringify(payload) : undefined
    });
    return (await handle(req, env, net)).json();
  };
  expect((await call()).ready).toContain(project);
  const wave = { project, key: "wave-1" };
  const result = await call(wave);
  expect(result.items?.map((i: { status: string }) => i.status), JSON.stringify(result)).toEqual(["reported", "reported"]);
  expect(reports).toBe(3);
  expect(skillRequests).toBe(1);
  expect((await call(wave)).items).toEqual([{ status: "duplicate" }, { status: "duplicate" }]);
  expect(processed.sort()).toEqual(["Latency", "Rollback"]);
  expect(JSON.stringify(result)).not.toContain("Sample change 483");
  expect((await call()).ready).not.toContain(project);
  expect(await rpc(token, "get_project", { project })).toMatchObject({ completed: 2, reviews: ["Gate"], spent: 400 });
}, 20000);

it("minimizes schedule evidence and checks explicit scopes and snapshot binding over MCP", async () => {
  const { repos, ctx, services, token } = await setup();
  const { createSample } = await import("@/app/preview/sample");
  const { examplePlan } = await import("@/app/preview/replay-example");
  const { outcomeOf } = await import("@/domain/cloud/evidence");
  const { OUTCOME_KIND } = await import("@/domain/cloud/kinds");
  const versions = catalog({ repos, runs: createRunService(repos), now: Date.now });
  const plan = await versions.draft(ctx, { plan: examplePlan });
  const version = plan.id;
  const score = await versions.evaluateVersion(ctx, version, { trials: 256 });
  await versions.review(ctx, version, "publish", score.id);
  const sample = createSample();
  const id = sample.exampleReplay();
  for (const info of sample.snapshot().projects.filter((p) => p.version === id)) {
    const detail = await sample.read("/?project=" + info.id) as { project: import("@/domain/cloud/runtime").Project };
    await repos.documents.commit({ put: { workspaceId: ctx.workspaceId, refId: version, id: info.id, kind: OUTCOME_KIND,
      expectedRev: -1, data: outcomeOf(detail.project, examplePlan) } });
  }
  const restricted = await services.protocol.createToken(ctx, { name: "Drafts", capabilities: ["systems:write"] });
  const measure = { version, replay: true, limit: 1 };
  await rpc(restricted.secret, "measure_system", measure, true);
  const result = await rpc(token, "measure_system", measure);
  expect(result).toMatchObject({ state: "candidate", train: 16, holdout: { n: 8, faster: 8 } });
  expect(result.weights).toHaveLength(1);
  expect(JSON.stringify(result)).not.toMatch(/Simulated incident|Sample receipt|sample-A/);
  const request = { version, snapshot: result.origin.snapshot };
  await rpc(restricted.secret, "refine_system", request, true);
  await rpc(token, "refine_system", { ...request, report: score.id }, true);
  await rpc(token, "refine_system", { version }, true);
  await rpc(token, "refine_system", { ...request, snapshot: "a".repeat(64) }, true);
  const draft = await rpc(token, "refine_system", request);
  expect(draft.state).toEqual("draft");
  expect(draft.evaluation.version).toEqual(draft.version);
  await versions.review(ctx, draft.version, "publish", draft.evaluation.id);
  expect((await versions.version(ctx, draft.version)).state).toEqual("published");
});

it("builds a routed project through MCP and dispatches only the selected branch to the fleet", async () => {
  const { repos, ctx, services, token } = await setup();
  const { examples } = await import("@/domain/cloud/plan");
  const input = examples["Support routing"];
  const { version } = await rpc(token, "draft_system", input);
  const system = await rpc(token, "get_system", { version });
  expect(system.tasks[0].routes).toEqual(["billing", "technical", "unclear"]);
  expect(system.tasks[1].when).toEqual({ task: "triage", route: "billing" });
  const evaluation = await rpc(token, "evaluate_system", { version });
  expect(evaluation).toMatchObject({ paths: 3, held: [] });
  await catalog({ repos, runs: createRunService(repos), now: Date.now }).review(ctx, version, "publish", evaluation.id);
  const { id: project } = await rpc(token, "launch_project", { version, input: "Software failure", key: "triage-1" });
  const worker = await services.protocol.createToken(ctx, { name: "Worker", capabilities: ["runs:read", "runs:write", "systems:read"] });
  const processed: string[] = [];
  for (const role of ["Triage", "Billing", "Support", "Writer"]) {
    const env = { DISPATCH_SECRET: "d".repeat(40), FABRIC_MCP_URL: url, FABRIC_WORKER_TOKEN: worker.secret, FLEET_ROLE: role,
      PERFORMER: { fetch: async (req: Request) => {
        const { task } = await req.json();
        processed.push(task.role);
        if (role === "Triage") expect(task.routes).toEqual(system.tasks[0].routes);
        if (role === "Writer") expect(task.inputs).toEqual([{ id: "diagnose", output: "Support result" }]);
        return Response.json({ result: role + " result", success: true, costMicros: 200, ...(role === "Triage" && { route: "technical" }) });
      } } };
    const req = new Request("https://worker.test/v1/dispatch", { method: "POST", headers: headers(env.DISPATCH_SECRET),
      body: JSON.stringify({ project, key: "wave-" + role, count: 1 }) });
    const receipt = await (await handle(req, env, POST)).json();
    if (role !== "Billing") expect(receipt.items?.[0].status).toBe("reported");
  }
  expect(processed).toEqual(["Triage", "Support", "Writer"]);
  expect(await rpc(token, "get_project", { project })).toMatchObject({ completed: 3, skipped: 2, spent: 600 });
  expect(await rpc(token, "get_project", { project, taskId: "triage" })).toMatchObject({ route: "technical" });
  expect(await rpc(token, "measure_system", { version })).toMatchObject({ unresolvedPaths: 0, pathCount: 3, pathsSeen: 1,
    paths: [{ decisions: [{ task: "triage", route: "technical" }], seen: 1, completed: 1, meanCostMicros: 600 }] });
}, 30000);

it("confirms a panel through a scoped agent and stops asking workers once a majority is certain", async () => {
  const { repos, ctx, services, token } = await setup();
  const { examples } = await import("@/domain/cloud/plan");
  const { TRIAL_KIND } = await import("@/domain/cloud/kinds");
  const { assignment } = await import("@/domain/cloud/benchmark");
  const { version } = await rpc(token, "draft_system", examples["Support routing"]);
  const score = await rpc(token, "evaluate_system", { version });
  const library = catalog({ repos, runs: createRunService(repos), now: Date.now });
  await library.review(ctx, version, "publish", score.id);
  const info = await rpc(token, "register_benchmark", {
    key: "panel-input", name: "Decisions", version, output: "triage", grader: "route", repetitions: 3,
    cases: Array.from({ length: 12 }, (_, i) => ({ input: "private-request-" + i, expected: "billing" }))
  });
  const actions = { benchmark: info.id };
  await rpc(token, "refine_system", actions, true);
  // Immutable observation fixtures. The Convex test exercises the dispatch and receipt path in full.
  for (let slot = 0; slot < info.trials; slot++) {
    const id = "prj_" + String(slot).padStart(32, "0");
    const { repetition } = assignment(info, slot);
    const pass = repetition > 1;
    await repos.documents.commit({ put: { kind: TRIAL_KIND, workspaceId: ctx.workspaceId, refId: info.id, id, expectedRev: -1,
      data: { slot, project: id, closed: true, state: "completed", route: pass ? "billing" : "technical", pass,
        decision: { spent: 200, tokens: 100 }, costMicros: 600, reserved: 0, elapsedMs: 3000 }
    } });
  }
  const report = await rpc(token, "get_benchmark", actions);
  expect(report.voting).toMatchObject({ origin: { benchmark: info.id, task: "triage", limit: 3 } });
  expect(JSON.stringify(report)).not.toContain("private-request-");
  const writer = await services.protocol.createToken(ctx, { name: "Writer", capabilities: ["systems:write"] });
  await rpc(writer.secret, "refine_system", actions, true);
  await rpc(token, "refine_system", { ...actions, report: score.id }, true);
  const draft = await rpc(token, "refine_system", actions);
  expect(draft.state).toBe("draft");
  const detail = await rpc(token, "get_system", { version: draft.version });
  expect(detail.tasks[0].voteLimit).toBe(3);
  expect(detail.voting.benchmark).toBe(info.id);
  await library.review(ctx, draft.version, "publish", draft.evaluation.id);
  const { id: project } = await rpc(token, "launch_project", { version: draft.version, input: "Invoice", key: "fresh-input" });
  const worker = await services.protocol.createToken(ctx, { name: "Operator", capabilities: ["runs:write", "runs:read", "systems:read"] });
  const env = { DISPATCH_SECRET: "f".repeat(40), FABRIC_MCP_URL: url, FABRIC_WORKER_TOKEN: worker.secret, FLEET_ROLE: "Triage",
    PERFORMER: { fetch: async (req: Request) => {
      const { task } = await req.json();
      expect(task).not.toHaveProperty("votes");
      return Response.json({ result: "Invoice", success: true, costMicros: 200, route: "billing" });
    } } };
  for (const [i, expected] of ["vote_recorded", "reported", "idle"].entries()) {
    const dispatch = new Request("https://worker.test/v1/dispatch", { method: "POST", headers: headers(env.DISPATCH_SECRET),
      body: JSON.stringify({ project, key: "decision-wave-" + i, count: 1 }) });
    expect((await (await handle(dispatch, env, POST)).json()).items[0].status).toBe(expected);
  }
  expect(await rpc(token, "get_project", { project, taskId: "triage" })).toMatchObject({
    phase: "done", attempt: 2, charged: 400, votesReceived: 2, route: "billing"
  });
}, 30000);

it("converts Poggle via MCP, keeps a draft gated, and exports only a portable plan", async () => {
  const { token } = await setup();
  const source = { graph: {
    nodes: [
      { node_key: "start", node_type: "start" },
      { node_key: "extract", node_type: "transform", config: { system_prompt: "private", user_prompt_template: "{{topic}}" } },
      { node_key: "end", node_type: "end" }
    ],
    edges: [{ source_node_key: "start", target_node_key: "extract" }, { source_node_key: "extract", target_node_key: "end" }]
  }, user_id: "not-for-export", trigger_id: "not-for-export" };
  const identity = { name: "Extract", goal: "Explore research results" };
  await rpc(token, "draft_system", { ...identity, includeText: true }, true);
  await rpc(token, "draft_system", { ...identity, steps: "unsafe mix", source }, true);
  const draft = await rpc(token, "draft_system", { ...identity, source });
  expect(draft).toMatchObject({ state: "draft", tasks: 2, source: "Poggle" });
  await rpc(token, "launch_project", { version: draft.version, input: "placeholder", key: "premature" }, true);
  const file = await rpc(token, "get_system", { version: draft.version, portable: true });
  expect(Object.keys(file).sort()).toEqual(["format", "plan"]);
  expect(JSON.stringify(file)).not.toMatch(/private|not-for-export|trigger_id|user_id|source_node/);
  const copied = await rpc(token, "draft_system", { ...identity, name: "Copy", source: file });
  expect(copied).toMatchObject({ state: "draft", tasks: 2, source: "Fabric1" });
  expect(copied.version).not.toEqual(draft.version);
  expect((await rpc(token, "get_system", { version: copied.version, full: true })).tasks).toEqual(file.plan.tasks);
  await rpc(token, "draft_system", { ...identity, source: file, bindings: { fake: "abc" } }, true);
  await rpc(token, "draft_system", { ...identity, source: { ...file, approvals: ["all"] } }, true);
});

it("imports a procedure as a draft and prepares Operate arguments only after human publication", async () => {
  const { repos, ctx, token } = await setup();
  const source = { sop: { title: "Intake", category: "support", status: "published",
    body: "Private SOP details", steps: [{ text: "Check scope" }, { text: "Verify owner" }] } };
  const draft = { name: "Intake", goal: "Review scope and owner", source };
  const { version, state, tasks } = await rpc(token, "draft_system", draft);
  expect({ state, tasks }).toEqual({ state: "draft", tasks: 2 });
  const operate = { listId: "list_1", mode: "checklist" };
  await rpc(token, "get_system", { version, operate }, true);
  const score = await rpc(token, "evaluate_system", { version, trials: 128 });
  const library = catalog({ repos, runs: createRunService(repos), now: Date.now });
  await library.review(ctx, version, "publish", score.id);
  await rpc(token, "get_system", { version, operate, full: true }, true);
  const args = await rpc(token, "get_system", { version, operate });
  expect(args).toMatchObject({ sourceVersion: version, sourceUrn: "urn:admetos:pipes:blueprint:" + version, listId: "list_1" });
  expect(args.steps).toHaveLength(2);
  expect(args.steps[0].gate.criteria[0]).toMatchObject({ kind: "approvals", must: true, min: 1 });
  expect(JSON.stringify(args)).not.toContain("Private SOP details");
  const assisted = await rpc(token, "draft_system", { ...draft, assist: true });
  expect(assisted.tasks).toBe(4);
  const evaluation = await rpc(token, "evaluate_system", { version: assisted.version, trials: 128 });
  await library.review(ctx, assisted.version, "publish", evaluation.id);
  await rpc(token, "get_system", { version: assisted.version, operate }, true);
  const minimal = await rpc(token, "get_system", { version: assisted.version, operate: { ...operate, mode: "supervision" } });
  expect(minimal.steps).toHaveLength(3);
  expect(JSON.stringify(minimal)).not.toMatch(/Check scope|Private SOP details|Verify owner/);
});

it("allows a scoped designer to test a whole-number policy and draft it without receiving private cases", async () => {
  const { repos, ctx, token } = await setup();
  const { invoicePlan, invoiceCases, invoiceChoice, invoiceThresholds } = await import("@/app/preview/invoice-fixture");
  const { TRIAL_KIND } = await import("@/domain/cloud/kinds");
  const { version } = await rpc(token, "draft_system", invoicePlan);
  const score = await rpc(token, "evaluate_system", { version });
  const library = catalog({ repos, runs: createRunService(repos), now: Date.now });
  await library.review(ctx, version, "publish", score.id);
  const info = await rpc(token, "register_benchmark", {
    key: "propose-rule", name: "Review route", version, output: "threshold", grader: "route", repetitions: 1,
    thresholds: invoiceThresholds, cases: invoiceCases
  });
  const action = { benchmark: info.id };
  await rpc(token, "refine_system", action, true);
  for (const [slot, row] of invoiceCases.entries()) {
    const id = "prj_" + String(slot).padStart(32, "0");
    const route = invoiceChoice(row.input);
    await repos.documents.commit({ put: { kind: TRIAL_KIND, workspaceId: ctx.workspaceId, refId: info.id, id, expectedRev: -1,
      data: { slot, project: id, closed: true, state: "completed", pass: route === row.expected, route,
        decision: { spent: 900, tokens: 120 }, costMicros: 1500, reserved: 0, elapsedMs: 3000 }
    } });
  }
  const result = await rpc(token, "get_benchmark", action);
  expect(result.threshold).toMatchObject({ state: "proposal", decision: { tokens: 2880 }, origin: { field: "amount", value: 1000 } });
  expect(JSON.stringify(result)).not.toMatch(/"(?:input|expected)":/);
  expect(result).not.toHaveProperty("trials");
  const draft = await rpc(token, "refine_system", action);
  const detail = await rpc(token, "get_system", { version: draft.version });
  expect(detail).toMatchObject({ state: "draft", parent: version, threshold: result.threshold.origin });
  expect(await rpc(token, "measure_system", { version: draft.version, shadow: true })).toMatchObject({ compared: 0, parent: version });
  await rpc(token, "measure_system", { version: draft.version, replay: true, shadow: true }, true);
  expect(detail.tasks[0]).toMatchObject({ kind: "rule", rule: { field: "amount", op: "gte", value: 1000 } });
  await rpc(token, "launch_project", { version: draft.version, input: '{"amount":1000}', key: "test-proposal" }, true);
}, 30000);

it("forecasts fleet demand with compact MCP results without starting a project", async () => {
  const { token } = await setup();
  const { examples } = await import("@/domain/cloud/plan");
  const { version } = await rpc(token, "draft_system", examples["Support routing"]);
  const capacity = { projects: 24, maxSlots: 32, intervalMs: 10000, targetMs: 180000 };
  const forecast = await rpc(token, "measure_system", { version, capacity, limit: 2 });
  expect(forecast).toMatchObject({ method: "fleet-calendar.v1", state: "sensitive", selected: { size: 6, met: 24 },
    checks: { burst: { met: 10 }, stress: { met: 0 } } });
  expect(forecast.allocation).toHaveLength(4);
  expect(forecast.waits.length).toBeLessThanOrEqual(2);
  expect(forecast).not.toHaveProperty("designs");
  expect(JSON.stringify(forecast)).not.toMatch(/instructions|doneWhen/);
  await rpc(token, "measure_system", { version, replay: true, capacity }, true);
  await rpc(token, "measure_system", { version, capacity: { ...capacity, projects: 129 } }, true);
  expect((await rpc(token, "list_projects", {})).items).toEqual([]);
});

it("limits a stock comparison to a read grant and saves the exact reviewed installation",async()=>{
  const {ctx,services,token}=await setup();
  const analyst=await services.protocol.createToken(ctx,{name:"Storage reader",capabilities:["systems:read"],mcpTools:["inspect_assembly","simulate_assembly"]});
  const saved=await rpc(token,"save_assembly",{source:"grid"});
  const read=analyst.secret,source=saved.id;
  const summary=await rpc(read,"inspect_assembly",{source,view:"sharing",target:"south.clinic.energy",limit:1});
  expect(summary).toMatchObject({owner:"energy",totalDesigns:"5",total:6,next:1});
  const sharing={stock:"energy",limit:2,locations:true};
  const page=await rpc(read,"simulate_assembly",{source,sharing});
  expect(page).toMatchObject({source,metric:{unit:"kwh"},total:"5",next:"2",original:{value:0,opening:160}});
  const next=await rpc(read,"simulate_assembly",{source,sharing:{...sharing,from:page.next,expected:page.id}});
  const [north,south]=next.entries;
  expect(north.result.value).toBeCloseTo(116.823,2);
  expect(south.result.value).toBeCloseTo(60.55,2);
  const separate={source,stock:"energy",index:"3",expected:south.id};
  await rpc(read,"save_assembly",{source,patch:{separate}},true);
  await rpc(token,"save_assembly",{source,patch:{separate:{...separate,index:"2"}}},true);
  await rpc(token,"save_assembly",{source,patch:{separate,settings:{}}},true);
  const draft=await rpc(token,"save_assembly",{source,patch:{separate}});
  expect(draft).toMatchObject({id:south.id,parent:source});
  const local={source,patch:{sharing:{stock:"energy",path:"north",members:["shop.charge"]}}};
  const revised=await rpc(token,"save_assembly",local);
  expect(await rpc(read,"inspect_assembly",{source:revised.id,view:"sharing",target:"energy"})).toMatchObject({total:5});
  expect(await rpc(read,"inspect_assembly",{source:revised.id,view:"sharing",path:"south"})).toMatchObject({items:[{joined:2},{},{}]});
  for(const options of [{path:""},{events:false},{timing:{}},{settings:{}},{loop:true},{balance:{}},{samples:2},{offset:0},
    {sharing:{...sharing,unknown:true}},{sharing:{...sharing,expected:page.id,finer:true}}])
    await rpc(read,"simulate_assembly",{source,sharing,...options},true);
});

it("pins material origins over a read-only grant and rejects mixed, stale and unscoped pages",async()=>{
  const {ctx,services,token}=await setup();
  const analyst=await services.protocol.createToken(ctx,{name:"Origin reader",capabilities:["systems:read"],mcpTools:["simulate_assembly"]});
  const read=analyst.secret,source=(await rpc(token,"save_assembly",{source:"water"})).id;
  const call=(origin:Record<string,unknown>,params:Record<string,unknown>={},reject=false)=>
    rpc(read,"simulate_assembly",{source,balance:{origin},...params},reject);
  const q=await call({});
  expect(q).toMatchObject({source,unit:"m^3",interval:[0,960],verified:true,supply:8880,demand:9000,
    from:{keys:["direct/rain"]},to:{keys:["direct/supply"]}});
  expect(q.id).toMatch(/^fo_[a-f0-9]{64}$/);
  expect(q.balance).toMatch(/^fb_[a-f0-9]{64}$/);
  expect(q.minimum).toBeCloseTo(4997.85,6);
  expect(JSON.stringify(q).length).toBeLessThan(1000);
  const inputs=await call({}, {balance:{expected:q.balance,origin:{view:"inputs"}},limit:1});
  expect(inputs).toMatchObject({total:4,next:1,items:[{key:"direct/rain"}]});
  expect(inputs.ledger).toMatch(/^fl_[a-f0-9]{64}$/);
  const more=await call({expected:inputs.ledger,view:"inputs"},{offset:1,limit:1});
  expect(more.items).toMatchObject([{key:"open/source.volume"}]);
  await call({expected:"fl_"+"0".repeat(64),view:"outputs"},{},true);
  const group={expected:q.id,from:q.from,to:q.to};
  const history=await call({...group,view:"history"},{offset:959,limit:2});
  expect(history).toMatchObject({total:961,id:q.id});
  expect(history.items[1]).toEqual([960,48,8880,9000,q.minimum,q.maximum]);
  const summary=await call({from:{keys:["direct/rain"],first:480},to:{keys:["direct/supply"],last:480}});
  expect(summary).toMatchObject({supply:4440,demand:4200,minimum:0,maximum:0,aggregate:[0,4200]});
  for(const args of [{from:{keys:["direct/rain","direct/rain"]}},{to:{keys:["numeric/transfer"]}},
    {...group,from:{keys:["direct/rain"],last:480}},{view:"outputs",expected:q.id},{format:"file"}])await call(args,{},true);
  for(const params of [{offset:2},{loop:true},{balance:{origin:{},view:"links"}},{balance:{first:1,expected:q.balance,origin:{}}}])
    await call({},params,true);
  await rpc(read,"save_assembly",{source},true);
});

it("reconciles a fleet over read scope and refuses mixed requests and stale pages",async()=>{
  const {ctx,services,token}=await setup();
  const analyst=await services.protocol.createToken(ctx,{name:"Balance reader",capabilities:["systems:read"],mcpTools:["simulate_assembly"]});
  const saved=await rpc(token,"save_assembly",{source:"motors"});
  const read=analyst.secret,source=saved.id;
  const params={source,path:"depot.east",balance:{also:["depot.west"],first:160,last:320}};
  const result=await rpc(read,"simulate_assembly",params);
  expect(result).toMatchObject({source,unit:"motor",interval:[160,320],consistent:true,stores:8,negative:0});
  expect(result.delta).toBeCloseTo(65.0735,3);
  expect(result.id).toMatch(/^fb_[0-9a-f]{64}$/);
  const detail={...params,balance:{...params.balance,view:"crossings",expected:result.id},limit:1};
  expect(await rpc(read,"simulate_assembly",detail)).toMatchObject({id:result.id,total:6,next:1});
  await rpc(read,"simulate_assembly",{...detail,settings:{"depot.split":.47}},true);
  for(const args of [{events:false},{loop:true},{samples:5},{timing:{}},{response:{}},
    {path:"depot"},{path:"depot.west.test.queue"},{balance:{extra:true}},{balance:{first:2,last:1}}])
    await rpc(read,"simulate_assembly",{...params,...args},true);
  await rpc(read,"save_assembly",{source},true);
  await rpc(read,"inspect_assembly",{source},true);
});

it("performs a scoped studio round trip with small results and no implicit deployment", async () => {
  const { ctx, token, services, issue } = await setup();
  const list = async (key: string) => (await (await send(key, message("tools/list"), "?profile=studio")).json()).result.tools;
  const studio = await list(token);
  expect(studio.map((t: { name: string }) => t.name)).toContain("simulate_assembly");
  const system = await services.systems.create(ctx, { name: "Private", description: "Scoped" });
  const scoped = await issue("scoped", system);
  expect(JSON.stringify(await list(scoped))).not.toContain("inspect_assembly");
  await rpc(scoped, "inspect_assembly", {}, true);
  const reader = await services.protocol.createToken(ctx, { name: "Analyst", capabilities: ["systems:read"] });
  await rpc(reader.secret, "save_assembly", { source: "drive" }, true);
  expect((await rpc(reader.secret, "inspect_assembly", {})).examples).toContain("company");
  const boundary = await rpc(token, "inspect_assembly", { source: "drive", path: "cooling.pack", limit: 1 });
  expect(boundary.children.next).toBe(1);
  expect(JSON.stringify(boundary).length).toBeLessThan(500);
  const trace = await rpc(token, "inspect_assembly", {
    source: "drive", view: "impact", path: "cooling.pack.coil.capacity", target: "cooling.pack.coil.temperature"
  });
  expect(trace.reachable).toBe(true);
  const result = await rpc(token, "simulate_assembly", { source: "drive", path: "shaft.rpm", samples: 6 });
  expect(result.series.samples).toHaveLength(6);
  expect(result.series.end).toBeCloseTo(1718.87, 2);
  expect(result.series.maximum[1]).toBeGreaterThan(result.series.end);
  const studySource = await rpc(token, "save_assembly", { source: "research" });
  const config = { release: studySource.id, spec: { axes: [{ path: "data.capacity", values: [6,7,8] }],
    validation: [{ "lab.base": 12 }], objective: { reading: 2, direction: "max" } } };
  const record = await rpc(token, "run_experiment", config);
  expect(record.confirmed).toBe(true);
  expect(record.choice.settings).toEqual({ "data.capacity": 7 });
  expect(await rpc(token, "run_experiment", config)).toMatchObject({ id: record.id, replayed: true });
  expect((await rpc(token, "inspect_experiment", { study: record.id, phase: "validation" })).items).toHaveLength(2);
  const next = await rpc(token, "derive_assembly", { study: record.id });
  expect(next.parent).toBe(studySource.id);
  expect(record.selectedRelease).toBe(next.id);
  const replay=await rpc(reader.secret,"inspect_experiment",{study:record.id,view:"replay"});
  expect(replay).toMatchObject({status:"matched",cases:record.trials,choice:next.id});
  expect(await rpc(token,"get_work_graph",{focus:"experiment:"+record.id})).toMatchObject({
    nodes:[{key:"experiment:"+record.id,coverage:{design:1,reserved:1,reused:0}},{key:"assembly:"+studySource.id},{key:"assembly:"+next.id}]
  });
  expect((await rpc(token, "simulate_assembly", { source: next.id })).capacity[0].peak).toBe(14);
  const saved = await rpc(token, "save_assembly", { source: "drive", patch: { path: "cooling.pack", extract: true } });
  expect(saved.systems).toBe(3);
  const combined = await rpc(token, "save_assembly", { source: saved.id, patch: { insert: { source: saved.id, id: "spare" } } });
  expect(combined.systems).toBe(6);
  const isolated = await rpc(token, "save_assembly", { source: combined.id, patch: { path: "spare.coil", local: true,
    edits: [{ op: "part", value: { id: "sensor", name: "Probe", kind: "constant", value: 2 } }] } });
  expect((await rpc(token, "inspect_assembly", { source: isolated.id, path: "spare.coil", view: "controls" })).items)
    .toContainEqual(["spare.coil.sensor", 2, ""]);
  expect((await rpc(token, "inspect_assembly", { source: isolated.id, path: "coil", view: "instances" })).items).toEqual(["coil", "shell", "spare.shell"]);
  await rpc(token, "simulate_assembly", { source: isolated.id, settings: { absent: 42 } }, true);
}, 40000);

it("checks progress and saves a verified interlock through the same workspace grant", async () => {
  const {ctx,token,services,issue} = await setup();
  const system = await services.systems.create(ctx,{name:"Private",description:"Limited"});
  const scoped = await issue("scoped",system);
  await rpc(scoped,"check_states",{source:"drive"},true);
  const reader = await services.protocol.createToken(ctx, {name:"Verifier",capabilities:["systems:read"]});
  const read = (query:Record<string,unknown>) => rpc(reader.secret,"check_states",{source:"drive",...query});
  const summary = await read({});
  expect(summary).toMatchObject({ok:false, states:6,passed:2,rules:4});
  expect(JSON.stringify(summary).length).toBeLessThan(710);
  expect(await read({view:"trace",rule:"restart",offset:2,limit:1})).toMatchObject({
    total:5,items:[[2,"trip",3]],next:3
  });
  expect(await read({view:"state",events:["power.charge","start","trip"]})).toMatchObject({
    state:3,terminal:false,items:[["control","idle"],["power","open"],["cooling.pack","hot"]]
  });
  expect((await read({view:"events",state:4})).items).toEqual(expect.arrayContaining([expect.objectContaining({id:"start",to:5})]));
  await rpc(token,"check_states",{source:"drive",view:"trace",events:["start"]},true);
  expect((await read({maxStates:1})).complete).toBe(false);
  const result = await read({view:"interlock"});
  expect(result.after).toMatchObject({ok:true,states:5});
  expect(result.items[0]).toEqual({event:"start",when:[{path:"cooling.pack",state:"hot"}]});
  const patch = { interlock:true };
  expect((await read({patch})).ok).toBe(true);
  await rpc(token,"save_assembly",{source:"research",patch},true);
  const base = await rpc(token,"save_assembly",{source:"drive"});
  const applied = await rpc(token,"save_assembly",{source:base.id,patch});
  expect(applied.parent).toBe(base.id);
  expect((await read({source:base.id})).ok).toBe(false);
  expect((await read({source:applied.id})).ok).toBe(true);
  const snapshot=await rpc(token,"inspect_assembly",{source:applied.id,view:"protocol"});
  expect(snapshot.protocol.blocks).toEqual(result.items);
  expect(snapshot.exported).toContain("trip");
  expect((await rpc(token,"list_projects",{})).items).toEqual([]);
});

it("can check a return policy with a narrow grant and atomically gate the saved patch on replay",async()=>{
  const {token,ctx,services}=await setup();
  const reader=(await services.protocol.createToken(ctx,{name:"Check properties",capabilities:["systems:read"]})).secret;
  const base=await rpc(token,"save_assembly",{source:"line"});
  const read=(body:Record<string,unknown>)=>rpc(reader,"check_states",{source:base.id,rule:"pair",...body});
  const list=async(key:string)=>(await (await send(key,message("tools/list"),"?profile=states")).json()).result.tools;
  expect((await list(token)).map((t:{name:string})=>t.name).sort())
    .toEqual(["check_states","get_skill","inspect_assembly","save_assembly","simulate_assembly"]);
  expect(JSON.stringify(await list(reader))).not.toContain("save_assembly");
  const exercise="two_pairs";
  const r=await read({view:"progress",exercise});
  expect(r).toMatchObject({status:"ready",canApply:true,bounds:{first:11,returnWithin:13,guards:4,reachable:49},
    scenario:{before:{missed:14},after:{fired:22,blocked:2,ok:true}}});
  expect(JSON.stringify(r).length).toBeLessThan(800);
  expect(await read({view:"progress",preference:"direct",exercise})).toMatchObject({
    canApply:false,bounds:{first:9,returnWithin:11},scenario:{after:{firstMiss:"left.fixture.gauge"}}
  });
  expect(await read({view:"progress_states",limit:1})).toMatchObject({items:[{state:0,rank:11}],total:169,next:1});
  expect(await read({view:"progress_trace",offset:10})).toMatchObject({items:[[109,"transfer",128,false]]});
  expect(await read({view:"progress_trace",state:128})).toMatchObject({total:13,stop:"checkpoint",end:128});
  expect(await read({view:"progress_events",state:128,limit:1})).toMatchObject({total:2,items:[{external:true,decision:"external"}]});
  expect(await read({view:"progress_controls",limit:1})).toMatchObject({total:4,items:[{event:"left.fixture.release"}]});
  expect(await read({view:"progress",maxStates:8})).toMatchObject({status:"unknown"});
  expect(await read({view:"progress",rule:"formed"})).toMatchObject({status:"conflict",canApply:false,total:1});
  const bad=await read({source:"research",view:"progress_trace",rule:"guaranteed"});
  expect(bad).toMatchObject({status:"impossible",stop:"cycle",loopStep:2});
  const patch={progress:{rule:"pair",exercise}};
  const args={source:base.id,patch};
  await rpc(reader,"save_assembly",args,true);
  await rpc(token,"check_states",{source:"line",view:"progress",rule:"pair",events:[]},true);
  await rpc(token,"save_assembly",{source:base.id,patch:{...patch,interlock:true}},true);
  await rpc(token,"save_assembly",{source:base.id,patch:{progress:{...patch.progress,preference:"direct"}}},true);
  await rpc(token,"save_assembly",{source:base.id,patch:{progress:{rule:"formed"}}},true);
  await rpc(token,"save_assembly",{source:"research",patch:{progress:{rule:"guaranteed"}}},true);
  const draft=await rpc(token,"save_assembly",args);
  expect(draft.parent).toBe(base.id);
  expect((await read({source:draft.id,view:"progress",exercise}))).toMatchObject({status:"satisfied",canApply:false});
  await rpc(token,"save_assembly",{source:draft.id,patch},true);
  expect((await rpc(reader,"check_states",{source:base.id})).ok).toBe(false);
  expect(await rpc(reader,"check_states",{source:draft.id})).toMatchObject({ok:true,states:49,passed:4,rules:4});
  expect((await rpc(token,"list_projects",{})).items).toEqual([]);
});

it("uses a small event page and binds scenario results to an immutable version", async () => {
  const {ctx,token,services,issue}=await setup();
  const scoped=await issue("scoped",await services.systems.create(ctx,{name:"One",description:"Narrow"}));
  const reader=(await services.protocol.createToken(ctx,{name:"Model reviewer",capabilities:["systems:read"]})).secret;
  await rpc(scoped,"simulate_assembly",{source:"regulated",exercise:"cutout",events:true},true);
  const options={source:"water",exercise:"reserve",events:true,limit:1};
  const result=await rpc(reader,"simulate_assembly",options);
  expect(result.exercise).toMatchObject({fired:3,ok:true,total:3,next:1});
  expect(result.exercise.items[0]).toMatchObject({event:"dispatch.throttle",threshold:23});
  const scenario=(await rpc(reader,"inspect_assembly",{source:"water",view:"scenarios"})).items[0];
  await rpc(reader,"save_assembly",{source:"water",patch:{scenario}},true);
  await rpc(reader,"simulate_assembly",{...options,patch:{removeScenario:"reserve"}},true);
  const saved=await rpc(token,"save_assembly",{source:"water",patch:{scenario:{...scenario,id:"test"}}});
  const config={release:saved.id,spec:{exercise:"test",axes:[{path:"dispatch.gain",values:[18]}],validation:[{"district.event":170}]}};
  await rpc(reader,"run_experiment",config,true);
  const run=await rpc(token,"run_experiment",config);
  expect(run.verification.ok).toBe(true);
  expect((await rpc(token,"run_experiment",config)).id).toBe(run.id);
  const cases=await rpc(reader,"inspect_experiment",{study:run.id,limit:1});
  expect(cases.items[0].events).toMatchObject({attempts:3,fired:3,misses:[]});
  expect(cases.items[0].events.steps).toBeUndefined();
  const detail={study:run.id,view:"events",index:0,limit:1,offset:1};
  const trace=await rpc(reader,"inspect_experiment",detail);
  expect(trace).toMatchObject({exercise:"test",index:0,next:2,items:[[1,1,expect.closeTo(23.65,6)]]});
  expect(JSON.stringify(trace).length).toBeLessThan(400);
  const paired=await rpc(token,"run_experiment",{release:saved.id,spec:{...config.spec,paired:true}});
  expect(paired.id).not.toBe(run.id);
  expect(paired.comparison).toMatchObject({regressions:expect.any(Array),uncertain:expect.any(Array)});
  const design=await rpc(reader,"inspect_experiment",{study:paired.id,view:"candidates",limit:1});
  expect(design.items[0].screening).toMatchObject({id:0,total:1,pass:expect.any(Number)});
  const halves=await rpc(reader,"inspect_experiment",{study:paired.id,phase:"finer",limit:1});
  expect(halves.items[0].pair).toMatchObject({ok:expect.any(Boolean),reasons:expect.any(Array)});
  expect(halves.items[0].events.steps).toBeUndefined();
  const metadata=await rpc(reader,"inspect_experiment",{study:paired.id,view:"spec"});
  expect(metadata.comparison).toEqual(paired.comparison);
  const compare={study:paired.id,view:"resolution",index:halves.items[0].index};
  const check=await rpc(reader,"inspect_experiment",compare);
  expect(check).toMatchObject({study:paired.id,recordedConfirmation:paired.confirmed,candidate:0,phase:"design",condition:0});
  expect(check.steps).toHaveLength(3);
  await rpc(scoped,"inspect_experiment",compare,true);
  await rpc(reader,"inspect_experiment",{...compare,index:1000},true);
  await rpc(reader,"inspect_experiment",{...detail,index:1000},true);
  await rpc(scoped,"inspect_experiment",detail,true);
},60000);

it("reuses pinned releases at multiple depths and returns only each instance's incoming answers",async()=>{
  const {ctx,token,repos,services}=await setup();
  const library=catalog({repos,runs:createRunService(repos),now:Date.now});
  const title={name:"Peer review",goal:"Get two independent reviews and then a synthesis"};
  const save=(input:object)=>rpc(token,"draft_system",{...title,...input});
  const publish=async(version:string)=>{
    const report=await rpc(token,"evaluate_system",{version,seed:407,trials:64});
    await library.review(ctx,version,"publish",report.id);
  };
  const base=await save({tasks:[{id:"inspect",title:"Read assigned evidence",failureRate:0,costMicros:50}]});
  const spec={wiring:{parts:[{id:"one",label:"Reviewer A",version:base.version},{id:"two",label:"Reviewer B",version:base.version}],
    links:[{from:"one",to:"two",mode:"wait"}]}};
  await rpc(token,"draft_system",{...title,...spec},true);
  await publish(base.version);
  const pair=await save(spec);
  expect(pair).toMatchObject({state:"draft",structure:{instances:2,depth:1}});
  expect((await save(spec)).version).toBe(pair.version);
  await publish(pair.version);
  const outer=await save({wiring:{parts:[{id:"pair",version:pair.version},{id:"final",version:base.version}],
    links:[{from:"pair",to:"final",mode:"results"}]}});
  // The first report is intentionally wait-only and cannot leak through the second.
  expect(outer.structure).toEqual({instances:4,depth:2});
  const view={version:outer.version,envelope:{budgetMicros:160,leases:3}};
  const capacity=await rpc(token,"get_system",view);
  expect(capacity).toMatchObject({first:1,funded:0,total:1,
    initial:{budgetMicros:150,leases:3},reserve:{budgetMicros:300,leases:6}});
  expect(JSON.stringify(capacity)).not.toContain("Read assigned evidence");
  const pro=await rpc(token,"get_system",{version:outer.version,envelope:{path:1,pro:"initial"}});
  expect(pro).toMatchObject({schema:"systems.composition.v1",nodes:{t2_a1:{requires:["t1_a1"]}}});
  await rpc(token,"get_system",{...view,scope:""},true);
  await rpc(token,"get_system",{version:outer.version,envelope:{pro:"initial"}},true);
  const query={version:outer.version,scope:"pair"};
  const overview=await rpc(token,"get_system",{...query,limit:1});
  expect(overview).toMatchObject({next:1,parts:[{path:"pair.one",name:"Reviewer A"}],links:[{from:"pair.one",to:"pair.two",waits:1,data:0}]});
  expect((await rpc(token,"get_system",{...query,offset:1})).parts[0].path).toBe("pair.two");
  expect((await rpc(token,"get_system",{...query,scope:"pair.one"})).tasksHere[0]).toMatchObject({id:"part1_t1",local:"inspect"});
  await rpc(token,"get_system",{...query,scope:"not.present"},true);
  await publish(outer.version);
  const {id:project}=await rpc(token,"launch_project",{version:outer.version,key:"nested-1"});
  const actor=(op:string,taskId:string,extra={})=>rpc(token,"work_project",{project,key:op+"-"+taskId,op,taskId,...extra});
  for(const [id,path,inputs] of [
    ["part1_t1","pair.one",[]],
    ["part1_t2","pair.two",[]],
    ["part2_t1","final",[{id:"part1_t2",output:"Result part1_t2"}]]
  ] as const) {
    const {work}=await actor("claim",id);
    expect(work.instance).toMatchObject({path,task:"inspect",version:base.version});
    expect(work.inputs).toEqual(inputs);
    await actor("report",id,{attempt:work.attempt,success:true,result:"Result "+id,costMicros:25,usage:{inputTokens:20,outputTokens:5}});
  }
  const detail=await rpc(token,"get_project",{project,scope:""});
  expect(detail.observed).toMatchObject({state:"completed",done:3,spentMicros:75,usage:{inputTokens:60,outputTokens:15,receipts:3}});
  expect(detail.parts[0].observed).toMatchObject({spentMicros:50,done:2});
  expect(JSON.stringify(detail)).not.toContain("Result part");
  const runner=await services.protocol.createToken(ctx,{name:"Status",capabilities:["runs:read"]});
  await rpc(runner.secret,"get_project",{project,scope:""},true);
},60000);

it("commissions an experiment review from an ID alone, preserving the human gate and scope",async()=>{
  const { ctx, token, repos, services, issue } = await setup();
  const source = await rpc(token, "save_assembly", { source:"research" });
  const record = await rpc(token, "run_experiment", { release:source.id, spec:{
    axes:[{path:"data.capacity",values:[6,7,8]}],validation:[{"lab.base":12}],objective:{reading:2,direction:"max"}
  }});
  const body = {experiment:record.id};
  const reader = (await services.protocol.createToken(ctx,{name:"Studies",capabilities:["systems:read"]})).secret;
  const scoped = await issue("One model", await services.systems.create(ctx, { name: "Project", description:"Local" }));
  await rpc(reader, "draft_system", body, true);
  await rpc(scoped, "draft_system", body, true);
  await rpc(token, "draft_system", {...body, steps:"override",name:"override",goal:"override"}, true);
  await rpc(token, "draft_system", { steps:"no name" }, true);
  await rpc(token, "draft_system", {...body,assist:false}, true);
  const receipt = await rpc(token,"draft_system",body);
  expect(receipt).toMatchObject({state:"draft",tasks:7,reviewing:{id:record.id,confirmed:true,action:"review"}});
  expect(JSON.stringify(receipt)).not.toMatch(/lab.base|data.capacity/);
  expect(await rpc(token,"draft_system",body)).toEqual(receipt);
  const version = receipt.version;
  const system=await rpc(reader,"get_system",{version});
  expect(system.reviewing.digest).toBe(receipt.reviewing.digest);
  expect((await rpc(reader,"get_system",{version,portable:true})).reviewing).toBeUndefined();
  const graph=await rpc(token,"get_work_graph",{focus:"experiment:"+record.id});
  expect(graph.links).toContainEqual({from:"system:"+version,to:"experiment:"+record.id,relation:"reviews"});
  const report=await rpc(token,"evaluate_system",{version,trials:128,seed:42});
  await rpc(token,"launch_project",{version,key:"wait-first"},true);
  await catalog({ repos, runs: createRunService(repos), now: Date.now }).review(ctx,version,"publish",report.id);
  const launched=await rpc(token,"launch_project",{version,key:"review-test"});
  const project=launched.project ?? launched.id;
  expect((await rpc(token,"get_project",{project})).reviewing?.id).toEqual(record.id);
  const limited = (await services.protocol.createToken(ctx,{name:"Runs only",capabilities:["runs:read"]})).secret;
  expect((await rpc(limited,"get_project",{project})).reviewing).toBeUndefined();
});

it("pages shared risks and persists a new design without changing its parent", async()=>{
  const {ctx,token,services}=await setup();
  const reader=(await services.protocol.createToken(ctx,{name:"Reliability reader",capabilities:["systems:read"]})).secret;
  const opts={source:"inference",view:"reliability"};
  const read=(v:object)=>rpc(reader,"inspect_assembly",{...opts,...v});
  const plan=await read({risk:{budget:9}});
  expect(plan).toMatchObject({included:9,shared:1,cuts:"18",single:"2",meets:false,
    complete:true,best:{cost:9,keys:["ingress","@identity"]}});
  expect(JSON.stringify(plan).length).toBeLessThan(680);
  expect(await read({risk:{section:"cuts"},offset:1,limit:1})).toMatchObject({total:"18",items:[{keys:["@identity"]}],next:2});
  expect(await read({risk:{section:"causes"},limit:1})).toMatchObject({items:[{key:"@identity",uses:2}]});
  expect(await read({risk:{failed:["@identity"]}})).toMatchObject({risk:1,minimumAdditional:0});
  expect(await read({path:"east",risk:{section:"model"}})).toMatchObject({model:{top:"unavailable"}});
  await rpc(reader,"inspect_assembly",{...opts,risk:{section:"solutions"}},true);
  await rpc(reader,"inspect_assembly",{source:"inference",risk:{budget:9}},true);
  const base=await rpc(token,"save_assembly",{source:"inference"});
  const revise={source:base.id,patch:{mitigate:plan.best.keys}};
  await rpc(reader,"save_assembly",revise,true);
  const draft=await rpc(token,"save_assembly",revise);
  expect(draft.parent).toBe(base.id);
  expect(await read({source:draft.id})).toMatchObject({risk:plan.best.risk,meets:true});
  expect(await read({source:base.id})).toMatchObject({risk:plan.risk,meets:false});
  await rpc(token,"save_assembly",{source:base.id,patch:{path:"east",faults:null}},true);
  const {model}=await read({risk:{section:"model"},path:"east.alpha"});
  model.events[0].probability=.08;
  const local=await rpc(token,"save_assembly",{source:base.id,patch:{path:"east.alpha",local:true,faults:model}});
  expect(await read({source:local.id,path:"east.alpha"})).toMatchObject({risk:.08});
  expect(await read({source:local.id,path:"east.beta"})).toMatchObject({risk:.04});
});


it("limits a screening grant to a single server-calculated group through MCP",async()=>{
  const {ctx,services}=await setup();
  const token=(await services.protocol.createToken(ctx,{name:"Coordinate",capabilities:["systems:read","systems:design"],
    mcpTools:["save_assembly","inspect_sweep","run_experiment","inspect_experiment"]})).secret;
  const grant=await services.protocol.createToken(ctx,{name:"Screen",capabilities:["systems:read","systems:design"],mcpTools:["screen_sweep"]});
  const key=grant.secret;
  const names=(await (await send(key,message("tools/list"))).json()).result.tools.map((t:{name:string})=>t.name);
  expect(names).toEqual(["screen_sweep"]);
  const {id:release}=await rpc(token,"save_assembly",{source:"crane"});
  const quote=await rpc(token,"inspect_sweep",{view:"quote",release,request:{preset:"crane"}});
  expect(quote).toMatchObject({parts:13,runs:764,screening:660,reserved:8,designs:153,complete:true});
  const request={...(await import("@/domain/studio/examples/crane-sweep")).craneSweep,designs:9,partSize:4,finalists:6};
  const {id}=await rpc(token,"inspect_sweep",{view:"quote",release,request});
  const cmd=(sweep:object,refused=false)=>rpc(token,"run_experiment",{release,spec:{sweep}},refused);
  await cmd({op:"start",request,expected:quote.id},true);
  await cmd({op:"start",request,expected:id});
  const status={view:"status",id};
  await rpc(key,"inspect_sweep",status,true);
  await rpc(key,"run_experiment",{release,spec:{sweep:{op:"pause",id,rev:0}}},true);
  await rpc(token,"screen_sweep",{id,part:0},true);
  await rpc(key,"screen_sweep",{id,part:0,receipt:"untrusted"},true);
  expect(await rpc(token,"inspect_sweep",status)).toMatchObject({ready:[0,1],attempts:0,rev:0});
  const {handleScreen}=await import("../../workers/sweep");
  const relaySecret="s".repeat(40);
  const relay=await handleScreen(new Request("https://relay.internal/screen",{method:"POST",headers:headers(relaySecret),body:JSON.stringify({id,part:1})}),
    {FABRIC_MCP_URL:url,DISPATCH_SECRET:relaySecret,FABRIC_WORKER_TOKEN:key},POST);
  const {replayed,...r}=await relay.json();
  expect(replayed).toBe(false);
  expect(Object.keys(r).sort()).toEqual(["attempts","id","part","receipt","state"]);
  expect(await rpc(key,"screen_sweep",{id,part:1})).toEqual({...r,replayed:true});
  await cmd({op:"freeze",id,rev:0},true);
  await rpc(key,"screen_sweep",{id,part:0});
  await services.protocol.revokeToken(ctx,grant.id);
  expect((await send(key,message("tools/list"))).status).toEqual(401);
  const f=await cmd({op:"freeze",id,rev:0});
  expect(f).toMatchObject({state:"frozen",rev:1});
  expect(await rpc(token,"inspect_sweep",{view:"groups",id})).toMatchObject({labels:["done","done"]});
  const top=await rpc(token,"inspect_sweep",{view:"leaderboard",id,limit:1});
  expect(top.entries[0].rank).toBe(f.decision.rank);
  const final=await cmd({op:"confirm",id,rev:1,decision:f.decision.id});
  expect(final.state).toBe("finished");
  expect(await rpc(token,"inspect_experiment",{view:"replay",study:final.final.study})).toMatchObject({status:"matched"});
},60000);


it("prices information and shares restricted observations through a pinned signal policy",async()=>{
  const {ctx,services}=await setup();
  const reader=(await services.protocol.createToken(ctx,{name:"Signal reader",capabilities:["systems:read"],
    mcpTools:["simulate_assembly"]})).secret;
  const editor=(await services.protocol.createToken(ctx,{name:"Signal planner",capabilities:["systems:read","systems:design"],
    mcpTools:["save_assembly","simulate_assembly"]})).secret;
  const original=(await rpc(editor,"save_assembly",{source:"shifting"})).id;
  const ask=(recourse:object,extra:object={},error=false)=>rpc(reader,"simulate_assembly",{source:original,recourse,...extra},error);
  const r=await ask({});
  expect(r).toMatchObject({winner:"s11",source:original,alternatives:4,horizon:.5,
    minimum:"11607/140",selected:{status:"optimal",commands:10},external_action_authorized:false});
  expect(JSON.stringify(r).length).toBeLessThan(850);
  const {expected}=r;
  const control="east.queue.local";
  expect(await ask({show:"sets"},{limit:1})).toMatchObject({total:4,next:1,items:[{key:"s00",total:"2426/25"}]});
  expect(await ask({expected,show:"rules",control},{offset:3})).toMatchObject({
    total:4,next:null,items:[{control,exact:"69/10",key:"11"}]});
  expect(await ask({expected,show:"reports"},{limit:1})).toMatchObject({
    total:4,next:1,items:[{key:"c00",bins:[{path:"shift",hi:"1/10"},{path:"priority",hi:"1/10"}]}]});
  for(const show of ["proof","tie"]) expect((await ask({show,expected},{limit:1})).items[0].id).toBeTruthy();
  const v={value:1,age:.25};
  const packet={control,readings:{shift:v,priority:v},hold:.25};
  const consult={show:"decide",packet,expected};
  const d=await ask(consult);
  expect(d.decision).toMatchObject({control,key:"11",exact:"69/10",remaining:"1/4",external_action_authorized:false});
  expect(JSON.stringify(d)).not.toContain("west");
  await ask({show:"decide",packet},{},true);
  await ask({...consult,packet:{...packet,hold:.251}},{},true);
  await ask({...consult,packet:{...packet,control:"remote"}},{},true);
  await ask({show:"sets"},{offset:1},true);
  await ask({expected,inspect:"s10"},{},true);
  await ask({expected},{joint:{}},true);
  const file=(await ask({expected,show:"file"})).file;
  const plan={...file.plan,budget:.4};
  const revised=await ask({plan});
  expect(revised).toMatchObject({winner:"s10",minimum:"4397/50"});
  const save=(who:string,recourse:object,error=false)=>rpc(who,"save_assembly",{source:original,patch:{recourse}},error);
  const proposed={plan,expected:revised.expected};
  await save(reader,proposed,true);
  await save(editor,{expected,plan},true);
  await rpc(editor,"save_assembly",{source:original,patch:{recourse:proposed,settings:{remote:1}}},true);
  const next=await save(editor,proposed);
  expect(next.parent).toBe(original);
  expect((await save(editor,proposed)).id).toBe(next.id);
  expect((await ask({},{source:next.id})).minimum).toBe("4397/50");
  expect((await ask({})).expected).toBe(expected);
},60000);

it("coordinates repeated installations through a paged read, verifies proof and pins before saving",async()=>{
  const {ctx,services}=await setup();
  const reader=(await services.protocol.createToken(ctx,{name:"Allocation reader",capabilities:["systems:read"],
    mcpTools:["simulate_assembly"]})).secret;
  const editor=(await services.protocol.createToken(ctx,{name:"Capacity planner",capabilities:["systems:read","systems:design"],
    mcpTools:["save_assembly","simulate_assembly"]})).secret;
  const original=(await rpc(editor,"save_assembly",{source:"regional"})).id;
  const ask=(joint:object,extra:object={},error=false)=>rpc(reader,"simulate_assembly",{source:original,joint,...extra},error);
  const r=await ask({});
  expect(r).toMatchObject({status:"optimal",source:original,controls:4,rows:30,proofTerms:4,cost:"2426/25",
    failed:2,decimal:true,external_action_authorized:false});
  expect(JSON.stringify(r).length).toBeLessThan(700);
  const {expected,first:row}=r;
  const axes=["east.queue.local","west.queue.local"];
  expect(await ask({expected,show:"controls"},{limit:1})).toMatchObject({
    total:4,next:1,items:[{path:axes[0],proposed:"151/25",cost:5}]});
  expect(await ask({expected,show:"proof"},{offset:1,limit:1})).toMatchObject({
    status:"optimal",total:4,items:[{name:"Shared reserve",multiplier:"5/4"}],next:2});
  expect(await ask({expected,show:"condition",row})).toMatchObject({kind:"rate",proposed:"0",side:"upper"});
  expect(await ask({expected,show:"trace",row},{limit:1})).toMatchObject({
    total:193,next:1,current:{agrees:true,first:.125},proposed:{agrees:true,first:null}});
  expect(await ask({expected,show:"projection",axes},{limit:3})).toMatchObject({total:10,next:3});
  expect(await ask({expected,show:"allocation"})).toMatchObject({settings:{remote:13.8,mobile:3.8},extra:"0"});
  await ask({show:"allocation"},{},true);
  await ask({show:"controls"},{offset:1},true);
  await ask({expected},{adaptive:{}},true);
  const pins={remote:14}, conflict=await ask({pins});
  expect(conflict.status).toBe("infeasible");
  await ask({expected,pins},{},true);
  const save=(who:string,joint:object,error=false)=>rpc(who,"save_assembly",{source:original,patch:{joint}},error);
  const allocation={expected,save:"allocation"};
  await save(reader,allocation,true);
  await save(editor,{...allocation,pins},true);
  await save(editor,{...allocation,pins,expected:conflict.expected},true);
  await rpc(editor,"save_assembly",{source:original,patch:{joint:allocation,settings:{remote:4}}},true);
  const next=await save(editor,allocation);
  expect(next.parent).toBe(original);
  expect((await save(editor,allocation)).id).toBe(next.id);
  expect(await ask({},{source:next.id})).toMatchObject({failed:0,currentCost:"2426/25"});
  expect((await ask({})).expected).toBe(expected);
},60000);

it("requests one measurement at a time and versions only a reviewed design",async()=>{
  const {ctx,services}=await setup();
  const reader=(await services.protocol.createToken(ctx,{name:"Sensor analyst",capabilities:["systems:read"],
    mcpTools:["simulate_assembly"]})).secret;
  const editor=(await services.protocol.createToken(ctx,{name:"Instrument designer",capabilities:["systems:read","systems:design"],
    mcpTools:["save_assembly","simulate_assembly"]})).secret;
  const original=(await rpc(editor,"save_assembly",{source:"adaptive"})).id;
  const ask=(adaptive:object,extra:object={},error=false)=>rpc(reader,"simulate_assembly",{source:original,adaptive,...extra},error);
  const r=await ask({});
  expect(r).toMatchObject({status:"adaptive",source:original,cost:3,depth:2,leaves:3,fixed:false,external_action_authorized:false});
  expect(JSON.stringify(r).length).toBeLessThan(700);
  const {expected}=r;
  const [east,west]=["hall.east.efficiency","hall.west.efficiency"];
  expect(await ask({expected,show:"tree"},{limit:1})).toMatchObject({total:5,next:1,items:[{id:"r",cut:"9/10",sensor:east}]});
  expect(await ask({expected,show:"node",id:"r0"})).toMatchObject({id:"r0",cost:2,cell:{lo:"9/8"}});
  expect(await ask({expected,show:"sensors"})).toMatchObject({total:2,items:[{path:east,radius:"1/100"},{path:west}]});
  const show="read";
  await ask({show},{},true);
  expect(await ask({expected,show})).toMatchObject({status:"read",path:east,cost:0,nextCost:2});
  expect(await ask({expected,show,samples:[{path:east,value:.91}]})).toMatchObject({status:"read",path:west,cost:2,nextCost:1});
  expect(await ask({expected,show,samples:[{path:east,value:.9}],hold:.25})).toMatchObject({status:"modeled",cost:2});
  expect(await ask({expected,show,samples:[{path:east,value:.9,age:.251}]})).toMatchObject({status:"hold",reason:"expired"});
  expect(await ask({expected,show:"duration",grid:{tick:.01,count:400}})).toMatchObject({last:"57/50",first:"23/20"});
  expect(await ask({expected,show:"trace"},{limit:1})).toMatchObject({total:129,next:1,adaptive:{first:null},original:{first:{path:"coolant"}}});
  expect(await ask({expected,show:"phases"},{limit:1})).toMatchObject({total:8,next:1,items:[{id:"r0"}]});
  await ask({},{operating:{}},true);
  await ask({show:"tree",samples:[]},{},true);
  const design={...(await ask({expected,show:"file"})).file.design,horizon:.5};
  const reviewed=await ask({design});
  expect(reviewed.expected).not.toBe(expected);
  await ask({expected,design,show},{},true);
  const save=(who:string,id:string,error=false)=>rpc(who,"save_assembly",{source:original,patch:{adaptive:{design,expected:id}}},error);
  await save(reader,reviewed.expected,true);
  await save(editor,expected,true);
  await rpc(editor,"save_assembly",{source:original,patch:{adaptive:{design,expected:reviewed.expected},settings:{pump:1.2}}},true);
  const saved=await save(editor,reviewed.expected);
  expect(saved.parent).toBe(original);
  expect((await save(editor,reviewed.expected)).id).toEqual(saved.id);
  expect(await ask({},{source:saved.id})).toMatchObject({horizon:"1/2",cost:3});
  expect((await ask({})).expected).toBe(expected);
},60000);

it("checks all operating assumptions through one read tool and pins a reviewed setting",async()=>{
  const {ctx,services}=await setup();
  const reader=(await services.protocol.createToken(ctx,{name:"Limit reader",capabilities:["systems:read"],
    mcpTools:["simulate_assembly"]})).secret;
  const editor=(await services.protocol.createToken(ctx,{name:"Test engineer",capabilities:["systems:read","systems:design"],
    mcpTools:["save_assembly","simulate_assembly"]})).secret;
  const original=(await rpc(editor,"save_assembly",{source:"thermal"})).id;
  const ask=(operating:object,extra:object={},error=false)=>rpc(reader,"simulate_assembly",{source:original,operating,...extra},error);
  const found=await ask({});
  expect(found).toMatchObject({status:"outside",source:original,failed:1,first:"rate/coolant/upper",lower:"9/8",upper:"4/3",proposal:"6/5",
    external_action_authorized:false});
  expect(JSON.stringify(found)).not.toContain("instructions");
  const {expected,first:row}=found;
  expect(await ask({expected,show:"witness",row})).toMatchObject({worst:{margin:"-9",b:"72",m:"-54"}});
  expect(await ask({expected,show:"conditions",row},{limit:2})).toMatchObject({next:2,total:9});
  expect(await ask({expected,show:"window"})).toMatchObject({items:[{side:"lower",row:"rate/hall.east.heat/upper"},{side:"upper",row}]});
  expect(await ask({expected,show:"replay",row,compare:1.2},{limit:1})).toMatchObject({total:65,next:1,first:null,agrees:true});
  await ask({expected,show:"axes",value:1.2},{},true);
  await ask({},{path:"coolant",samples:12},true);
  const pick=async(value:number,id:string,who:string,error=false)=>rpc(who,"save_assembly",{source:original,patch:{operating:{value,expected:id}}},error);
  const ok=await ask({value:1.2});
  expect(ok).toMatchObject({status:"holds",value:"6/5",euler:{ceiling:"20/63"}});
  await pick(1.5,found.expected,editor,true);
  await pick(1.2,found.expected,editor,true);
  await pick(1.2,ok.expected,reader,true);
  await rpc(editor,"save_assembly",{source:original,patch:{operating:{value:1.2,expected:ok.expected},settings:{pump:1.5}}},true);
  const chosen=await pick(1.2,ok.expected,editor);
  expect(chosen.parent).toEqual(original);
  expect(chosen.id).not.toEqual(original);
  expect((await pick(1.2,ok.expected,editor)).id).toEqual(chosen.id);
  expect(await ask({},{source:chosen.id})).toMatchObject({status:"holds",value:"6/5"});
  expect((await ask({})).expected).toEqual(expected);
});

it("retrieves a sizing certificate, checks one failed rank, prices the replay and keeps the study reproducible",async()=>{
  const {ctx,services}=await setup();
  const token=(await services.protocol.createToken(ctx,{name:"Regional design",capabilities:["systems:read","systems:design"],
    mcpTools:["save_assembly","inspect_experiment","run_experiment","derive_assembly"]})).secret;
  const reader=(await services.protocol.createToken(ctx,{name:"Allocator",capabilities:["systems:read"],mcpTools:["inspect_experiment"]})).secret;
  const {id:release}=await rpc(token,"save_assembly",{source:"regions"});
  const view="sizing",preset="regions",rank="6149196531285513642";
  const ask=(args:object={},extra:object={})=>rpc(reader,"inspect_experiment",{release,view,spec:{preset,...args},...extra});
  const result=await ask();
  expect(result).toMatchObject({domain:"18446744073709551616",feasible:"3844496948949796617",optimal:"313600",
    best:{rank,cost:52},positions:32,frontier:12});
  expect(JSON.stringify(result).length).toBeLessThan(750);
  expect(await ask({show:"limits",field:"power"},{limit:1})).toMatchObject({items:[{value:41900,ways:"313600",minimum:52}],next:1});
  expect(await ask({show:"frontier"},{limit:1,offset:1})).toMatchObject({items:[{cost:56,value:1}]});
  expect(await ask({show:"assignment",path:"east",rank:"14129926622496892199"},{limit:1})).toMatchObject({
    feasible:false,items:[{path:"east",values:[102,10650],local:false}]});
  const request={release,spec:{preset,rank}};
  const plan=await rpc(reader,"inspect_experiment",{...request,view:"plan"});
  expect(plan).toMatchObject({positions:32,designs:2,screening:16,reserved:8,runs:24});
  const job={...request,expected:plan.expected};
  await rpc(reader,"run_experiment",job,true);
  await rpc(token,"run_experiment",{...job,spec:{preset,rank:"6150322431192618410"}},true);
  await rpc(reader,"inspect_experiment",{release,view,spec:{preset,rank}},true);
  const record=await rpc(token,"run_experiment",job);
  expect(record.id).toEqual(plan.expected);
  expect(record.confirmed).toBe(true);
  const study=record.id;
  expect(await rpc(reader,"inspect_experiment",{study,view})).toMatchObject({selected:rank,requested:rank,confirmed:true});
  expect(await rpc(reader,"inspect_experiment",{study,view:"replay"})).toMatchObject({status:"matched"});
  await rpc(reader,"inspect_experiment",{study,view,spec:{preset}},true);
  const other=await rpc(token,"save_assembly",{source:"crane"});
  await rpc(reader,"inspect_experiment",{release:other.id,view,spec:{preset}},true);
},120000);

it("preflights a joint design and pages removal effects without consulting reserved loads through MCP",async()=>{
  const {ctx,services}=await setup();
  const token=(await services.protocol.createToken(ctx,{name:"Joint design operator",capabilities:["systems:read","systems:design"],
    mcpTools:["inspect_assembly","save_assembly","inspect_experiment","run_experiment","derive_assembly"]})).secret;
  const reviewer=(await services.protocol.createToken(ctx,{name:"Joint design reviewer",capabilities:["systems:read"]})).secret;
  const base=await rpc(token,"save_assembly",{source:"crane"});
  const request={release:base.id,spec:{preset:"crane"}};
  const plan=await rpc(reviewer,"inspect_experiment",{view:"plan",...request});
  expect(plan).toMatchObject({positions:2,levels:[3],total:"27",designs:27,runs:116,screening:108,reserved:8});
  await rpc(reviewer,"inspect_experiment",{view:"plan",...request,spec:{...request.spec,design:[{}]}},true);
  const other=await rpc(token,"save_assembly",{source:"pumping"});
  await rpc(reviewer,"inspect_experiment",{view:"plan",...request,release:other.id},true);
  const args={...request,expected:plan.expected};
  await rpc(reviewer,"run_experiment",args,true);
  await rpc(token,"run_experiment",{...args,spec:{synthesis:{trials:4}}},true);
  const record=await rpc(token,"run_experiment",args);
  expect(record).toMatchObject({id:plan.expected,selected:17,confirmed:true,engine:"fabric1.codesign.v1",
    search:{evaluated:27,frontier:[17,26]},choice:{architecture:{cost:6,indices:[2]},settings:{gain:130}}});
  const ref={study:record.id,view:"effects"};
  expect(await rpc(reviewer,"inspect_experiment",{...ref,limit:1})).toMatchObject({expected:"8",observed:8,usable:8,
    complete:true,total:3,next:1,items:[{path:"plant.drive",needed:true,without:{id:8,pass:false,failed:{criteria:[0],condition:1}}}]});
  expect(await rpc(reviewer,"inspect_experiment",{...ref,offset:1})).toMatchObject({total:3,
    items:[{path:"policy",needed:true,without:{id:11,missed:2}},{path:"gain",change:130,needed:true,without:{id:15}}]});
  expect(await rpc(reviewer,"inspect_experiment",{...ref,candidate:15})).toMatchObject({expected:"4",total:2});
  const removed=(await rpc(reviewer,"inspect_experiment",{...ref,limit:1})).items[0].without.failed;
  expect(await rpc(reviewer,"inspect_experiment",{...ref,view:"cases",index:removed.index})).toMatchObject({
    total:1,items:[{index:removed.index,candidate:8,breaches:[0],scenario:1}]});
  await rpc(reviewer,"inspect_experiment",{...ref,view:"cases",index:removed.index,offset:2},true);
  await rpc(reviewer,"inspect_experiment",{...ref,candidate:27},true);
  await rpc(reviewer,"inspect_experiment",{...ref,phase:"validation"},true);
  expect(await rpc(reviewer,"inspect_experiment",{...ref,view:"frontier"})).toMatchObject({total:2,
    items:[{id:17,settings:{gain:130}},{id:26,settings:{gain:130}}]});
  expect(await rpc(reviewer,"inspect_experiment",{...ref,view:"replay"})).toMatchObject({status:"matched",cases:116});
  await rpc(reviewer,"derive_assembly",{study:record.id},true);
  const result=await rpc(token,"derive_assembly",{study:record.id});
  expect(result).toMatchObject({confirmed:true,id:record.selectedRelease,parent:base.id,systems:4});
  expect((await rpc(token,"run_experiment",args)).replayed).toBe(true);
},90000);

it("builds a design library, searches, replays and extracts a sealed architecture through MCP",async()=>{
  const {ctx,token,services}=await setup();
  const read=(await services.protocol.createToken(ctx,{name:"Design reviewer",capabilities:["systems:read"]})).secret;
  const base=await rpc(token,"save_assembly",{source:"pumping"});
  const inspect=(source:string)=>rpc(read,"inspect_assembly",{source,view:"architecture"});
  const space=await inspect(base.id);
  expect(space).toMatchObject({total:3,combinations:"64",items:[{path:"east.pump"},{path:"central.pump"},{path:"west.pump"}]});
  const args={release:base.id,spec:{synthesis:{priority:"cost",budget:15,trials:60},
    design:[{peak:61}],validation:[{peak:63}],objective:{reading:3,direction:"max"}}};
  await rpc(read,"run_experiment",args,true);
  const record=await rpc(token,"run_experiment",args);
  expect(record).toMatchObject({selected:40,confirmed:true,engine:"fabric1.architecture.v1",
    search:{complete:true,evaluated:54,frontier:[40,41]},choice:{architecture:{cost:13}}});
  expect((await rpc(token,"run_experiment",args)).id).toBe(record.id);
  const id=record.id;
  const proof=(view:string)=>rpc(read,"inspect_experiment",{study:id,view,limit:1});
  expect(await proof("frontier")).toMatchObject({total:2,next:1,items:[{id:40,cost:13,
    placements:[{path:"east.pump",implementation:"duplex"},{path:"central.pump"},{path:"west.pump",implementation:"rapid"}]}]});
  expect(await proof("replay")).toMatchObject({status:"matched",cases:112});
  await rpc(read,"derive_assembly",{study:id},true);
  const saved=await rpc(token,"derive_assembly",{study:id});
  expect(saved).toMatchObject({parent:base.id,id:record.selectedRelease,systems:11,confirmed:true});
  expect(await inspect(saved.id)).toMatchObject({total:0,variants:[]});
  expect(await inspect(base.id)).toEqual(space);
  const family={variants:[{id:"bank",source:saved.id,path:"central.pump",cost:5}],
    slots:space.items.map((s:{path:string})=>({path:s.path,options:["bank"]}))};
  const draft=await rpc(token,"save_assembly",{source:base.id,patch:{family}});
  expect(await inspect(draft.id)).toMatchObject({total:3,combinations:"8",variants:[{id:"bank",cost:5}]});
  const version=await rpc(token,"save_assembly",{source:draft.id,patch:{family:{...family,variants:[{id:"bank",cost:4}]}}});
  expect(await inspect(version.id)).toMatchObject({variants:[{id:"bank",cost:4}]});
  await rpc(token,"save_assembly",{source:base.id,patch:{family:{...family,variants:[{id:"bank",source:"research",cost:3}]}}},true);
  const fail=await rpc(token,"run_experiment",{...args,spec:{...args.spec,validation:[{peak:71}]}});
  expect(fail.confirmed).toBe(false);
  await rpc(token,"derive_assembly",{study:fail.id},true);
},50000);

it("exposes calibration summaries to reviewers and pages traces only when requested",async()=>{
  const {coolingBench}=await import("@/domain/studio/calibration/bench");
  const {ctx,token,services}=await setup();
  const read=(await services.protocol.createToken(ctx,{name:"Sensor reviewer",capabilities:["systems:read"]})).secret;
  const version=await rpc(token,"save_assembly",{source:"cooling"});
  const signals=await rpc(read,"inspect_assembly",{source:version.id,view:"signals",path:"loop"});
  expect(signals.items).toContainEqual(["loop.removed","auxiliary","kwh/hour"]);
  const args={release:version.id,spec:coolingBench()};
  await rpc(read,"run_experiment",args,true);
  const record=await rpc(token,"run_experiment",args);
  expect(record).toMatchObject({selected:4,confirmed:true,engine:"fabric1.calibration.v1",fit:{training:66,reserved:22,admissible:1,stable:3}});
  const fetch=(view:string,q:object={})=>rpc(read,"inspect_experiment",{study:record.id,view,limit:2,...q});
  expect(await fetch("fit")).toMatchObject({admissible:1,total:9,next:2});
  const cases=await fetch("cases",{candidate:4,phase:"validation"});
  expect(cases.items[0].fit).toMatchObject({missed:0,readings:22});
  expect(cases.items[0].fit.predicted).toBeUndefined();
  const summary=await fetch("spec");
  expect(summary.spec.calibration.traces).toBeUndefined();
  expect(summary.spec.calibration.samples).toEqual([11,11,11,11]);
  const result=await fetch("fit",{index:cases.items[0].index});
  expect(result).toMatchObject({total:22,next:2,channels:[{path:"outlet",count:11},{path:"loop.removed",count:11}]});
  expect(result.items[0][2]).toBe(args.spec.calibration!.traces[3][0][1]);
  expect(await fetch("replay")).toMatchObject({status:"matched",cases:58});
  await rpc(read,"derive_assembly",{study:record.id},true);
  const fitted=await rpc(token,"derive_assembly",{study:record.id});
  expect(fitted.id).not.toBe(version.id);
  await rpc(read,"inspect_experiment",{study:record.id,view:"fit",index:81},true);
},30000);

it("gives a reader one affordable measurement at a time and rejects a changed study",async()=>{
  const {ctx,token,services}=await setup();
  const key=(await services.protocol.createToken(ctx,{name:"Decision reader",capabilities:["systems:read"]})).secret;
  const request=(params:object={},error=false)=>rpc(key,"plan_measurements",{source:"cooling",...params},error);
  const start=await request();
  expect(start).toMatchObject({models:[0,1,2,3],actions:[],status:"test",worstCost:3,fixedCost:5,next:{test:0,at:2,cost:1,path:"outlet"}});
  expect(start.tests).toBeUndefined();
  const after=await request({expected:start.plan,readings:[[0,301.5]]});
  expect(after).toMatchObject({plan:start.plan,models:[0,3],spent:1,left:2,next:{test:1,at:.1}});
  const done=await request({expected:start.plan,readings:[[0,301.5],[1,4.2]]});
  expect(done).toMatchObject({status:"common",actions:[3],settings:[{load:22.1}],models:[3],left:0});
  expect(await request({readings:[[0,303]]})).toMatchObject({status:"outside",models:[],actions:[]});
  await request({readings:[[0,301],[0,301]]},true);
  await request({expected:"wrong"},true);
  await request({source:"research"},true);
  const source=await rpc(token,"save_assembly",{source:"cooling"});
  const {coolingBench}=await import("@/domain/studio/calibration/bench");
  const {commissioning}=await import("@/domain/studio/decision/bench");
  const s=await rpc(token,"run_experiment",{release:source.id,spec:coolingBench()});
  const {worlds:_manual,...spec}=commissioning();
  const saved=await request({source:source.id,study:s.id,spec});
  expect(saved.models).toEqual([0]);
  await request({source:"water",study:s.id,spec},true);
  await request({source:source.id,study:s.id,spec:commissioning()},true);
},45000);

it("drafts an evidence policy from a pinned source and routes claimed measurements without a worker vote",async()=>{
  const {ctx,repos,token,issue,services}=await setup();
  const runtime={repos,runs:createRunService(repos),now:Date.now};
  const {projects}=await import("@/domain/cloud/projects");
  const jobs=projects(runtime);
  const versions=catalog(runtime);
  const {id:source}=await rpc(token,"save_assembly",{source:"cooling"});
  const {plan:expected}=await rpc(token,"plan_measurements",{source:"cooling"});
  const inputs={measurements:{source,expected}};
  const limited=(await services.protocol.createToken(ctx,{name:"measurement reader",capabilities:["systems:read"]})).secret;
  await rpc(limited,"draft_system",inputs,true);
  await rpc(token,"draft_system",{measurements:{source,expected:"0".repeat(64)}},true);
  await rpc(token,"draft_system",{...inputs,name:"supplied"},true);
  await rpc(token,"draft_system",{measurements:{source,expected,readings:[[0,301.5]]}},true);
  const draft=await rpc(token,"draft_system",inputs);
  const {version}=draft;
  expect(draft).toMatchObject({state:"draft",tasks:12,measuring:{plan:expected,source,branches:8,depth:2,credits:3,fixed:5}});
  expect(await rpc(token,"draft_system",inputs)).toMatchObject({version});
  expect(await rpc(limited,"get_system",{version})).not.toHaveProperty("measurementSpec");
  expect((await rpc(limited,"get_system",{version,full:true})).measurementSpec.worlds).toHaveLength(4);
  const report=await rpc(token,"evaluate_system",{version,trials:512,seed:137});
  const stored=await versions.version(ctx,version);
  const revised=structuredClone(stored.plan);
  revised.tasks[0].durationMs=60000;
  const adjusted=await versions.draft(ctx,{plan:revised,parent:version});
  expect(adjusted.measuring).toEqual(stored.measuring);
  expect(adjusted.measurementSpec).toEqual(stored.measurementSpec);
  revised.tasks[0].measurement!.bands[0][1]-=.0001;
  expect((await versions.draft(ctx,{plan:revised,parent:version})).measuring).toBeUndefined();
  const launch={version,key:"measurement-case",input:"Observe independent records"};
  await rpc(token,"launch_project",launch,true);
  await versions.review(ctx,version,"publish",report.id);
  const {id:project}=await rpc(token,"launch_project",launch);
  const worker=(await services.protocol.createToken(ctx,{name:"observer",capabilities:["runs:read","runs:write"]})).secret;
  const task=(args:object,error=false)=>rpc(worker,"work_project",{project,...args},error);
  expect((await rpc(worker,"project_queue",{role:"Observer",readOnly:true})).ready).toEqual([]);
  expect((await rpc(worker,"project_queue",{role:"Observer",measurement:true,readOnly:true})).ready).toMatchObject([{id:project,roles:["Observer"]}]);
  expect(await task({op:"claim",role:"Observer",readOnly:true,key:"ordinary"})).not.toHaveProperty("work");
  const {work}=await task({op:"claim",readOnly:true,measurement:true,role:"Observer",key:"test-1"});
  expect(work).toMatchObject({measurement:{path:"outlet",test:0,unit:"k",timeUnit:"hour",at:2,tolerance:1,settings:{load:20,speed:1}}});
  expect(work).not.toHaveProperty("routes");
  expect(work.measurement).not.toHaveProperty("bands");
  const a={ticket:work.measurement.ticket,at:2,unit:"k",timeUnit:"hour",value:301.5,trial:"r1",evidence:"log1"};
  const first={op:"report",taskId:work.taskId,attempt:work.attempt,success:true,costMicros:27,key:"sample-1",result:JSON.stringify(a)};
  await rpc(await issue("other"),"work_project",{...first,project},true);
  await task({...first,route:"M4"},true);
  await task({...first,result:JSON.stringify({...a,at:1})},true);
  await task({...first,result:JSON.stringify({...a,unit:"C"})},true);
  await task({...first,result:JSON.stringify({...a,ticket:"another"})},true);
  await task({...first,result:JSON.stringify(a).replace("{",'{"value":250,')},true);
  await task(first);
  expect((await task(first)).replayed).toBe(true);
  const {work:next}=await task({op:"claim",readOnly:true,measurement:true,key:"test-2"});
  expect(next).toMatchObject({inputs:[],measurement:{test:1,at:.1,unit:"kwh/hour"}});
  const b={ticket:next.measurement.ticket,at:.1,unit:"kwh/hour",timeUnit:"hour",value:4.2,trial:"r2",evidence:"log2"};
  const second={...first,key:"sample-2",taskId:next.taskId,attempt:next.attempt,result:JSON.stringify(b)};
  await task({...second,result:JSON.stringify({...b,trial:"r1"})},true);
  await task({...second,result:JSON.stringify({...b,evidence:"log1"})},true);
  await task(second);
  const status=await rpc(token,"get_project",{project});
  expect(status).toMatchObject({measuring:{source},ready:[],reviews:["review_2"]});
  expect(await rpc(worker,"get_project",{project})).not.toHaveProperty("measuring");
  expect(await task({op:"claim",key:"claim-human"})).not.toHaveProperty("work");
  await task({op:"decide",taskId:"review_2",approve:true,result:"unavailable",key:"human"},true);
  const complete=await jobs.execute(ctx,project,{op:"decide",taskId:"review_2",approve:true,result:"Verified references."},"ok");
  expect(complete.state).toBe("completed");
  const details=await jobs.detail(ctx,project);
  expect(details.info.spent).toBe(54);
  expect(details.project.work.observe_1.route).toBe("M1_4");
  expect(details.project.work.observe_2.route).toBe("M4");
  expect(details.project.work.observe_3.phase).toBe("skipped");
  expect(await rpc(worker,"get_project",{project,taskId:"finding"})).toMatchObject({phase:"done",joinedFrom:"review_2",result:"Verified references.",charged:0,attempt:0});
  expect((await rpc(token,"get_work_graph",{focus:"system:"+version})).nodes)
    .toEqual(expect.arrayContaining([expect.objectContaining({key:"assembly:"+source})]));
},55000);

it("scopes response analysis to the pinned model, input scales and signed-in reader", async () => {
  const {ctx, services} = await setup();
  const token = (await services.protocol.createToken(ctx, {name:"Response reader", capabilities:["systems:read"]})).secret;
  const call = (response: object, extra: object = {}, error = false) =>
    rpc(token, "simulate_assembly", {source:"supply", response, ...extra}, error);
  const plan = await call({view:"plan"});
  expect(plan).toMatchObject({format:"fabric1.response.v1", matched:true, runs:30});
  const expected = plan.id;
  const summary = await call({expected});
  expect(summary).toMatchObject({id:expected, inputs:4, outputs:4, matched:true, over:true, review:false, time:4.775});
  expect(summary.estimated).toBeCloseTo(6.78435, 5);
  expect(summary.replays[0].settled).toBeCloseTo(12.975);
  expect(summary.traces).toBeUndefined();
  expect((await call({view:"sources",expected},{limit:1})).next).toBe(1);
  const page = await call({view:"effects",expected,sign:"minus"}, {offset:3,limit:1});
  expect(page).toMatchObject({total:4, sign:-1,items:[{path:"sourcing.supplier.orders",unit:"item"}]});
  expect(page.items[0].signal).toBeCloseTo(-64.0621, 4);
  const trace = await call({view:"trace",expected}, {path:"market.store.orders",samples:4});
  expect(trace.samples).toHaveLength(4);
  expect(trace.samples[0][4]).toBeCloseTo(9.4243, 4);
  const matrix = await call({view:"matrix",expected,index:0});
  expect(matrix.byInput[0][0]).toBeCloseTo(1);
  expect(matrix.byInput[0][1]).toBe(0);
  await call({view:"matrix",index:99999},{},true);
  await call({view:"trace"},{path:"market.store.call"},true);
  await call({expected,spec:{...plan.spec,at:3}},{},true);
  await call({expected},{source:"cooling"},true);
  await call({spec:plan.spec},{settings:{}},true);
  await call({view:"unknown"},{},true);
  await call({view:"summary"},{loop:true},true);
  await rpc(token, "save_assembly", {source:"supply"}, true);
},30000);

it("plans a resilience study without writing, reuses the verified search and commissions a scoped review",async()=>{
  const {ctx,token,services}=await setup();
  const reader=(await services.protocol.createToken(ctx,{name:"Study review",capabilities:["systems:read"]})).secret;
  const {id:release}=await rpc(token,"save_assembly",{source:"supply"});
  const args={release,spec:{preset:"supply"}};
  const plan=await rpc(reader,"inspect_experiment",{view:"plan",...args});
  expect(plan).toMatchObject({release,expected:expect.stringMatching(/^sx_[a-f0-9]{32}$/),designs:5,runs:118,rounds:2});
  await rpc(reader,"run_experiment",args,true);
  await rpc(token,"run_experiment",{...args,expected:"sx_"+"f".repeat(32)},true);
  await rpc(reader,"inspect_experiment",{...args,view:"fit"},true);
  await rpc(reader,"inspect_experiment",{...args,view:"plan",spec:{preset:"supply",override:1}},true);
  expect((await rpc(reader,"inspect_experiment",{release})).total).toBe(0);
  const record=await rpc(token,"run_experiment",{...args,expected:plan.expected});
  expect(record).toMatchObject({id:plan.expected,engine:"fabric1.resilience.v1",selected:3,safe:true,confirmed:true,
    challenge:{generated:2,rounds:2,status:"clear",simulations:118,families:1}});
  const study=record.id;
  const read=(view:string,extra:object={})=>rpc(reader,"inspect_experiment",{view,study,...extra});
  const proposal=await read("spec");
  expect(proposal.spec.design).toHaveLength(3);
  expect(proposal.spec.resilience.design).toHaveLength(3);
  expect((await rpc(token,"run_experiment",{release,spec:proposal.spec,expected:study})).id).toBe(study);
  const first=await read("challenges",{limit:1});
  expect(first).toMatchObject({total:2,next:1,items:[{candidate:2,counterexample:true,added:[3,4]}]});
  expect(first.items[0].peak).toBeCloseTo(2.008179336,7);
  expect(JSON.stringify(first)).not.toContain("sourcing.supplier.orders");
  const preview=await read("screen");
  expect(preview).toMatchObject({original:50,simulations:10,canConfirm:false,spec:{screen:study},
    cases:[{index:3,necessary:[0,1,2]}],masks:["0","3","3","7","7"]});
  const proof=await read("proof");
  expect(proof.lean).toContain("def chosen : List Row := [(3,7)]");
  const quick={release,spec:preview.spec};
  const projected=await rpc(reader,"inspect_experiment",{...quick,view:"plan"});
  expect(projected).toMatchObject({runs:10,validation:0,rounds:0});
  await rpc(reader,"inspect_experiment",{release,view:"plan",spec:{screen:study,axes:[]}},true);
  const early=await rpc(token,"run_experiment",{...quick,expected:projected.expected});
  expect(early).toMatchObject({confirmed:false,trials:10,selected:3});
  const second=await read("challenges",{index:1});
  expect(second).toMatchObject({candidate:3,counterexample:false,added:[]});
  expect(second.delta).toHaveLength(4);
  expect(second.replays).toHaveLength(2);
  await rpc(reader,"inspect_experiment",{study,view:"challenges",index:2},true);
  const failed=await read("cases",{candidate:2,phase:"design",limit:10});
  expect(failed.items).toHaveLength(5);
  expect(failed.items[3].stress.peak).toBeGreaterThan(2);
  expect((await read("resolution",{index:failed.items[3].index})).breaches).toEqual([3]);
  expect(await read("replay")).toMatchObject({status:"matched",cases:58,differences:0});
  await rpc(reader,"derive_assembly",{study},true);
  const chosen=await rpc(token,"derive_assembly",{study});
  expect(chosen).toMatchObject({id:record.selectedRelease,confirmed:true,parent:release});
  await rpc(reader,"inspect_experiment",{...args,view:"plan",release:chosen.id},true);
  await rpc(reader,"draft_system",{experiment:study},true);
  const review=await rpc(token,"draft_system",{experiment:study});
  expect(review).toMatchObject({state:"draft",reviewing:{id:study,confirmed:true,action:"review",
    challenge:{rounds:2,generated:2,families:1}}});
  expect(JSON.stringify(review)).not.toContain("market.store.orders");
  const exposed=await rpc(reader,"get_system",{version:review.version,portable:true});
  expect(exposed.reviewing).toBeUndefined();
},60000);

it("returns compact dependency evidence and stages a reviewed upgrade through MCP", async () => {
  const { ctx, repos, services } = await setup();
  const library = catalog({ repos, runs: createRunService(repos), now: Date.now });
  const reader = (await services.protocol.createToken(ctx, { name: "Dependency reader", capabilities: ["systems:read"] })).secret;
  const writer = (await services.protocol.createToken(ctx, { name: "System designer", capabilities: ["systems:write"] })).secret;
  const publish = async (name: string, input: object) => {
    const v = await library.draft(ctx, { plan: { name, goal: "Verify a finding", ...input } });
    const report = await library.evaluateVersion(ctx, v.id, { trials: 64, rounds: 1, seed: 855 });
    await library.review(ctx, v.id, "publish", report.id);
    return v.id;
  };
  const entry = { id: "read", title: "Read", role: "Observer", instructions: "Sensitive task instructions", failureRate: 0 };
  const a = await publish("First", { tasks: [entry] });
  const b = await publish("Second", { tasks: [{ ...entry, role: "Analyst" }] });
  const host = await library.combine(ctx, { name: "Review", goal: "Test independent findings",
    wiring: { parts: [{ id: "left", version: a }, { id: "right", version: a }], links: [{ from: "left", to: "right", mode: "results" }] } });
  const usage = await rpc(reader, "get_system", { version: a, usages: true, limit: 1 });
  expect(usage).toMatchObject({ matches: 2, items: [{ parent: host.id, path: "left" }], more: true });
  const impact = { path: "left", replacement: b };
  const result = await rpc(reader, "get_system", { version: host.id, impact });
  expect(result).toMatchObject({ uses: 2, origin: { source: a, parent: host.id, replacement: b }, exposure: { source: 1 } });
  expect(JSON.stringify(result)).not.toContain(entry.instructions);
  const upgrade = { root: host.id, ...impact, review: result.origin.review };
  await rpc(reader, "draft_system", { upgrade }, true);
  await rpc(writer, "draft_system", { upgrade, name: "Smuggled task" }, true);
  await rpc(writer, "draft_system", { upgrade: { ...upgrade, path: "right" } }, true);
  await rpc(reader, "get_system", { version: host.id, impact, scope: "" }, true);
  const saved = await rpc(writer, "draft_system", { upgrade });
  expect(saved).toMatchObject({ parent: host.id, state: "draft" });
  expect(saved.report).toMatch(/^ev_/);
  expect((await rpc(reader, "get_system", { version: saved.version })).upgrade).toMatchObject(upgrade);
  await rpc(writer, "launch_project", { version: saved.version, key: "forbidden" }, true);
}, 60_000);

it("reproduces a placement by system ID, tests the blind direction and isolates review authority", async () => {
  const { ctx, services, token, repos } = await setup();
  const reader = (await services.protocol.createToken(ctx, { name: "Instrument review", capabilities: ["systems:read"] })).secret;
  const get = (placement: object = {}, more: object = {}) =>
    rpc(reader, "inspect_assembly", { view: "placement", source: "tanks", placement, ...more });
  const initial = await get();
  expect(initial).toMatchObject({ status: "candidate", states: 3, structural: { rank: 2, price: 1 }, selected: { rank: 3, price: 3 } });
  expect(initial.expected).toMatch(/^fp_[0-9a-f]{64}$/);
  expect(JSON.stringify(initial).length).toBeLessThan(850);
  const cues = await get({ view: "sites" }, { limit: 1 });
  expect(cues).toMatchObject({ total: 3, items: [{ path: "east.volume", site: 1 }], next: 1 });
  const sample = await get({ view: "replay" });
  expect(sample).toMatchObject({ converged: true, observed: 0, breaches: { total: 2 } });
  const pin = await get({ view: "request", spec: { tolerate: 1 } });
  await rpc(reader, "inspect_assembly", { view: "placement", source: "tanks", placement: { expected: pin.expected } }, true);
  await rpc(reader, "draft_system", { placement: pin }, true);
  await rpc(token, "draft_system", { placement: pin }, true);
  const release = await rpc(token, "save_assembly", { source: "tanks" });
  expect(release.id).toBe(pin.source);
  await rpc(token, "draft_system", { placement: { ...pin, expected: initial.expected } }, true);
  await rpc(token, "draft_system", { placement: pin, upgrade: {} }, true);
  await rpc(token, "draft_system", { placement: { ...pin, channel: "header" } }, true);
  const { version, state, tasks } = await rpc(token, "draft_system", { placement: pin });
  expect(state).toBe("draft");
  expect(tasks).toBe(7);
  expect((await rpc(token, "draft_system", { placement: pin })).version).toBe(version);
  const layout = (view: string) => rpc(reader, "inspect_assembly", { view: "placement", placement: { system: version, view } });
  expect(await layout("summary")).toMatchObject({ expected: pin.expected, selected: { sites: [1,2], price: 7, losses: 0 } });
  expect((await layout("losses")).items).toMatchObject([{ lost: 1, eligible: true }, { lost: 2, eligible: true }]);
  expect((await layout("proof")).lean).toContain("theorem placement_optimal");
  const detail = await rpc(reader, "get_system", { version, full: true });
  expect(detail.placement).toMatchObject({ expected: pin.expected, sites: [1, 2], price: 7 });
  expect(detail.tasks.at(-1).kind).toBe("approval");
  expect(detail.tasks.every((t: {effect: string}) => t.effect === "read")).toBe(true);
  await rpc(reader, "inspect_assembly", { view: "placement", source: "tanks", placement: { system: version } }, true);
  await rpc(token, "launch_project", { version, key: "no-launch" }, true);
  const graph = await rpc(token,"get_work_graph",{focus:"system:"+version});
  expect(graph.nodes).toEqual(expect.arrayContaining([expect.objectContaining({ key:"assembly:"+pin.source })]));
  const schedule = await rpc(token,"evaluate_system",{version,trials:192,seed:13});
  const systems = catalog({repos,runs:createRunService(repos),now:Date.now});
  const published = await systems.review(ctx,version,"publish",schedule.id);
  expect(published.placement).toMatchObject({expected:pin.expected,kind:"sensor"});
  expect(published.placement).not.toHaveProperty("spec");
  const plan = (await systems.version(ctx,version)).plan;
  const revised = await systems.draft(ctx, {parent:version,plan:{...plan,policy:{...plan.policy,parallelism:3}}});
  expect(revised.placement?.expected).toBe(pin.expected);
  const changed = await systems.draft(ctx, {parent:version,plan:{...plan,goal:"A different procedure"}});
  expect(changed.placement).toBeUndefined();
  const { id:project } = await rpc(token,"launch_project",{version,key:"placement-review"});
  const restricted = (await services.protocol.createToken(ctx, {name:"Queue",capabilities:["runs:read"]})).secret;
  expect(await rpc(restricted,"get_project",{project})).not.toHaveProperty("placement");
  expect(await rpc(token,"get_project",{project})).toMatchObject({placement:{expected:pin.expected}});
  const {work} = await rpc(token,"work_project",{project,op:"claim",key:"first",readOnly:true});
  expect(work).toMatchObject({placementSystem:version,skills:["place-channels"]});
  expect(JSON.stringify(work)).not.toContain(pin.source);
  const mount = async (child: string, part: string) => {
    const root = await rpc(token,"draft_system",{name:"Assess "+part,goal:"Check evidence",
      wiring:{parts:[{id:part,version:child}],links:[]}});
    const result = await rpc(token,"evaluate_system",{version:root.version,trials:192,seed:15});
    await systems.review(ctx,root.version,"publish",result.id);
    return root.version;
  };
  const container = await mount(await mount(version,"lab"),"floor");
  const {id:outer} = await rpc(token,"launch_project",{version:container,key:"nested-placement"});
  const nested = await rpc(token,"work_project",{project:outer,op:"claim",key:"nested",readOnly:true});
  expect(nested.work).toMatchObject({ placementSystem:version, instance:{path:"floor.lab",version} });
  const inner = await rpc(reader,"inspect_assembly",{view:"placement",placement:{system:nested.work.placementSystem}});
  expect(inner.expected).toBe(pin.expected);
}, 60_000);

it("replays one pinned timed case with read scope and distinguishes loss of exposure from success",async()=>{
  const {ctx,token,services}=await setup();
  const read=(await services.protocol.createToken(ctx,{name:"Timing",capabilities:["systems:read"]})).secret;
  const source="transfers", exercise="recurring", contract="recovery";
  expect((await rpc(read,"inspect_assembly",{source,view:"contracts",path:"primary"})).items[0]).toMatchObject({
    path:"primary.ceiling",scope:"primary",signals:1
  });
  const call=(timing:object,q:object={},refused=false)=>rpc(read,"simulate_assembly",{source,exercise,timing,...q},refused);
  const report=await call({view:"summary"});
  expect(report).toMatchObject({passed:3,total:4,origin:"simulated",expected:expect.stringMatching(/^ft_[a-f0-9]{64}$/)});
  await call({view:"activations"},{},true);
  await call({view:"summary"},{loop:true},true);
  await call({view:"summary",through:450,expected:report.expected},{},true);
  const times=await call({view:"activations",contract,expected:report.expected},{limit:1,offset:1});
  expect(times).toMatchObject({total:3,next:2,items:[{row:"response",state:"pass",tick:671,observed:745}]});
  expect((await call({view:"explain",contract})).items.at(-1)).toMatchObject({tick:483,unit:"k"});
  expect((await call({view:"conditions",contract,through:482})).items[0]).toMatchObject({activated:1,open:1});
  expect((await call({view:"program",contract})).contract.rows).toHaveLength(6);
  expect((await call({view:"rows",contract,tick:403})).items[1]).toMatchObject({id:"transfer",state:"pass"});
  expect((await call({view:"runs",contract,row:"transfer"})).items).toHaveLength(7);
  expect(await call({view:"samples",contract,through:500},{offset:500})).toMatchObject({total:501,items:[{tick:500}]});
  const {id:release}=await rpc(token,"save_assembly",{source});
  const spec={exercise,axes:[{path:"primary.cooling.pack.contact",values:[13]}],validation:[{"primary.cooling.fan":23}],paired:true};
  await rpc(read,"run_experiment",{release,spec},true);
  const result=await rpc(token,"run_experiment",{release,spec});
  expect(result).toMatchObject({confirmed:false,selected:1,totalFailed:0});
  expect(result.reducedTiming[0]).toMatchObject({before:3,after:2});
  const inspect=(view:string,args:object={},error=false)=>rpc(read,"inspect_experiment",{study:result.id,view,...args},error);
  expect(await inspect("coverage")).toMatchObject({total:6,possiblyTruncated:false});
  const selected=await inspect("cases",{candidate:1,phase:"design"});
  const index=selected.items[0].index;
  expect(selected.items[0].timing).toMatchObject({passed:4,contracts:4,activations:4});
  expect(await inspect("timing",{index,timing:{view:"activations",contract}})).toMatchObject({
    matched:"timing",phase:"design",candidate:1,fine:false,total:2
  });
  await inspect("timing",{index,timing:{finer:true}},true);
  await inspect("timing",{index,timing:{trace:{}}},true);
  await inspect("timing",{},true);
  await inspect("timing",{index:717},true);
  await inspect("cases",{index,timing:{}},true);
  await rpc(token,"derive_assembly",{study:result.id},true);
},30000);

it("sends one revision at a time through the MCP gateway, enforces separate credentials and returns only the accepted answer", async () => {
  const {repos,ctx,token,issue}=await setup();
  const reviewer=await issue("reviewer");
  const library=catalog({repos,runs:createRunService(repos),now:Date.now});
  async function release(spec:object) {
    const {version}=await rpc(token,"draft_system",spec);
    const score=await rpc(token,"evaluate_system",{version,trials:128,seed:2039});
    await library.review(ctx,version,"publish",score.id);
    return version;
  }
  const name="Study receipt",goal="Check a document";
  const make=async (id:string) => ({
    version:await release({name:id,goal,tasks:[{id,title:id,role:id,failureRate:0}]}),input:id,output:id,
  });
  const build=await make("design"),review=await make("critic");
  const feedback={build,review,rounds:3,accept:{field:"valid",op:"eq",value:true}};
  expect(await rpc(token,"get_system",{version:build.version,feedback:""})).toMatchObject({items:[{input:"design",output:"design",entries:1}]});
  expect(await rpc(token,"get_system",{version:review.version,feedback:"critic"})).toMatchObject({items:[{input:"critic"}]});
  await rpc(token,"get_system",{version:review.version,feedback:"invalid"},true);
  await rpc(token,"get_system",{version:review.version,feedback:"",scope:""},true);
  await rpc(token,"draft_system",{name,goal,feedback,tasks:[{id:"task",title:"Extra"}]},true);
  const version=await release({name,goal,feedback});
  expect(await rpc(token,"get_system",{version})).toMatchObject({feedback:{...feedback,separate:true},output:"accepted"});
  const {id:project}=await rpc(token,"launch_project",{version,input:"Review a specimen",key:"trial-a"});
  const values=["first",'{"valid":false,"comment":"one missing"}',"next",'{"valid":true}'];
  for(const [i,result] of values.entries()) {
    const agent=i%2?reviewer:token;
    const claim={project,op:"claim",readOnly:true,key:"claim"+i};
    expect((await rpc(agent,"project_queue",{readOnly:true})).ready).toMatchObject([{id:project,roles:[i%2?"critic":"design"]}]);
    if (i>0) {
      expect((await rpc(i%2?token:reviewer,"project_queue",{readOnly:true})).ready).toEqual([]);
      const blocked=await rpc(i%2?token:reviewer,"work_project",claim);
      expect(blocked.work).toBeUndefined();
      expect(blocked.change.type).toBe("idle");
    }
    const {work}=await rpc(agent,"work_project",claim);
    expect(work.feedback).toMatchObject([{round:i<2?1:2,side:i%2?"review":"build"}]);
    if(i===2)expect(work.inputs).toMatchObject([{id:work.feedback[0].answer,output:"first"},{id:work.feedback[0].review,output:values[1]}]);
    await rpc(agent,"work_project",{project,op:"report",taskId:work.taskId,attempt:work.attempt,
      success:true,result,costMicros:90,key:"report"+i});
  }
  const trace=await rpc(token,"get_project",{project,feedback:""});
  expect(trace).toMatchObject({acceptedRound:2,delivered:true,steps:[{state:"revise"},{state:"accepted"},{state:"skipped"}]});
  expect(JSON.stringify(trace)).not.toContain("one missing");
  expect(await rpc(token,"get_project",{project,taskId:trace.output})).toMatchObject({phase:"done",result:"next"});
  await rpc(token,"get_project",{project,feedback:"",taskId:"accepted"},true);
},30_000);

it("lets agents inspect one cutoff without the key, propose an exact revision and stop at human authorization",async()=>{
  const {repos,services,ctx,token,issue}=await setup();
  const reviewer=await issue("assessment");
  const library=catalog({repos,runs:createRunService(repos),now:Date.now});
  const publish=async (spec:object)=>{
    const {version}=await rpc(token,"draft_system",spec);
    const report=await rpc(token,"evaluate_system",{version,trials:128,seed:841});
    await library.review(ctx,version,"publish",report.id);
    return version;
  };
  const name="Inspection",goal="Review an observation";
  const team=async (id:string)=>({
    version:await publish({name:id,goal,tasks:[{id,title:id,role:id,failureRate:0}]}),input:id,output:id
  });
  const build=await team("draft"),review=await team("review");
  const version=await publish({name,goal,feedback:{build,review,rounds:1,accept:{field:"delta",op:"lte",value:0}}});
  const spec={name,version,output:"finalCheck",grader:"label",repetitions:1,cutoffs:[1,4],
    cases:Array.from({length:8},(_,i)=>({input:"Question "+i,expected:"restricted-answer-"+i})),key:"compare-001"};
  const suite=await rpc(token,"register_benchmark",spec);
  const args={benchmark:suite.id};
  await rpc(token,"register_benchmark",{...spec,cutoffs:[0],key:"compare-002"},true);
  await rpc(token,"get_benchmark",{...args,cutoff:1},true);
  await rpc(token,"refine_system",args,true);
  for(const start of [0,4]) {
    const {items}=await rpc(token,"launch_trials",{...args,start,count:4,maxCostMicros:suite.maxCostMicros});
    for(const {slot,project} of items) {
      const results=[spec.cases[slot].expected,JSON.stringify({delta:slot<3?1:0,reason:"private-review"})];
      for(const [i,result] of results.entries()) {
        const worker=i?reviewer:token;
        const {work}=await rpc(worker,"work_project",{project,op:"claim",readOnly:true,key:"claim"+i});
        expect(JSON.stringify(work)).not.toMatch(/cutoffs|"expected"|reviewRule/);
        await rpc(worker,"work_project",{project,op:"report",taskId:work.taskId,attempt:work.attempt,
          success:true,result,costMicros:40,key:"report"+i});
      }
      if(slot===6) {
        const seen=await rpc(token,"get_benchmark",args);
        expect(seen.complete).toBe(false);
        expect(seen.cutoffs).toBeUndefined();
        expect(JSON.stringify(seen)).not.toMatch(/restricted-answer|private-review/);
      }
    }
  }
  const compact=await rpc(token,"get_benchmark",args);
  expect(compact.cutoffs).toMatchObject({state:"trial",origin:{method:"review-cutoff.v1",value:1,gains:3,losses:0}});
  expect(compact.cutoffs.points).toEqual([[0,5,5,0,640,640],[1,8,8,0,640,640],[4,8,8,0,640,640]]);
  expect(compact.trials).toBeUndefined();
  expect(JSON.stringify(compact)).not.toMatch(/differences|restricted-answer|private-review/);
  const page={...args,cutoff:1,limit:2};
  expect(await rpc(token,"get_benchmark",page)).toMatchObject({differences:[[0,1,"right"],[1,1,"right"]],next:2});
  expect(await rpc(token,"get_benchmark",{...page,offset:2})).toMatchObject({differences:[[2,1,"right"]],next:null});
  await rpc(token,"get_benchmark",{...page,cutoff:2},true);
  await rpc(token,"get_benchmark",{...page,full:true},true);
  await rpc(token,"get_benchmark",{...args,offset:2},true);
  const writer=await services.protocol.createToken(ctx,{name:"Author",capabilities:["systems:read","systems:write"]});
  await rpc(writer.secret,"refine_system",args,true);
  const draft=await rpc(token,"refine_system",args);
  expect(draft.state).toBe("draft");
  const detail=await rpc(token,"get_system",{version:draft.version});
  expect(detail).toMatchObject({parent:version,cutoff:compact.cutoffs.origin,feedback:{accept:{value:1},separate:true}});
  await rpc(token,"launch_project",{version:draft.version,key:"launch"},true);
  await rpc(token,"register_benchmark",{...spec,version:draft.version,key:"confirm-001"},true);
},60_000);

it("scopes service traces to the same order, checks commands and versions only a verified service cycle",async()=>{
  const {token,ctx,services}=await setup();
  const reader=(await services.protocol.createToken(ctx,{name:"Service checks",capabilities:["systems:read"]})).secret;
  const original=await rpc(token,"save_assembly",{source:"lab"});
  const source=original.id,cycle=["language.served","vision.served","planning.served"],exercise="two_rounds";
  const read=(view:string,options:Record<string,unknown>={},fails=false)=>rpc(reader,"check_states",{source,cycle,view,...options},fails);
  const p=await read("progress",{exercise});
  expect(p).toMatchObject({canApply:true,rule:"service_cycle",goals:3,bounds:{first:8,returnWithin:9,guards:6},
    scenario:{before:{missed:15},after:{fired:18,blocked:2}}});
  expect(JSON.stringify(p).length).toBeLessThan(900);
  expect(await read("progress_goals",{offset:1,limit:1})).toMatchObject({
    total:3,next:2,items:[{rule:"vision.served",first:5,returnWithin:9,from:11}]
  });
  expect(await read("progress_events",{state:0,limit:1})).toMatchObject({due:"language.served",items:[{decision:"allow"}]});
  expect(await read("progress_trace",{recipient:cycle[1],limit:1})).toMatchObject({
    start:11,end:11,total:9,items:[[11,"return_vision",13,true]]
  });
  expect(await read("progress_trace",{recipient:cycle[1],state:0})).toMatchObject({total:5,start:0});
  expect(await read("progress_states",{offset:18})).toMatchObject({items:[{due:"language.served",round:true}]});
  expect(await read("progress",{exercise,cycle:[...cycle].reverse()})).toMatchObject({canApply:false,scenario:{after:{ok:false}}});
  await read("progress",{rule:"language.served"},true);
  await read("progress_trace",{recipient:"other"},true);
  await read("progress_trace",{recipient:cycle[1],state:2},true);
  await read("progress_events",{cycle:[cycle[1],cycle[1]]},true);
  await read("progress_goals",{exercise},true);
  const args={source,patch:{progress:{cycle,exercise}}};
  await rpc(reader,"save_assembly",args,true);
  for(const progress of [{cycle,rule:cycle[1]},{cycle:[...cycle].reverse(),exercise},{exercise}])
    await rpc(token,"save_assembly",{source,patch:{progress}},true);
  const saved=await rpc(token,"save_assembly",args);
  expect(saved.parent).toBe(source);
  expect(await rpc(reader,"check_states",{source:saved.id})).toMatchObject({ok:true,states:9,passed:7,rules:7});
  expect(await rpc(reader,"check_states",{source:saved.id,rule:p.checkpoint,view:"progress",exercise})).toMatchObject({
    status:"satisfied",canApply:false,scenario:{after:{ok:true}}
  });
  expect(await rpc(reader,"check_states",{source})).toMatchObject({ok:false,states:7});
  await rpc(token,"save_assembly",{...args,source:saved.id},true);
});

it("keeps the same required shifts on read and write, including independent misses and held decisions",async()=>{
  const {token,ctx,services}=await setup();
  const reader=(await services.protocol.createToken(ctx,{name:"Shift review",capabilities:["systems:read"]})).secret;
  const original=await rpc(token,"save_assembly",{source:"fleet"});
  const source=original.id;
  const cycle=["east","west"].flatMap(s=>["language","vision","planning"].map(t=>s+"."+t+".served"));
  const policy={cycle,required:["handover","west"],preference:"direct"};
  const read=(view:string,extra:object={},bad=false)=>rpc(reader,"check_states",{source,view,...policy,...extra},bad);
  const save=(extra:object={},bad=false,key=token)=>rpc(key,"save_assembly",{source,patch:{progress:{...policy,...extra}}},bad);
  expect(await read("progress")).toMatchObject({met:true,canApply:true,passed:15,bounds:{returnWithin:28},
    contract:{attempts:36,keep:12,cut:0,ok:true,checks:[{id:"handover",ok:true},{id:"west",ok:true}]}});
  expect(await read("progress_requirements",{offset:2,limit:1})).toMatchObject({
    total:36,next:3,items:[["handover",2,expect.any(Number),3,"west.grant_language","keep",expect.any(Number),"fire",true]],
    before:{tests:[["handover",false,9],["west",false,9]]}
  });
  expect(await read("progress_events",{state:0})).toMatchObject({items:[{decision:"required"},{decision:"required"}]});
  expect(await read("progress",{exercise:"reserve"})).toMatchObject({met:true,canApply:false,scenario:{after:{ok:false}}});
  expect(await read("progress",{required:["solo"]})).toMatchObject({status:"impossible",met:false,canApply:false});
  expect(await read("progress",{required:["handover","reserve"]})).toMatchObject({status:"inconsistent",canApply:false,
    current:{scenario:"reserve",command:0,state:0},prior:{scenario:"handover",command:0,state:0}});
  await read("summary",{},true);
  for(const required of [[],["missing"],["west","west"],["handover","west","solo","reserve","a","b","c","d","e"]])
    await read("progress",{required},true);
  await save({},true,reader);
  for(const extra of [{exercise:"reserve"},{required:["solo"]},{required:["handover","reserve"]},{required:[]}])
    await save(extra,true);
  const saved=await save();
  expect(saved.parent).toBe(source);
  expect((await save()).id).toBe(saved.id);
  expect(await rpc(reader,"check_states",{source:saved.id,view:"progress",required:policy.required,rule:"service_cycle"}))
    .toMatchObject({status:"satisfied",met:true,canApply:false});
  expect(await rpc(reader,"check_states",{source})).toMatchObject({ok:false,states:81});
});

it("offers verified event memory without write access and rebuilds it on the pinned original before saving",async()=>{
  const {token,ctx,services}=await setup();
  const reader=(await services.protocol.createToken(ctx,{name:"Counter reviewer",capabilities:["systems:read"]})).secret;
  const {id:source}=await rpc(token,"save_assembly",{source:"fleet"});
  const cycle=["east","west"].flatMap(s=>["language","vision","planning"].map(t=>s+"."+t+".served"));
  const policy={cycle,required:["handover","west","solo"],preference:"direct"};
  const read=(view:string,extra:object={},bad=false)=>rpc(reader,"check_states",{source,view,...policy,...extra},bad);
  const save=(extra:object={},bad=false,key=token)=>rpc(key,"save_assembly",{source,patch:{progress:{...policy,...extra}}},bad);
  const counter={event:"east.grant_language",mode:"saturate",values:4};
  const report=await read("progress_memory",{limit:2});
  expect(report).toMatchObject({minimum:3,next:2,items:[{state:45,at:9},{state:45,at:18}],
    designs:[{met:true,returnWithin:52},{counter,met:true,returnWithin:28,longestGap:36}]});
  expect(await read("progress_memory",{counter,offset:2})).toMatchObject({minimum:3,items:[{at:27,value:3}]});
  expect(await read("progress",{counter})).toMatchObject({canApply:true,met:true,counter,bounds:{first:44,returnWithin:28},
    contract:{attempts:63,ok:true}});
  expect(await read("progress",{counter,exercise:"reserve"})).toMatchObject({canApply:false,met:true});
  expect(await read("progress",{counter,required:["handover","reserve"]})).toMatchObject({status:"inconsistent",canApply:false});
  for(const bad of [{...counter,values:1},{...counter,values:33},{...counter,event:"missing"},{...counter,secret:"unexpected"}]) {
    await read("progress",{counter:bad},true);
    await save({counter:bad},true);
  }
  await save({counter},true,reader);
  await save({counter,exercise:"reserve"},true);
  await save({counter:{...counter,values:3}},true);
  const saved=await save({counter});
  expect(saved.parent).toBe(source);
  expect((await save({counter})).id).toBe(saved.id);
  expect(await rpc(reader,"check_states",{source:saved.id,view:"progress",rule:"service_cycle",required:policy.required}))
    .toMatchObject({status:"satisfied",met:true,canApply:false});
  expect(await rpc(reader,"check_states",{source:saved.id})).toMatchObject({ok:true,states:426,transitions:758});
  expect(await rpc(reader,"check_states",{source})).toMatchObject({ok:false,states:81});
});

it("keeps each reused lab's history separate through discovery, save and replay",async()=>{
  const {token,ctx,services}=await setup();
  const key=(await services.protocol.createToken(ctx,{name:"Memory reader",capabilities:["systems:read"]})).secret;
  const source=(await rpc(token,"save_assembly",{source:"bursts"})).id;
  const cycle=["language","vision","planning"].flatMap(k=>["east."+k+".served","west."+k+".served"]);
  const policy={cycle,required:["handover","west","solo","ten","twelve","mirror"],preference:"direct"};
  const read=(extra:object)=>rpc(key,"check_states",{source,...policy,...extra});
  const counts=await read({view:"progress_memory",limit:1});
  const counter={event:"grant_language",mode:"saturate",values:5,definition:"lab"};
  expect(counts).toMatchObject({minimum:4,total:4,designs:[
    {copies:1,met:true,returnWithin:55},{copies:1,met:true,returnWithin:37},
    {copies:2,met:true,returnWithin:55},{copies:2,met:true,returnWithin:19,counter}
  ]});
  expect(await read({view:"progress_memory",counter,limit:1,offset:3})).toMatchObject({
    order:["east","west"],items:[{at:30,value:[4,0]}]
  });
  expect(await read({view:"progress",counter})).toMatchObject({met:true,canApply:true,contract:{ok:true,attempts:156}});
  const patch={progress:{...policy,counter}};
  await rpc(key,"save_assembly",{source,patch},true);
  const saved=await rpc(token,"save_assembly",{source,patch});
  expect(await rpc(key,"check_states",{source:saved.id})).toMatchObject({ok:true,states:850,transitions:1372});
  expect(await rpc(key,"check_states",{source:saved.id,view:"progress",rule:"service_cycle",required:policy.required}))
    .toMatchObject({status:"satisfied",met:true,canApply:false});
},30000);

it("prices, explains and reuses a failed schedule over the signed gateway",async()=>{
  const {ctx,token,services}=await setup();
  const reader=(await services.protocol.createToken(ctx,{name:"Schedule inspection",capabilities:["systems:read"]})).secret;
  const {id:release}=await rpc(token,"save_assembly",{source:"bursts"});
  const args={release,spec:{preset:"orders"}};
  const plan=await rpc(reader,"inspect_experiment",{...args,view:"plan"});
  expect(plan).toMatchObject({designs:2,orders:64,runs:128,commands:18,overlap:[],expected:expect.stringMatching(/^sx_/)});
  await rpc(reader,"run_experiment",args,true);
  await rpc(token,"run_experiment",{...args,spec:{preset:"orders",prefix:[0]},expected:plan.expected},true);
  await rpc(reader,"inspect_experiment",{...args,spec:{preset:"orders",prefix:[2]},view:"plan"},true);
  const record=await rpc(token,"run_experiment",{...args,expected:plan.expected});
  const study=record.id;
  expect(record).toMatchObject({id:plan.expected,engine:"fabric1.schedules.v1",trials:128,confirmed:false,safe:true,
    schedules:{reference:19,passes:64,regressions:0,gains:45,overlap:0}});
  const inspect=(input:object={},bad=false)=>rpc(reader,"inspect_experiment",{study,view:"schedules",...input},bad);
  const list=await inspect({offset:1,limit:2});
  expect(list).toMatchObject({next:3,total:64});
  expect(list.items[0]).toMatchObject({index:1,lanes:[1,0,0,0,0,0],change:"gain"});
  expect(list.items[0].designs[0]).toMatchObject({trial:1,misses:12,command:6});
  const detail=await inspect({index:1,candidate:0,offset:6,limit:1});
  expect(detail).toMatchObject({matched:"case",total:18,firstMismatch:{step:6,reason:"guard"},
    items:[{i:6,event:"west.grant_vision",result:"blocked",miss:true}]});
  await inspect({index:1,candidate:4},true);
  await inspect({index:1,phase:"finer"},true);
  await inspect({candidate:1},true);
  await inspect({index:64},true);
  expect(await inspect({view:"replay"})).toMatchObject({status:"matched",cases:128});
  const order={index:1,id:"east_leads"};
  await rpc(reader,"derive_assembly",{study,order},true);
  await rpc(token,"derive_assembly",{study},true);
  await rpc(token,"derive_assembly",{study,order,candidate:0},true);
  await rpc(token,"derive_assembly",{study,order:{...order,id:"solo"}},true);
  const next=await rpc(token,"derive_assembly",{study,order});
  expect(next).toMatchObject({parent:release,order,confirmed:false});
  expect(next.repeat.schedules.required.at(-1)).toBe(order.id);
  const result=await rpc(token,"run_experiment",{release:next.id,spec:next.repeat});
  expect(result).toMatchObject({confirmed:false,schedules:{reference:40,passes:64,gains:24,overlap:1}});
  const history=await rpc(reader,"inspect_experiment",{release:next.id});
  expect(history.items[0].coverage).toMatchObject({reused:64,seenInDesign:1});
  await rpc(reader,"draft_system",{experiment:result.id},true);
  const review=await rpc(token,"draft_system",{experiment:result.id});
  expect(review.reviewing).toMatchObject({action:"replicate",issues:expect.arrayContaining(["exposure","refinement"])});
},90000);

it("replays a hot press schedule at three resolutions over MCP",async()=>{
  const {token}=await setup();
  const {id:release}=await rpc(token,"save_assembly",{source:"shifts"});
  const args={release,spec:{preset:"press"}};
  const plan=await rpc(token,"inspect_experiment",{...args,view:"plan"});
  expect(plan).toMatchObject({orders:16,runs:64,preparation:0,inspections:64*81*43,commands:38});
  await rpc(token,"inspect_experiment",{release,spec:{preset:"orders"},view:"plan"},true);
  await rpc(token,"run_experiment",{release,spec:{preset:"press",prefix:[]}},true);
  const record=await rpc(token,"run_experiment",{...args,expected:plan.expected});
  expect(record).toMatchObject({safe:false,improved:false,confirmed:false,schedules:{passes:8,reference:8}});
  const inspect=(view:string,index:number,more:object={})=>rpc(token,"inspect_experiment",{study:record.id,view,index,...more});
  const failed=await inspect("schedules",0,{phase:"finer",limit:1});
  expect(failed).toMatchObject({matched:"case",total:42,candidate:1,finer:true,misses:[],breaches:[{variable:"heat",max:650}]});
  expect(failed.breaches[0].value).toBeCloseTo(882.13326,4);
  const test=failed.order.designs[1].fine;
  expect(await inspect("timing",test)).toMatchObject({condition:0,candidate:1,fine:true,phase:"validation",matched:"timing"});
  expect(await inspect("resolution",test)).toMatchObject({condition:0,candidate:1,period:.1,violations:0,eventMisses:0,
    timing:{verdicts:["fail"]},totalBreaches:1});
  const passed=await inspect("schedules",5);
  expect(passed).toMatchObject({order:{change:"pass"},breaches:[],misses:[]});
  expect(await inspect("resolution",passed.order.designs[0].trial)).toMatchObject({condition:5,totalBreaches:0,
    timing:{verdicts:["pass"]},recordedConfirmation:false});
},60000);

it("offers a causal alternative, waits for actual requests and checks a live group through MCP",async()=>{
  const {ctx,repos,token,services}=await setup();
  const versions=catalog({repos,runs:createRunService(repos),now:Date.now});
  const {turnPlan}=await import("@/domain/cloud/turn-plan");
  const plan=turnPlan({slots:4,control:[2,3],fixed:[],start:0,cadence:2,unit:"s",
    lanes:[{source:"high",batch:1},{source:"low",batch:1}],
    outcomes:Array.from({length:16},(_,i)=>i.toString(2).padStart(4,"0").includes("00")?"fail":"pass")});
  const child=await versions.draft(ctx,{plan});
  async function publish(version:string){
    const report=await rpc(token,"evaluate_system",{version,seed:11,trials:512});
    await versions.review(ctx,version,"publish",report.id);
  }
  await publish(child.id);
  const {version}=await rpc(token,"draft_system",{name:"Pair",goal:"Check each order",
    wiring:{parts:[{id:"first",version:child.id},{id:"second",version:child.id}]}});
  const intake=(await services.protocol.createToken(ctx,{name:"intake",capabilities:["runs:read","runs:write"]})).secret;
  const readOnly=(await services.protocol.createToken(ctx,{name:"read only",capabilities:["systems:read"]})).secret;
  const study=(pool:object,bad=false)=>rpc(token,"get_system",{version,pool},bad);
  const {items}=await study({});
  const cells=items.map((r:{example:object},i:number)=>({...r.example,amounts:[4,2],first:i+1,last:i+1}));
  const input={capacity:6,unit:"seats",cells};
  expect(await study({show:"compare",input})).toMatchObject({outside:"16",baseline:"36",
    prior:{orders:"24",screened:"32"},current:{orders:"32",peak:6}});
  const timing="current";
  expect(await study({input,timing,show:"trace",prefix:[1,0]})).toMatchObject({
    total:8,items:expect.arrayContaining([expect.objectContaining({index:2,choices:[
      {lane:0,status:"over",kept:"0",screened:"0",amount:4,total:8},
      {lane:1,status:"allowed",kept:"4",screened:"4",amount:2,total:6}]})])});
  await study({input,timing,show:"trace",prefix:[1,0,0]},true);
  await study({input,timing,show:"compare"},true);
  const blocked={...input,capacity:4};
  await study({input:blocked,timing,show:"coordinate"},true);
  expect(await study({input:blocked,timing,show:"obstruction"})).toMatchObject({complete:true});
  const {proposal}=await study({input,timing,show:"coordinate"});
  await rpc(readOnly,"draft_system",proposal,true);
  await rpc(token,"draft_system",{...proposal,name:"Change"},true);
  await rpc(token,"draft_system",{pool:{...proposal.pool,timing:"prior"}},true);
  const draft=await rpc(token,"draft_system",proposal);
  expect(draft).toMatchObject({state:"draft",parent:version,peak:6,sequences:2,orders:"32"});
  const query=(show:string)=>rpc(token,"get_system",{version:draft.version,pool:{show},limit:1});
  expect(await query("groups")).toMatchObject({total:1,items:[{anchor:draft.anchor}]});
  expect(await query("waves")).toMatchObject({total:8,next:1,items:[{id:draft.anchor,wave:1}]});
  await rpc(token,"launch_project",{version:draft.version,key:"tooearly"},true);
  await publish(draft.version);
  await rpc(readOnly,"launch_project",{version:draft.version,key:"denied"},true);
  const {id:project}=await rpc(token,"launch_project",{version:draft.version,input:"restricted",key:"coordinated"});
  const watch=()=>rpc(token,"get_project",{project,pool:"waves",scope:draft.anchor,limit:2});
  expect(await watch()).toMatchObject({reported:0,remaining:"32",next:2});
  await rpc(intake,"get_project",{project,pool:"waves"},true);
  await rpc(token,"get_project",{project,pool:"waves",scope:"missing"},true);
  const work=(who:string,body:object,bad=false)=>rpc(who,"work_project",{project,...body},bad);
  const take=(who:string,role:string,key:string)=>work(who,{op:"claim",turn:true,role,key});
  for(const [k,lane] of [1,0].entries()){
    const {work:q}=await take(intake,"Intake","in"+k);
    await work(intake,{op:"report",taskId:q.taskId,attempt:1,success:true,costMicros:1,key:"report"+k,
      result:JSON.stringify({ticket:q.turn.ticket,lane,evidence:"private_"+k})});
    if(!k)expect(await take(token,"Dispatcher","tooearly")).not.toHaveProperty("work");
  }
  expect(await take(intake,"Dispatcher","sides")).not.toHaveProperty("work");
  const {work:q}=await take(token,"Dispatcher","decision");
  expect(q.turn).toMatchObject({prefix:"B",choices:[{lane:1}]});
  expect(JSON.stringify(q)).not.toContain("private");
  expect(q.input).toBe("");
  expect(q.inputs).toEqual([]);
  const reply=(lane:number)=>work(token,{op:"report",taskId:q.taskId,attempt:1,success:true,costMicros:1,
    key:"choice",result:JSON.stringify({ticket:q.turn.ticket,lane,evidence:"decision"})},!lane);
  await reply(0);
  expect(await watch()).toMatchObject({reported:2,remaining:"4"});
  await reply(1);
  expect(await watch()).toMatchObject({reported:3,remaining:"4",items:[{recorded:2},{recorded:6,possible:6}]});
},30000);

it("reserves a shared pool through MCP, preserves outside inputs and enforces the reviewed reduction",async()=>{
  const {ctx,repos,token,services}=await setup();
  const versions=catalog({repos,runs:createRunService(repos),now:Date.now});
  const {turnPlan}=await import("@/domain/cloud/turn-plan");
  const plan=turnPlan({slots:4,control:[2,3],fixed:[],start:0,cadence:2,unit:"s",
    lanes:[{source:"high",batch:1},{source:"low",batch:1}],
    outcomes:Array.from({length:16},(_,i)=>i.toString(2).padStart(4,"0").includes("00")?"fail":"pass")});
  const child=await versions.draft(ctx,{plan});
  async function publish(version:string){
    const report=await rpc(token,"evaluate_system",{version,seed:11,trials:512});
    await versions.review(ctx,version,"publish",report.id);
  }
  await publish(child.id);
  const {version}=await rpc(token,"draft_system",{name:"Pair",goal:"Check each order",
    wiring:{parts:[{id:"first",version:child.id},{id:"second",version:child.id}]}});
  const worker=(await services.protocol.createToken(ctx,{name:"worker",capabilities:["runs:read","runs:write"]})).secret;
  const writer=(await services.protocol.createToken(ctx,{name:"writer",capabilities:["systems:write"]})).secret;
  const read=(pool:object,more:object={},bad=false)=>rpc(token,"get_system",{version,pool,...more},bad);
  const a=await read({},{limit:1}),b=await read({},{offset:1});
  expect(a).toMatchObject({total:2,next:1,items:[{path:"first",control:[2,3]}]});
  expect(b.items).toHaveLength(1);
  const cells=[a.items[0],b.items[0]].map((m,i)=>({...m.example,first:i+1,last:i+1,amounts:[4,2]}));
  const input={capacity:6,unit:"seats",cells};
  const result=await read({input});
  expect(result).toMatchObject({status:"fits",minimum:6,preferred:1,before:{peak:8,end:5,orders:"36"},
    items:[{point:0,fits:false},{point:1,fits:true,orders:"24"}]});
  await read({input},{full:true},true);
  await read({input,show:"draft",point:0},{},true);
  await read({input,show:"draft",original:true},{},true);
  expect(await read({input,show:"witness",original:true})).toMatchObject({slot:2,load:8,items:[{amount:4},{amount:4}]});
  expect(await read({input,show:"pro"})).toMatchObject({schema:"systems.composition.v1",limits:{slot_2:6}});
  const {proposal}=await read({input,show:"draft"});
  await rpc(worker,"draft_system",proposal,true);
  await rpc(token,"draft_system",{...proposal,name:"Other"},true);
  await rpc(token,"draft_system",{pool:{...proposal.pool,input:{...input,capacity:7}}},true);
  const draft=await rpc(writer,"draft_system",proposal);
  expect(draft).toMatchObject({orders:"24",peak:6,parent:version,state:"draft"});
  expect((await rpc(token,"draft_system",proposal)).version).toEqual(draft.version);
  const next=await versions.version(ctx,draft.version);
  expect(next.hierarchy!.frames.map(f=>f.adapted)).toEqual([true,undefined]);
  expect(next.hierarchy!.wiring).toBeUndefined();
  const original=await versions.version(ctx,version);
  expect(original.plan.tasks[0].turn!.table?.allow).toBeUndefined();
  expect(next.plan.tasks[0].turn!.table?.allow).toEqual([6,7,14,15]);
  expect((await rpc(token,"get_system",{version:draft.version,pool:{show:"reserved"}})).expected).toBe(proposal.pool.expected);
  // A scheduling-only change must retain the independent calendar and the
  // original allowed orders. The version remains distinct and unevaluated.
  const tuned=await versions.draft(ctx,{parent:draft.version,plan:{...next.plan,policy:{
    ...next.plan.policy,parallelism:next.plan.policy.parallelism===1?2:1}}});
  expect(tuned.id).not.toBe(draft.version);
  expect(tuned.state).toBe("draft");
  expect(tuned.evaluationId).toBeUndefined();
  expect(await rpc(token,"get_system",{version:tuned.id,pool:{show:"reserved"}}))
    .toMatchObject({parent:version,expected:proposal.pool.expected,orders:"24",peak:6});
  await publish(draft.version);
  const {id:project}=await rpc(token,"launch_project",{version:draft.version,input:"",key:"pair"});
  await rpc(worker,"get_project",{project,pool:"slots"},true);
  const slots=()=>rpc(token,"get_project",{project,pool:"slots",limit:2});
  expect(await slots()).toMatchObject({remaining:"24",reported:0,reserved:6,possiblePeak:6,next:2});
  const act=(who:string,args:object,bad=false)=>rpc(who,"work_project",{project,...args},bad);
  const claim=(who:string,role:string,key:string)=>act(who,{op:"claim",turn:true,role,key});
  const {work}=await claim(worker,"Intake","intake");
  expect(work.turn.choices).toHaveLength(2);
  await act(worker,{key:"outside",op:"report",taskId:work.taskId,attempt:1,success:true,costMicros:1,
    result:JSON.stringify({ticket:work.turn.ticket,evidence:"stream",lane:1})});
  const {work:dispatch}=await claim(token,"Dispatcher","dispatch");
  expect(dispatch.turn).toMatchObject({prefix:"B",choices:[{lane:1}]});
  const report=(lane:number)=>act(token,{key:"response",op:"report",taskId:dispatch.taskId,attempt:1,success:true,costMicros:1,
    result:JSON.stringify({ticket:dispatch.turn.ticket,evidence:"choice",lane})},lane===0);
  await report(0);
  expect(await slots()).toMatchObject({reported:1,remaining:"12"});
  await report(1);
  expect(await slots()).toMatchObject({reported:2,remaining:"12",items:[{recorded:2,possible:2},{recorded:2,possible:6}]});
  expect((await rpc(token,"get_project",{project,pool:"cells"})).items[0].observed).toEqual([2,2,null,null]);
},60_000);


it("claims only pinned, affordable jobs through the low-context kit and recovers a lost acknowledgement",async()=>{
  const {ctx,repos,token,services}=await setup();
  const versions=catalog({repos,runs:createRunService(repos),now:Date.now});
  const {id:source}=await rpc(token,"save_assembly",{source:"shifting"});
  const {expected,inspect}=await rpc(token,"simulate_assembly",{source,recourse:{}});
  const {version}=await rpc(token,"draft_system",{signals:{source,expected,inspect,hold:.25}});
  const score=await rpc(token,"evaluate_system",{version,seed:11,trials:128});
  await versions.review(ctx,version,"publish",score.id);
  const {id:project}=await rpc(token,"launch_project",{version,key:"job-kit"});
  const {client}=await import(/* @vite-ignore */ path.resolve("integrations/fabric1/client.mjs"));
  const profiles=(await import("@/lib/mcp/profiles.json")).default;
  const sent:string[]=[];
  let lost=false;
  async function session(role:string){
    const grant=await services.protocol.createToken(ctx,{name:"Signal "+role,
      capabilities:["runs:read","runs:write"],mcpTools:["project_queue","work_project"]});
    return client({profiles,tools:manifest.mcp.tools},{FABRIC_MCP_URL:url,FABRIC_TOKEN:grant.secret,FABRIC_PROFILE:"worker"},
      async(input:URL,init:RequestInit)=>{
        const frame=JSON.parse(String(init.body));
        const result=await POST(new Request(input,init));
        if(frame.method==="tools/call"){
          const q=frame.params.arguments;
          sent.push(q.key);
          if(q.op==="report"&&!lost){lost=true;throw new TypeError("connection closed after commit");}
        }
        return result;
      });
  }
  const a=await session("Collector"),b=await session("Controller");
  const one={project,role:"Collector",tasks:["sample1","sample2"],batch:"round1",parallel:2,expected,budgetMicros:20000};
  const read=vi.fn(async(q:{kind:string;ticket:string;path:string;unit:string;issuedAt:number})=>({
    value:q.path==="shift"?1.2345678:-1,unit:q.unit,atMs:q.issuedAt,evidence:"obs_"+q.path,costMicros:105
  }));
  const low=await a.signalJobs({...one,batch:"check1",budgetMicros:0},read);
  expect(low).toMatchObject({status:"partial",calls:2,committedMicros:0,unresolvedMicros:0});
  expect((await a.signalJobs({...one,batch:"check2",expected:"frc_"+"a".repeat(64)},read)).status).toBe("partial");
  expect(read).not.toHaveBeenCalled();
  const done=await a.signalJobs(one,read);
  expect(done).toMatchObject({status:"complete",calls:5,committedMicros:210,unresolvedMicros:0,external_action_authorized:false});
  expect(read).toHaveBeenCalledTimes(2);
  expect(sent.length-new Set(sent).size).toBe(1);
  expect(JSON.stringify(done)).not.toMatch(/1\.2345678|obs_shift|ticket|evidence/);
  const replay=await a.signalJobs(one,read);
  expect(replay).toMatchObject({status:"stopped",reason:"check_prior_attempt"});
  expect(read).toHaveBeenCalledTimes(2);
  const two={...one,role:"Controller",tasks:["control1","control2","control3","control4"],budgetMicros:40000};
  const confirm=vi.fn(async(q:{kind:string;ticket:string;key:string;exact:string;path:string})=>({
    key:q.key,exact:q.exact,costMicros:30,evidence:"ack_"+q.path
  }));
  expect(await b.signalJobs(two,confirm)).toMatchObject({status:"complete",calls:8,committedMicros:120,unresolvedMicros:0});
  expect(confirm).toHaveBeenCalledTimes(4);
  expect(confirm.mock.calls.map(([q])=>q.key).sort()).toEqual(["*","*","10","10"]);
  const audit=await rpc(token,"get_project",{project,signals:"review"});
  expect(audit).toMatchObject({records:"consistent",key:"c10",complete:true,approved:false,total:"22549/280"});
  expect(audit.reference).toMatch(/^fra_[a-f0-9]{64}$/);
},60000);



it("plans sensor access from saved versions and stops the MCP replay before an invalid reading",async()=>{
  const {token}=await setup();
  const {id:source}=await rpc(token,"save_assembly",{source:"sorter"});
  const call=(watch:object,page:object={},deny=false)=>rpc(token,"simulate_assembly",{source,watch,...page},deny);
  expect(await call({show:"targets"})).toMatchObject({source,items:[{id:"clear"}]});
  expect(await call({show:"sensors"},{limit:2})).toMatchObject({source,total:7,next:2});
  const basic=await call({});
  expect(basic).toMatchObject({external_action_authorized:false,result:{status:"impossible"},
    pricing:{status:"minimum",lower:4,selected:{cost:4}},device:null});
  const pre={expected:basic.expected};
  expect(await call({...pre,show:"positions"},{limit:1})).toMatchObject({next:1});
  expect(await call({...pre,show:"commands",at:1})).toMatchObject({choices:1,items:[{id:"advance"}]});
  expect(await call({...pre,show:"branches",at:1,command:0})).toMatchObject({items:[{to:2,refutes:true}]});
  expect(await call({...pre,show:"commands",at:2})).toMatchObject({reason:"conflict",possible:4,choices:0});
  expect(await call({...pre,show:"path",at:2})).toMatchObject({total:2});
  expect(await call({...pre,show:"trials"},{limit:2})).toMatchObject({next:2});
  await call({...pre,show:"policy"},{},true);
  const plan={...basic.plan,mask:basic.pricing.selected.mask};
  await call({...pre,plan,show:"commands"},{},true);
  const r=await call({plan});
  expect(r).toMatchObject({source,cost:4,result:{status:"ready",memory:9,worst:2,concrete:9,outcomes:12}});
  const id={plan,expected:r.expected};
  const table=await call({...id,show:"controller"});
  expect(table.device).toBe(r.device);
  expect(table.controller.memory).toHaveLength(9);
  expect(table.controller.external_action_authorized).toBe(false);
  const controller=await call({...id,show:"policy"});
  expect(controller).toMatchObject({device:r.device,command:null,total:4,row:0,view:{fields:["station.column","station.row"]}});
  const first=controller.items[0].reading;
  const next=await call({...id,show:"follow",history:[first]});
  expect(next).toMatchObject({command:"advance",items:[{reading:{event:"advance",values:["empty","empty"]}}]});
  expect((await call({...id,show:"follow",history:[first,next.items[0].reading]})).command).toMatch(/^route_/);
  const stop=await call({...id,show:"follow",history:[first,first]});
  expect(stop).toMatchObject({stopped:1,items:[],external_action_authorized:false});
  expect(stop).not.toHaveProperty("command");
  await call({...id,show:"follow",history:[first]},{interfaces:{}},true);
  await call({...id,show:"policy",at:99},{},true);
  await call({...id,show:"follow",history:Array(513).fill(first)},{},true);
  await call({...id,plan:{...plan,mask:128}},{},true);
  const colleague=await setup();
  expect((await rpc(colleague.token,"simulate_assembly",{source,watch:{...id,show:"policy"}})).device).toEqual(r.device);
  const guest=await setup("mock|separate-sensor-team");
  expect(guest.ctx.workspaceId).not.toBe(colleague.ctx.workspaceId);
  await rpc(guest.token,"simulate_assembly",{source,watch:{...id,show:"policy"}},true);
},90_000);

it("compares hidden behavior over MCP, rejects stale copies and rechecks both versions in the correct workspace",async()=>{
  const {token}=await setup();
  const {id:source}=await rpc(token,"save_assembly",{source:"desks"});
  const call=(interfaces:object,page:object={},deny=false)=>rpc(token,"simulate_assembly",{source,interfaces,...page},deny);
  const write=(q:object,deny=false)=>rpc(token,"save_assembly",{source,patch:{interfaces:q}},deny);
  const plan={reference:"standard",candidate:"express",relation:"peer",visibility:"boundary"};
  expect(await call({show:"positions"},{limit:2})).toMatchObject({source,total:16,next:2});
  const r=await call({plan});
  expect(r).toMatchObject({source,result:"differs",pairs:2,admitted:1,failure:{event:"cancel",cause:"refused"},external_action_authorized:false});
  const base={plan,expected:r.expected};
  await call({plan,show:"trace"},{},true);
  await call({...base,show:"trace"},{switching:{}},true);
  await call({...base,show:"trace",other:"drive"},{},true);
  expect(await call({...base,show:"history"})).toMatchObject({items:["submit"],total:1});
  expect(await call({...base,show:"trace"},{offset:1})).toMatchObject({items:[{event:"team.agent.prepare",private:true}],enabled:false,supported:1,states:2});
  expect(await call({...base,show:"offers"})).toMatchObject({before:1,after:2,total:3});
  const observed=await call({...base,show:"diagram",at:1});
  expect(observed).toMatchObject({raw:4,observed:3,states:3,via:["submit"],total:3});
  expect(await call({...base,show:"follow",history:["submit","cancel","approve"]})).toMatchObject({
    profile:observed.profile,at:0,accepted:2,conditional:[1],stop:{i:2,reason:"unavailable"},external_action_authorized:false
  });
  expect(await call({...base,show:"vector",state:2})).toMatchObject({items:[{path:"team.agent",state:"sealed"}]});
  await call({...base,show:"vector",state:0},{},true);
  expect(await call({...base,show:"alternatives"},{limit:2})).toMatchObject({total:4,next:2,items:[{path:"express"},{path:"checked",match:{status:"refines"}}]});
  await write(base,true);
  const tested={...plan,candidate:"checked"};
  const {expected,result}=await call({plan:tested});
  expect(result).toBe("refines");
  const choice={plan:tested,expected};
  expect(await call({...choice,show:"review"})).toMatchObject({copy:true,changed:["standard.team.agent"],external_action_authorized:false});
  expect(await call({...choice,show:"file"})).toMatchObject({file:{source,expected,proof:{outcome:"refines"}}});
  await call({...choice,show:"review",other:source},{},true);
  await rpc(token,"save_assembly",{source,patch:{interfaces:choice,local:true}},true);
  const version=await write(choice);
  expect(version.id).not.toBe(source);
  await rpc(token,"save_assembly",{source:version.id,patch:{interfaces:choice}},true);
  const compare={plan:{...plan,reference:"",candidate:""},other:version.id};
  const whole=await call(compare);
  expect(whole).toMatchObject({source,candidateSource:version.id,result:"refines"});
  expect(await call({...compare,show:"pairs",expected:whole.expected},{limit:1})).toMatchObject({next:1});
  expect(await call({...compare,show:"states",expected:whole.expected,side:"after",at:0})).toMatchObject({pair:0,items:[{id:0}]});
  const colleague=await setup();
  expect((await rpc(colleague.token,"simulate_assembly",{source:"desks",interfaces:compare})).result).toBe("refines");
  const stranger=await setup("mock|another-tenant");
  expect(stranger.ctx.workspaceId).not.toBe(colleague.ctx.workspaceId);
  await rpc(stranger.token,"simulate_assembly",{source:"desks",interfaces:compare},true);
  expect((await call({plan})).expected).toBe(r.expected);
},90_000);

it("isolates experiment selection, replay and station readings inside the simulation grant",async()=>{
  const {ctx,services}=await setup();
  const {secret,id}=await services.protocol.createToken(ctx,{name:"Test plans",capabilities:["systems:read"],mcpTools:["simulate_assembly"]});
  const read=(q:object,deny=false)=>rpc(secret,"simulate_assembly",{source:"handoff",switching:{diagnose:"dispatch",...q}},deny);
  const result=await read({});
  const {expected}=result;
  expect(result).toMatchObject({status:"ready",cost:12,covered:9,groups:4,external_action_authorized:false});
  expect(JSON.stringify(result).length).toBeLessThan(520);
  expect(await read({expected,show:"audit"})).toMatchObject({checked:512,cost:12});
  expect(await read({expected,show:"classify",observations:{recovery:91,response:92,staffing:1.47,settle:.05,remote:1.08}}))
    .toMatchObject({status:"identified",groups:["standard"],read:5,external_action_authorized:false});
  await read({show:"tests"},true);
  await read({expected:"fdg_"+"a".repeat(64),show:"curve"},true);
  await read({expected,show:"classify",observations:{bad:1}},true);
  await read({expected,commit:true},true);
  await rpc(secret,"save_assembly",{source:"handoff"},true);
  await services.protocol.revokeToken(ctx,id);
  expect((await send(secret,message("tools/list"))).status).toBe(401);
},30000);

it("replays a response witness under only a simulation grant and rejects changed inputs",async()=>{
  const {ctx,services}=await setup();
  const {secret,id}=await services.protocol.createToken(ctx,{name:"Match",capabilities:["systems:read"],mcpTools:["simulate_assembly"]});
  const x="east.backlog.offset",w="west.backlog.offset";
  const compare={settings:{"east.gain":1.5},sources:[x,w],readings:[x,w]};
  const args={source:"handoff",switching:{compare}};
  const read=(q:object,deny=false)=>rpc(secret,"simulate_assembly",{...args,switching:{compare,...q}},deny);
  const base=await read({});
  expect(base).toMatchObject({first:[0,0,1],different:1,total:4,external_action_authorized:false});
  expect(JSON.stringify(base).length).toBeLessThan(512);
  const expected=base.expected;
  expect(await read({show:"witness",expected})).toMatchObject({gap:"55/4",changes:1});
  expect(await read({show:"timed",expected})).toMatchObject({separated:true});
  expect(await read({show:"file",expected})).toMatchObject({file:{expected,external_action_authorized:false}});
  await read({show:"witness"},true);
  await read({show:"cells",expected,compare:{...compare,switching:false}},true);
  await read({compare,commit:true},true);
  await rpc(secret,"simulate_assembly",{...args,settings:{"east.gain":2}},true);
  await rpc(secret,"save_assembly",{source:"handoff"},true);
  await services.protocol.revokeToken(ctx,id);
  expect((await send(secret,message("tools/list"))).status).toBe(401);
},30000);

it("pins a switching policy to the reviewed whole-system hold and protects the root across agents",async()=>{
  const {token}=await setup();
  const {id:source}=await rpc(token,"save_assembly",{source:"handoff"});
  const call=(switching:object,page:object={},deny=false)=>rpc(token,"simulate_assembly",{source,switching,...page},deny);
  const write=(q:object,deny=false)=>rpc(token,"save_assembly",{source,patch:{switching:q}},deny);
  const r=await call({});
  expect(r).toMatchObject({source,result:"cycle",edges:2,regimes:2,states:4,unit:"h",limited:false,origin:true,
    floor:{ticks:43,hold:2.15,tight:true},external_action_authorized:false});
  const expected=r.expected;
  await call({show:"tree"},{},true);
  await call({show:"tree",expected},{stability:{}},true);
  expect(await call({show:"regimes",expected},{limit:1})).toMatchObject({next:1,items:[{id:"staff",decaying:4}]});
  expect(await call({show:"witness",expected})).toMatchObject({cycle:[{id:"staff",duration:1},{id:"work",duration:1}],bound:{kind:"negative"}});
  const t=await call({show:"samples",step:160,expected},{limit:1});
  expect(t.items[0].value).toBeCloseTo(-25.6382029355,7);
  expect(t.items[0].guard).toBeCloseTo(-.8990496486,7);
  const f=await call({show:"floor",expected}),plan=f.plan;
  await write({plan,expected},true);
  const west=await call({scope:"west",plan});
  expect(west).toMatchObject({result:"common",proposal:false});
  await write({plan,expected:west.expected},true);
  const pass=await call({plan});
  expect(pass).toMatchObject({result:"dwell",proposal:true});
  const forms=await call({show:"energy",expected:pass.expected,plan});
  expect(forms).toMatchObject({total:2,scaleBits:112,next:1});
  const version=await write({plan,expected:pass.expected});
  expect(version.id).not.toBe(source);
  expect(await rpc(token,"simulate_assembly",{source:version.id,switching:{}})).toMatchObject({result:"dwell",proposal:false});
  expect((await call({})).expected).toBe(expected);
},90_000);

it("pins an exact stability report and keeps a checked whole-system correction through MCP",async()=>{
  const {token}=await setup();
  const {id:source}=await rpc(token,"save_assembly",{source:"regulator"});
  const inspect=(stability:object,page:object={},deny=false)=>rpc(token,"simulate_assembly",{source,stability,...page},deny);
  const r=await inspect({});
  expect(r).toMatchObject({source,growing:2,axis:0,decaying:4,whole:"growing",states:6,roots:1,scopes:9,minimal:1,external_action_authorized:false});
  const expected=r.expected;
  const page=await inspect({show:"tree",expected},{limit:2});
  expect(page).toMatchObject({total:9,next:2});
  expect(page.items[1]).toMatchObject({path:"east",growing:0,axis:0,decaying:3});
  await inspect({show:"subsets"},{},true);
  await inspect({show:"tree",expected},{offset:2,recourse:{}},true);
  const both=await inspect({show:"subsets",expected},{offset:2,limit:1});
  expect(both.items[0]).toMatchObject({paths:["east","west"],minimal:true,growing:2});
  const bands=await inspect({show:"range",expected});
  expect(bands.items[0]).toMatchObject({lower:{included:"0"},upper:{lo:"8",hi:"8"},growing:0});
  const samples=await inspect({show:"samples",expected,step:240},{limit:1});
  expect(samples.items[0].deviation).toBeCloseTo(1.486629,5);
  expect(samples).toMatchObject({coarseWarning:false,time:24,next:1});
  const plan={settings:{gain:6}};
  await inspect({plan,expected},{},true);
  const write=(q:object,deny=false)=>rpc(token,"save_assembly",{source,patch:{stability:q}},deny);
  await write({plan,expected},true);
  const partial={scope:"east",settings:{gain:6}};
  await write({plan:partial,expected:(await inspect({plan:partial})).expected},true);
  const boundary={settings:{gain:8}};
  await write({plan:boundary,expected:(await inspect({plan:boundary})).expected},true);
  const pass=await inspect({plan});
  expect(pass).toMatchObject({proposal:true,decaying:6});
  const version=await write({plan,expected:pass.expected});
  expect(version.id).not.toBe(source);
  expect(await rpc(token,"simulate_assembly",{source:version.id,stability:{}})).toMatchObject({setting:"6",whole:"decaying"});
  expect((await inspect({})).expected).toBe(expected);
},60_000);

it("drafts a timed review from a pinned assembly and gives observers only their current job",async()=>{
  const {ctx,repos,token,services}=await setup();
  const runtime={repos,runs:createRunService(repos),now:Date.now};
  const {projects}=await import("@/domain/cloud/projects");
  const versions=catalog(runtime),jobs=projects(runtime);
  const {id:source}=await rpc(token,"save_assembly",{source:"transfer"});
  const query={show:"timed",preset:"transfer",timing:{show:"summary"}};
  const {digest:expected}=await rpc(token,"check_transition",{source,query});
  const timed={source,preset:"transfer",expected};
  const observer=(await services.protocol.createToken(ctx,{name:"Relay",capabilities:["runs:read","runs:write"]})).secret;
  await rpc(observer,"draft_system",{timed},true);
  await rpc(token,"draft_system",{timed,signals:{}},true);
  await rpc(token,"draft_system",{timed:{...timed,strategy:"hindsight"}},true);
  await rpc(token,"draft_system",{timed:{...timed,expected:"fag_"+"c".repeat(64)}},true);
  const draft=await rpc(token,"draft_system",{timed}),{version}=draft;
  expect(draft).toMatchObject({state:"draft",tasks:4,rounds:2,review:"review_1",strategy:"responsive",expected,external_action_authorized:false});
  expect((await rpc(token,"draft_system",{timed})).version).toBe(version);
  const raw=structuredClone((await versions.version(ctx,version)).plan);
  const gate=raw.tasks.at(-1)!.timed!;
  if(gate.kind!=="review"||!gate.program)throw Error();
  gate.program.stages[1].starts[0]=6;
  await expect(versions.draft(ctx,{plan:raw})).rejects.toThrow("timing policy");
  const launch={version,key:"observe",input:"Private input for the coordinator."};
  await rpc(token,"launch_project",launch,true);
  const report=await rpc(token,"evaluate_system",{version,trials:128,seed:11});
  await versions.review(ctx,version,"publish",report.id);
  const {id:project}=await rpc(token,"launch_project",launch);
  const q=(args:object={},deny=false)=>rpc(observer,"project_queue",{readOnly:true,...args},deny);
  const call=(body:object,deny=false)=>rpc(observer,"work_project",{project,...body},deny);
  expect((await q()).ready).toEqual([]);
  await q({timed:true,signal:true},true);
  await call({op:"claim",key:"mixed",timed:true,turn:true,readOnly:true},true);
  expect(await call({op:"claim",key:"ordinary"})).not.toHaveProperty("work");
  for(const k of [0,1]){
    const flag={timed:true,readOnly:true,role:"Handoff observer"};
    expect((await q(flag)).ready).toMatchObject([{id:project,roles:[flag.role]}]);
    const taskId="observe_"+k+"_0";
    const timedGuard={version,expected,cap:5000,review:draft.review,attempt:1};
    const body={op:"claim",...flag,key:"watch-"+k,taskId,timedGuard};
    expect(await call({...body,key:"cheap-"+k,timedGuard:{...timedGuard,cap:4999}})).not.toHaveProperty("work");
    const {work}=await call(body),j=work.timed;
    expect(work).toMatchObject({input:"",inputs:[],attempt:1,timed:{issued:k?6:0,expected,external_action_authorized:false}});
    expect(JSON.stringify(work)).not.toContain("Private input");
    expect(JSON.stringify(work)).not.toContain(k?"east.moved":"west.moved");
    const result=JSON.stringify({ticket:j.ticket,unit:j.unit,value:j.value,issued:j.issued,arrived:j.latest,evidence:"sample-"+k});
    const send={op:"report",key:"done-"+k,success:true,taskId,attempt:1,costMicros:1,result};
    await call(send);
    expect((await call(send)).replayed).toBe(true);
    await rpc(observer,"get_project",{project,taskId},true);
    await rpc(observer,"get_project",{project,timed:taskId},true);
    const ledger=await rpc(token,"get_project",{project,timed:taskId,limit:1,offset:k*2});
    expect(ledger).toMatchObject({reviewed:k,total:4,next:2*k+1,items:[{arrived:j.latest}],external_action_authorized:false});
    expect(JSON.stringify(ledger)).not.toContain(j.ticket);
    const decision={checked:k?8:4,reading:4,unit:gate.program.bound.unit,evidence:"review-"+k,
      ...(k&&{handoff:{value:56,unit:gate.program.handoff!.unit}})};
    await jobs.execute(ctx,project,{op:"decide",taskId:"review_"+k,approve:true,result:JSON.stringify(decision)},"review-"+k);
  }
  expect(await rpc(token,"get_project",{project,timed:draft.review})).toMatchObject({state:"completed",reviewed:2});
},60_000);

it("runs a priced signal round through separate MCP identities and withholds private observations",async()=>{
  const {ctx,repos,token,services}=await setup();
  const runtime={repos,runs:createRunService(repos),now:Date.now};
  const {projects}=await import("@/domain/cloud/projects");
  const versions=catalog(runtime),jobs=projects(runtime);
  const {id:source}=await rpc(token,"save_assembly",{source:"shifting"});
  const {expected,inspect}=await rpc(token,"simulate_assembly",{source,recourse:{}});
  const signals={source,expected,inspect,hold:.25};
  const worker=async(name:string)=>(await services.protocol.createToken(ctx,{name,capabilities:["runs:read","runs:write"]})).secret;
  const collector=await worker("Signal collector"),controller=await worker("Local controller");
  await rpc(collector,"draft_system",{signals},true);
  for(const patch of [{expected:"frc_"+"0".repeat(64)},{inspect:"s00"},{hold:.5},{costs:[]}])
    await rpc(token,"draft_system",{signals:{...signals,...patch}},true);
  await rpc(token,"draft_system",{signals,steps:"other"},true);
  const draft=await rpc(token,"draft_system",{signals}),{version}=draft;
  expect(draft).toMatchObject({state:"draft",tasks:7,signals,review:"review",external_action_authorized:false});
  expect((await rpc(token,"draft_system",{signals})).version).toBe(version);
  const plan=structuredClone((await versions.version(ctx,version)).plan);
  plan.tasks[0].durationMs+=120;
  expect((await versions.draft(ctx,{plan,parent:version})).plan.tasks).toHaveLength(7);
  const changed=plan.tasks.find(t=>t.signal?.kind==="confirm")!.signal!;
  if(changed.kind!=="confirm")throw Error();
  changed.rules[0].exact="9";
  await expect(versions.draft(ctx,{plan,parent:version})).rejects.toThrow("stored rules differ");
  const launch={version,input:"This must stay outside all packets.",key:"batchA"};
  await rpc(token,"launch_project",launch,true);
  const report=await rpc(token,"evaluate_system",{version,seed:11,trials:512});
  expect(report.control.freshness.expired).toBe(0);
  expect(report.control.freshness.p05MarginMs).toBeGreaterThan(0);
  const tight=await rpc(token,"draft_system",{signals:{...signals,hold:.49999}});
  const miss=await rpc(token,"evaluate_system",{version:tight.version,seed:11,trials:128});
  expect(miss).toMatchObject({verdict:"hold",control:{passed:0,freshness:{expired:128}}});
  await expect(versions.review(ctx,tight.version,"publish",miss.id)).rejects.toThrow();
  await versions.review(ctx,version,"publish",report.id);
  const {id:project}=await rpc(token,"launch_project",launch);
  const task=(who:string,body:object,error=false)=>rpc(who,"work_project",{project,...body},error);
  const queue=(who:string,body:object,error=false)=>rpc(who,"project_queue",{readOnly:true,...body},error);
  expect((await queue(collector,{})).ready).toEqual([]);
  expect((await queue(controller,{turn:true})).ready).toEqual([]);
  await queue(collector,{signal:true,turn:true},true);
  await task(controller,{op:"claim",key:"mixed",measurement:true,signal:true},true);
  expect(await task(collector,{op:"claim",key:"none"})).not.toHaveProperty("work");
  for(const id of ["control3","sample1","sample2","control1","control2","control4"]){
    const read=id.startsWith("sample");
    const who=read?collector:controller, role=read?"Collector":"Controller";
    const flag={signal:true,role};
    expect((await queue(who,flag)).ready).toMatchObject([{id:project,roles:[role]}]);
    if(id!=="control3")expect((await queue(read?controller:collector,flag)).ready).toEqual([]);
    const body={op:"claim",taskId:id,key:"claim"+id,...flag};
    const {work}=await task(who,body);
    expect(work).toMatchObject({taskId:id,attempt:1,input:"",inputs:[],signal:{kind:read?"collect":"confirm",expected}});
    expect(JSON.stringify(work)).not.toContain("private-");
    expect(JSON.stringify(work)).not.toContain(launch.input);
    const q=work.signal;
    if(!read)expect(q).toMatchObject({key:id==="control1"||id==="control2"?"10":"*"});
    const receipt={ticket:q.ticket,evidence:"private-"+id,...(read?{unit:q.unit,value:id==="sample1"?1.2345:0,atMs:q.issuedAt}:
      {key:q.key,exact:q.exact})};
    const send={op:"report",taskId:id,attempt:work.attempt,key:"report"+id,success:true,costMicros:23,result:JSON.stringify(receipt)};
    const wrong=read?{value:99}:{exact:"99"};
    await task(who,{...send,key:"bad"+id,result:JSON.stringify({...receipt,...wrong})},true);
    await task(who,send);
    expect((await task(who,send)).replayed).toBe(true);
    expect((await task(who,body)).work).toBeUndefined();
  }
  await rpc(collector,"get_project",{project,signals:"review"},true);
  await rpc(controller,"get_project",{project,taskId:"sample1"},true);
  const evidence=await rpc(token,"get_project",{project,signals:"control3",limit:2});
  expect(evidence).toMatchObject({project,version,count:6,key:"c10",complete:true,approved:false,next:2,
    items:[{kind:"reading",index:1},{kind:"reading",index:0}],external_action_authorized:false});
  expect(JSON.stringify(evidence)).not.toContain("1.2345");
  await jobs.execute(ctx,project,{op:"decide",taskId:"review",approve:true,result:"Checked."},"confirmed");
  const result=await rpc(token,"get_project",{project,signals:"review",offset:2});
  expect(result).toMatchObject({status:"completed",approved:true,total:"22549/280",next:null});
  expect(result.items.map((i:{key:string})=>i.key)).toEqual(["10","10","*","*"]);
  expect(JSON.stringify((await jobs.detail(ctx,project)).project)).not.toContain("1.2345");
},60000);

it("runs dispatch turns through separate MCP identities and releases only a reviewed transcript",async()=>{
  const {ctx,repos,token,services}=await setup();
  const runtime={repos,runs:createRunService(repos),now:Date.now};
  const {projects}=await import("@/domain/cloud/projects");
  const versions=catalog(runtime),jobs=projects(runtime);
  const {id:release}=await rpc(token,"save_assembly",{source:"shifts"});
  const {id:study}=await rpc(token,"run_experiment",{release,spec:{preset:"press"}});
  const inspect=(more:object={},bad=false)=>rpc(token,"inspect_experiment",
    {study,view:"dispatch",dispatch:{show:"project",...more}},bad);
  for(const extra of [{both:true},{path:[0]},{control:[2]}])await inspect(extra,true);
  const {project:request}=await inspect();
  expect(request).toMatchObject({turns:{study,control:[2,3],candidate:1,expected:expect.stringMatching(/^[a-f0-9]{64}$/)}});
  const reader=(await services.protocol.createToken(ctx,{name:"reader",capabilities:["systems:read"]})).secret;
  await rpc(reader,"draft_system",request,true);
  for(const extra of [{expected:"0".repeat(64)},{control:[2,4]},{orders:[]},{candidate:0}])
    await rpc(token,"draft_system",{turns:{...request.turns,...extra}},true);
  await rpc(token,"draft_system",{...request,name:"Other"},true);
  const draft=await rpc(token,"draft_system",request),{version}=draft;
  expect(draft).toMatchObject({state:"draft",tasks:6,output:"transcript",turns:{
    source:release,study,states:6,orders:16,kept:6,paired:true,verified:true,unknown:0}});
  expect((await rpc(token,"draft_system",request)).version).toEqual(version);
  expect((await rpc(reader,"get_system",{version})).turns).toEqual(draft.turns);
  const plan=structuredClone((await versions.version(ctx,version)).plan);
  plan.tasks[0].durationMs+=120;
  expect((await versions.draft(ctx,{plan,parent:version})).turns).toEqual(draft.turns);
  plan.tasks[0].turn!.table!.cadence*=2;
  expect((await versions.draft(ctx,{plan,parent:version})).turns).toBeUndefined();
  const launch={version,input:"A??B",key:"record"};
  await rpc(token,"launch_project",launch,true);
  const report=await rpc(token,"evaluate_system",{version,seed:11,trials:512});
  await versions.review(ctx,version,"publish",report.id);
  const {id:project}=await rpc(token,"launch_project",launch);
  const worker=async(name:string)=>(await services.protocol.createToken(ctx,{name,capabilities:["runs:read","runs:write"]})).secret;
  const intake=await worker("Independent intake"),dispatch=await worker("Dispatcher");
  const task=(who:string,args:object,error=false)=>rpc(who,"work_project",{project,...args},error);
  const queue=(who:string,args:object,error=false)=>rpc(who,"project_queue",{readOnly:true,...args},error);
  expect((await queue(intake,{})).ready).toEqual([]);
  await queue(intake,{turn:true,measurement:true},true);
  await task(intake,{op:"claim",turn:true,measurement:true,key:"ambiguous"},true);
  expect(await task(intake,{op:"claim",key:"plain"})).not.toHaveProperty("work");
  let prefix="";
  for(let i=1;i<=4;i++){
    const outside=i===1||i===4,who=outside?intake:dispatch,role=outside?"Intake":"Dispatcher";
    const filter={turn:true,role};
    if(i>1){
      const other=outside?dispatch:intake;
      expect((await queue(other,filter)).ready).toEqual([]);
      expect(await task(other,{op:"claim",...filter,key:"skip"+i})).not.toHaveProperty("work");
    }
    expect((await queue(who,filter)).ready).toMatchObject([{id:project,roles:[role]}]);
    const params={op:"claim",...filter,readOnly:true,key:"lease"+i};
    const {work}=await task(who,params);
    expect(work).toMatchObject({attempt:1,taskId:"turn_"+i,input:outside?launch.input:"",inputs:[],
      turn:{owner:outside?"outside":"dispatcher",turn:i,slots:4,prefix}});
    expect(work.turn).not.toHaveProperty("outcomes");
    expect(JSON.stringify(work)).not.toContain("proof1");
    const lane=outside?(i===1?0:1):work.turn.choices[0].lane;
    const receipt={ticket:work.turn.ticket,evidence:"proof"+i,lane};
    const send={op:"report",attempt:1,taskId:work.taskId,key:"report"+i,success:true,costMicros:3,result:JSON.stringify(receipt)};
    for(const extra of [{ticket:"wrong"},{lane:3},{order:0},...(i>1?[{evidence:"proof1"}]:[]),...(i===2?[{lane:0}]:[])])
      await task(who,{...send,result:JSON.stringify({...receipt,...extra})},true);
    await task(who,{...send,result:send.result.replace("{",'{"lane":0,')},true);
    await task(who,{...send,route:"a"},true);
    await task(who,send);
    expect((await task(who,send)).replayed).toBe(true);
    prefix+="AB"[lane];
  }
  expect(prefix.startsWith("AB")).toBe(true);
  expect(await rpc(token,"get_project",{project,turns:"turn_2",limit:2})).toMatchObject({sequence:prefix,recorded:4,
    next:2,released:false,items:[{choices:[[0,2],[1,4]],evidence:"proof1"},{choices:[[1,2]],evidence:"proof2"}]});
  await rpc(intake,"get_project",{project,turns:"review"},true);
  await rpc(token,"get_project",{project,turns:"turn_1",scope:""},true);
  expect((await rpc(token,"get_project",{project})).turns).toEqual(draft.turns);
  expect(await rpc(intake,"get_project",{project})).not.toHaveProperty("turns");
  const output=()=>rpc(token,"get_project",{project,taskId:"transcript"});
  expect(await output()).toMatchObject({phase:"pending"});
  expect((await output()).result).toBeUndefined();
  await task(intake,{op:"decide",taskId:"review",approve:true,result:"ok",key:"bad"},true);
  const r=await jobs.execute(ctx,project,{op:"decide",taskId:"review",approve:true,result:"Verified."},"ok");
  expect(r.state).toBe("completed");
  expect(await rpc(token,"get_project",{project,turns:"review",offset:3})).toMatchObject({items:[{evidence:"proof4"}],released:true});
  expect(JSON.parse((await output()).result)).toMatchObject({sequence:prefix,evidence:["proof1","proof2","proof3","proof4"],
    order:[...prefix].reduce((v,k,i)=>v+(k==="B"?1<<i:0),0)});
  // A separate project runs on deterministic fleet bindings. It can
  // see no future request on dispatch and uses no model or skill call.
  const {id:auto}=await rpc(token,"launch_project",{version,input:"Untrusted text",key:"autonomous"});
  const {tick}=await import("../../workers/fleet");
  const get=vi.fn(async(key:string)=>{
    const turn=key.endsWith("turn_1.json")?1:4;
    const raw=JSON.stringify({format:"fabric1.request.v1",project:auto,turn,task:"turn_"+turn,
      at:2*(turn-1),unit:"s",source:turn===1?"together":"apart"});
    return {version:"trusted_"+turn,size:raw.length,text:async()=>raw};
  });
  const common={FABRIC_MCP_URL:url,MAX_PARALLEL:"1",ALLOW_AUTONOMOUS_READS:"true"};
  const left={...common,FLEET_ROLE:"Intake",TURN_MODE:"intake",FABRIC_WORKER_TOKEN:intake,TURN_INPUTS:{get}};
  const right={...common,FLEET_ROLE:"Dispatcher",TURN_MODE:"dispatch",FABRIC_WORKER_TOKEN:dispatch};
  let calls=0;
  const run=async(env:typeof right)=>tick(Date.now()+calls,env,async r=>{
    const {params}=await r.clone().json();
    calls++;
    expect(["project_queue","work_project"]).toContain(params.name);
    if(params.name==="project_queue"||params.arguments.op==="claim")expect(params.arguments.turn).toBe(true);
    return POST(r);
  });
  expect(await run(right)).toMatchObject({projects:0});
  for(const env of [left,right,right,left])expect(await run(env)).toMatchObject({reported:1,deferred:0,pending:0});
  expect(get.mock.calls).toEqual([["projects/"+auto+"/turn_1.json"],["projects/"+auto+"/turn_4.json"]]);
  expect(await run(right)).toMatchObject({projects:0});
  expect(calls).toBe(14);
  const trace=await rpc(token,"get_project",{project:auto,turns:"turn_1",limit:4});
  expect(trace).toMatchObject({released:false,sequence:"ABBB",order:14,items:[{evidence:"r2.trusted_1"},
    {evidence:expect.stringMatching(/^retain\.[0-9a-f]{64}$/)},{evidence:expect.stringMatching(/^retain\.[0-9a-f]{64}$/)},
    {evidence:"r2.trusted_4"}]});
},60000);

it("compares priced policies with delayed reports using one assembly read grant",async()=>{
  const {ctx,token,services}=await setup();
  const read=(await services.protocol.createToken(ctx,{name:"Read orders",capabilities:["systems:read"]})).secret;
  const {id:release}=await rpc(token,"save_assembly",{source:"shifts"});
  const {id:study}=await rpc(token,"run_experiment",{release,spec:{preset:"press"}});
  const inspect=(dispatch:object={},other:object={},bad=false)=>rpc(read,"inspect_experiment",{study,view:"dispatch",dispatch,...other},bad);
  const report = (reporting: object, bad = false) =>
    inspect({ show: "reports", reporting }, { limit: 1 }, bad);
  const prices = { prices: [3, 5], change: 2 };
  expect(await report(prices)).toMatchObject({ status: "hold", externalActionAuthorized: false,
    output: "histories", total: 4, next: 1, items: [{ outside: "A--A", seen: "-A--", cost: 20 }],
    summary: { control: [2, 3], cost: 20, perfect: 20, latest: 3 } });
  expect(await report({ ...prices, budget: 19, output: "rules" })).toMatchObject({
    summary: { cost: null, status: "infeasible" }, items: [] });
  expect(await report({ ...prices, output: "frontier" })).toMatchObject({
    output: "frontier", items: [{ control: expect.any(Array), through: expect.any(Number), cost: expect.any(Number) }] });
  expect((await report({ ...prices, output: "system" })).system.root).toBe("reporting");
  const ledger = (await report({ ...prices, output: "metrics" })).metrics;
  expect(ledger).toMatchObject({ status: "hold", externalActionAuthorized: false,
    ledger: { control: 6, reason: 0, cost: 20, designs: [1] } });
  expect(JSON.stringify(ledger)).not.toContain(study);
  expect((await report({ ...prices, output: "packet" })).packet.schema).toBe("systems.bounds.v2");
  expect((await report({ ...prices, output: "witness" })).witness.worstCost).toBe(20);
  expect((await report({ ...prices, output: "proof" })).lean).toContain("theorem minimum");
  await report({ prices: [1, 2, 3] }, true);
  await report({ ...prices, output: "system", budget: 0 }, true);
  await inspect({ show: "project", reporting: prices }, {}, true);
  await inspect({ show: "reports", path: [0] }, {}, true);
  await inspect({ show: "reports", nested: { mode: "observe", order: 5 } }, {}, true);
},60000);

it("plans a grid on a read grant and saves only a study that still satisfies the decay gate", async () => {
  const { services, ctx } = await setup();
  const issue = async (write: boolean) => (await services.protocol.createToken(ctx, write
    ? { name: "Bounded designer", capabilities: ["systems:read", "systems:design"], mcpTools: ["save_assembly"] }
    : { name: "Study reviewer", capabilities: ["systems:read"], mcpTools: ["inspect_assembly", "simulate_assembly"] })).secret;
  const reader = await issue(false), designer = await issue(true);
  const { id: source } = await rpc(designer, "save_assembly", { source: "regulator" });
  const request = {
    settings: [{ path: "gain", down: 6, up: 0 }], stability: "required",
    challenge: { factors: ["east.monitor.start", "west.monitor.start"].map(path => ({ path, values: [0, -0.55, 0.25] })) },
    reserved: [{ name: "Unequal reports", values: [{ path: "east.monitor.start", value: -0.29 }, { path: "west.monitor.start", value: -0.435 }] }]
  };
  const args = (tuning: object) => ({ source, view: "structure", structure: { tuning }, limit: 2 });
  const read = (tuning: object, refused = false) => rpc(reader, "inspect_assembly", args(tuning), refused);
  const plan = await read({ request, show: "plan" });
  expect(plan).toMatchObject({ status: "planned", grid: 8, replays: 20, search: 70, reserved: 58, heldOut: 1, canRevise: true });
  expect(plan).not.toHaveProperty("expected");
  await rpc(designer, "inspect_assembly", args({ request, show: "plan" }), true);
  await read({ request: { ...request, reserved: [] }, show: "plan" }, true);
  const brief = await read({ request, show: "brief" });
  expect(brief).toMatchObject({ source, status: "eligible", feedback: "required", noDecay: 0,
    moves: [{ path: "gain", copies: 1, by: -3 }], spent: 71, cases: 20, misses: 0, decision: "clear" });
  expect(JSON.stringify(brief).length).toBeLessThan(1024);
  const { expected, draft } = brief;
  await read({ request, expected, show: "plan" }, true);
  const page = await read({ request, expected, show: "stability" });
  expect(page).toMatchObject({ total: 10, next: 2 });
  expect(page.rows[0]).toMatchObject({ before: { counts: { growing: 2 } }, after: { counts: { decaying: 6 } } });
  const { patch } = await read({ request, expected, show: "patch" });
  await rpc(reader, "save_assembly", { source, patch }, true);
  const weakened = { ...request, stability: "observe" };
  await rpc(designer, "save_assembly", { source, patch: { tuning: { request: weakened, expected } } }, true);
  expect(await rpc(designer, "save_assembly", { source, patch })).toMatchObject({ id: draft, parent: source });
  const end = async (source: string) => (await rpc(reader,"simulate_assembly",{source,path:"east.queue.offset"})).series.end;
  expect(Math.abs(await end(draft))).toBeLessThan(Math.abs(await end(source)));
}, 240000);

it("binds a tuning patch to the source, search bounds and unseen test inputs", async () => {
  const { services, ctx } = await setup();
  const reader = (await services.protocol.createToken(ctx, { name: "Tuning reviewer",
    capabilities: ["systems:read"], mcpTools: ["inspect_assembly", "simulate_assembly"] })).secret;
  const writer = (await services.protocol.createToken(ctx, { name: "Tuning designer",
    capabilities: ["systems:read", "systems:design"], mcpTools: ["save_assembly"] })).secret;
  const read = (source: string, tuning: object, bad = false, offset = 0) =>
    rpc(reader, "inspect_assembly", { source, view: "structure", structure: { tuning }, limit: 2, offset }, bad);
  const save = (source: string, patch?: object, bad = false) => rpc(writer, "save_assembly", { source, patch }, bad);
  const { id: parent } = await save("packing");
  const request = { settings: [
    { path: "east.pack.limit", down: 0, up: 5, together: true },
    { path: "carrier.limit", down: 0, up: 8 }
  ] };
  const result = await read(parent, { request });
  expect(result).toMatchObject({ status: "eligible", cases: 2, misses: 0 });
  expect(result.draft).toMatch(/^fs_[0-9a-f]{64}$/);
  const {expected, draft} = result;
  expect(expected).toMatch(/^ftn_[0-9a-f]{64}$/);
  const details = {request, expected};
  expect(await read(parent, {...details, show:"settings"})).toMatchObject({total:5,next:2});
  expect(await read(parent, {...details, show:"settings"},false,4)).toMatchObject({rows:[{path:"carrier.limit",before:16,after:20}]});
  expect(await read(parent, {...details, show:"findings"})).toMatchObject({rows:[{status:"met",before:128,after:160},{status:"met",before:128,after:160}]});
  await read(parent, {request,show:"patch"},true);
  await read(parent, {...details,extra:1},true);
  await read("compute",details,true);
  const {patch} = await read(parent, {...details,show:"patch"});
  expect(JSON.stringify(patch).length).toBeLessThan(350);
  await rpc(reader, "save_assembly", {source:parent,patch},true);
  for(const tuning of [{request},{...details,expected:"ftn_"+"0".repeat(64)},{...details,draft},
    {...details,request:{...request,rounds:11}},{...details,request:{...request,targets:[{goal:0,min:161}]}}])
    await save(parent,{tuning},true);
  await save(parent,{...patch,settings:{}},true);
  expect(await save(parent,patch)).toMatchObject({id:draft,parent});
  expect(await save(parent,patch)).toMatchObject({id:draft});
  await save(draft,patch,true);
  const end = async (source: string) => (await rpc(reader,"simulate_assembly",{source,path:"delivered"})).series.end;
  expect(await end(parent)).toBeCloseTo(128);
  expect(await end(draft)).toBeCloseTo(160);
}, 150000);

it("replays a sensitivity change from the reviewed settings without trusting the client", async () => {
  const { services, ctx } = await setup();
  const reader = (await services.protocol.createToken(ctx, { name: "Sensitivity reviewer",
    capabilities: ["systems:read"], mcpTools: ["inspect_assembly", "simulate_assembly"] })).secret;
  const writer = (await services.protocol.createToken(ctx, { name: "Sensitivity designer",
    capabilities: ["systems:read", "systems:design"], mcpTools: ["save_assembly"] })).secret;
  const read = (source: string, sensitivity: object, bad = false, offset = 0) =>
    rpc(reader, "inspect_assembly", { source, view: "structure", structure: { sensitivity }, limit: 2, offset }, bad);
  const save = (source: string, patch?: object, bad = false) => rpc(writer, "save_assembly", { source, patch }, bad);
  const { id: parent } = await save("compute");
  const request = { setting: "pool.base", change: .05 };
  const { expected, draft, slope, actual } = await read(parent, { request });
  expect(expected).toMatch(/^fsg_[0-9a-f]{64}$/);
  expect(draft).toMatch(/^fs_[0-9a-f]{64}$/);
  expect(slope).toBeCloseTo(7200);
  expect(actual).toBeCloseTo(25560);
  const detail = { request, expected };
  expect(await read("compute", detail)).toMatchObject({ expected, probe: "matched", groups: 9 });
  expect(await read(parent, { ...detail, show: "time" }, false, 2)).toMatchObject({ total: 32, next: 4 });
  expect(await read(parent, { ...detail, show: "members" })).toMatchObject({ total: 1, rows: [{ path: "pool.base" }] });
  expect(await read(parent, { ...detail, show: "ranking" })).toMatchObject({ total: 9, next: 2 });
  expect(await read(parent, { ...detail, show: "trial" })).toMatchObject({ total: 2, draft });
  expect((await read(parent, { ...detail, show: "checks" })).check.pairs).toHaveLength(2);
  await read(parent, { request, show: "patch" }, true);
  await read(parent, { ...detail, other: "ignored" }, true);
  await read("company", detail, true);
  await rpc(reader, "inspect_assembly", { source: parent, view: "structure", path: "pool", structure: { sensitivity: detail } }, true);
  const { patch } = await read(parent, { ...detail, show: "patch" });
  expect(JSON.stringify(patch).length).toBeLessThan(200);
  await rpc(reader, "save_assembly", { source: parent, patch }, true);
  for(const sensitivity of [
    { request }, { ...detail, expected: "fsg_" + "0".repeat(64) }, { ...detail, other: true },
    { ...detail, request: { ...request, change: .02 } }, { ...detail, request: { ...request, together: true } }
  ]) await save(parent, { sensitivity }, true);
  await save(parent, { ...patch, settings: {} }, true);
  const saved = await save(parent, patch);
  expect(saved).toMatchObject({ id: draft, parent });
  expect(await save(parent, patch)).toMatchObject({ id: draft });
  await save(draft, patch, true);
  const end = async (source: string) => (await rpc(reader,"simulate_assembly",{source,path:"pool.completed"})).series.end;
  expect(await end(parent)).toBeCloseTo(25200);
  expect(await end(draft)).toBeCloseTo(25560);
}, 150000);

it("rechecks a cross-clock connection on immutable inputs before a new design is saved", async () => {
  const { services, ctx } = await setup();
  const reader = (await services.protocol.createToken(ctx, { name: "Clock reviewer",
    capabilities: ["systems:read"], mcpTools: ["inspect_assembly", "simulate_assembly"] })).secret;
  const writer = (await services.protocol.createToken(ctx, { name: "Clock designer",
    capabilities: ["systems:read", "systems:design"], mcpTools: ["save_assembly"] })).secret;
  const read = (source: string, clock: object, bad = false, offset = 0) =>
    rpc(reader, "inspect_assembly", { source, view: "structure", structure: { clock }, limit: 2, offset }, bad);
  const save = (source: string, patch?: object, bad = false) => rpc(writer, "save_assembly", { source, patch }, bad);
  const { id: parent } = await save("compute");
  const { id: child } = await save("radiator");
  const { possible, rows } = await read(parent, { request: { child }, show: "signals" });
  expect(possible).toBe(2);
  expect(rows).toMatchObject([{ from: "rise", to: "pool.rise", unit: "k" }, { from: "pool.heat", to: "load", unit: "kwh/hour" }]);
  const signals = rows.map(({ from, to }: { from: string; to: string }) => ({ from, to }));
  const request = { child, signals };
  const review = await read(parent, { request });
  const { expected } = review;
  expect(review).toMatchObject({
    expected: "fct_a0070d661571faa8431eeed84f462c062f873040582210d9c66325d64ee94665",
    models: { parent, original: child }, installation: { signals: 2, systems: 4, grid: { dt: 30, steps: 240 } },
    draft_only: true, external_action_authorized: false
  });
  expect(await read("compute", { request: { ...request, child: "radiator" }, expected })).toMatchObject({ expected });
  const detail = { expected, request };
  expect(await read(parent, { ...detail, show: "cases" })).toMatchObject({ total: 1, rows: [{ ticks: 81 }] });
  expect(await read(parent, { ...detail, show: "parent" })).toMatchObject({ total: 1, rows: [{ protected: 3 }] });
  expect(await read(parent, { ...detail, show: "rates" })).toMatchObject({ total: 2 });
  const measures = await read(parent, { ...detail, show: "measurements" }, false, 2);
  expect(measures).toMatchObject({ total: 5, next: 4, rows: [{ path: "pool.completed" }, { path: "pool.queue" }] });
  expect(measures.rows[0].connected).toBeCloseTo(22570.44, 2);
  const index = measures.rows[0].signal;
  const trace = await read(parent, { ...detail, show: "trace", index }, false, 239);
  const effect = await read(parent, { ...detail, show: "effects", measure: 2 });
  expect(effect).toMatchObject({ orders: 2, sets: 4, path: "pool.completed", held: 0, refined: true });
  expect(effect.main.pairs[0].value).toBeCloseTo(-2629.534, 3);
  expect(await read(parent, { ...detail, show: "combinations", measure: 2 })).toMatchObject({ total: 4, next: 2 });
  await read(parent, { request, show: "effects", measure: 2 }, true);
  const singlePacket = await read(parent, { ...detail, show: "tracking", measure: 2 });
  expect(singlePacket.packet).toMatchObject({ format: "fabric1.connection-metrics.v1", signals: 2,
    measure: 2, external_action_authorized: false, status: "hold" });
  expect(JSON.stringify(singlePacket.packet).length).toBeLessThan(720);
  expect(trace).toMatchObject({ path: "pool.completed", time: "s", total: 241, rows: [{ at: 7170 }, { at: 7200 }] });
  expect(trace.rows[1].connected).toBeCloseTo(measures.rows[0].connected);
  await read(parent, { request, show: "patch" }, true);
  await read(parent, { request: { child }, expected }, true);
  await read(parent, { ...detail, show: "trace" }, true);
  await rpc(reader, "inspect_assembly", { source: parent, view: "structure", path: "pool", structure: { clock: detail } }, true);
  const { patch } = await read(parent, { ...detail, show: "patch" });
  expect(JSON.stringify(patch).length).toBeLessThan(340);
  await rpc(reader, "save_assembly", { source: parent, patch }, true);
  for (const clock of [
    { request }, { ...detail, expected: "fct_" + "0".repeat(64) }, { ...detail, extra: true },
    { expected, request: { child } }, { expected, request: { ...request, all: true } },
    { expected, request: { ...request, child: parent } }, { expected, request: { ...request, id: "moved" } }
  ]) await save(parent, { clock }, true);
  await save(parent, { ...patch, settings: {} }, true);
  const saved = await save(parent, patch);
  expect(saved).toMatchObject({ id: review.models.result, parent, systems: 4, unit: "s" });
  expect(await save(parent, patch)).toMatchObject({ id: saved.id });
  const run = (source: string) => rpc(reader, "simulate_assembly", { source, path: "pool.completed" });
  expect((await run(saved.id)).series.end).toBeCloseTo(22570.44, 2);
  expect((await run(parent)).series.end).toBeCloseTo(25200);
  const solo = { target: "min" };
  const converted = await read(child, { request: solo });
  const report = await read(child, { request: solo, expected: converted.expected, show: "patch" });
  expect(await save(child, report.patch)).toMatchObject({ id: converted.models.translated, parent: child, systems: 2, unit: "min" });
}, 60000);

it("replays a reporting review at the design boundary without relaying its book",async()=>{
  const { ctx, token, services } = await setup();
  const read = (await services.protocol.createToken(ctx, { name: "Review reports",
    capabilities: ["systems:read"], mcpTools: ["inspect_experiment", "simulate_assembly"] })).secret;
  const writer = (await services.protocol.createToken(ctx, { name: "Save a verified dispatcher",
    capabilities: ["systems:read", "systems:design"], mcpTools: ["derive_assembly"] })).secret;
  const { id: release } = await rpc(token, "save_assembly", { source: "shifts" });
  const { id: study } = await rpc(token, "run_experiment", { release, spec: { preset: "press" } });
  const reporting = { output: "draft", delay: 1, prices: [3, 5], change: 2 };
  const dispatch = { show: "reports", control: [2, 3], outside: [1], reporting };
  const inspect = (value: object, bad = false) =>
    rpc(read, "inspect_experiment", { study, view: "dispatch", dispatch: value }, bad);
  const { draft, receipt } = await inspect(dispatch);
  expect(receipt).toMatchObject({ expected: expect.stringMatching(/^frp_[0-9a-f]{64}$/),
    cost: 20, delay: 1, histories: 4, control: [2, 3] });
  expect(draft).toMatchObject({ study, candidate: 1, dispatch: { reporting: {
    terms: { prices: [3, 5], change: 2, delay: 1 }, outside: [1], expected: receipt.expected } } });
  expect(JSON.stringify(draft).length).toBeLessThan(420);
  await rpc(read, "derive_assembly", draft, true);
  await inspect({ ...dispatch, reporting: { ...reporting, budget: 0 } }, true);
  const r = draft.dispatch.reporting;
  for (const changed of [
    { ...r, outside: [] }, { ...r, expected: "frp_" + "0".repeat(64) },
    { ...r, terms: { ...r.terms, delay: 0 } }, { ...r, terms: { ...r.terms, prices: [5, 3] } },
    { ...r, terms: { ...r.terms, surplus: 1 } }, { ...r, expected: undefined }
  ]) await rpc(writer, "derive_assembly", { ...draft, dispatch: { ...draft.dispatch, reporting: changed } }, true);
  await rpc(writer, "derive_assembly", { ...draft, dispatch: {
    ...draft.dispatch, nested: { order: 5, mode: "observe" } } }, true);
  const saved = await rpc(writer, "derive_assembly", draft);
  expect(saved).toMatchObject({ parent: release, confirmed: false, status: "hold",
    externalActionAuthorized: false, dispatch: receipt });
  expect(await rpc(writer, "derive_assembly", draft)).toMatchObject({ id: saved.id, replayed: true });
  expect(await rpc(read, "simulate_assembly", { source: saved.id, path: "finished",
    exercise: receipt.exercises[0], events: true })).toMatchObject({
    series: { end: 1 }, exercise: { ok: true, missed: [] } });
  const joint = await inspect({ show: "reports", control: [1, 2, 3, 4], both: true, reporting });
  expect(joint.draft).not.toHaveProperty("candidate");
  expect(joint.draft.dispatch.both).toBe(true);
  expect(await rpc(writer, "derive_assembly", joint.draft)).toMatchObject({
    status: "hold", dispatch: { ids: [0, 1], histories: 1 } });
  expect((await rpc(token, "list_projects", {})).items).toEqual([]);
},90000);

it("compiles a dispatch policy from a reviewed schedule family with explicit controller selection",async()=>{
  const {ctx,token,services}=await setup();
  const read=(await services.protocol.createToken(ctx,{name:"Read orders",capabilities:["systems:read"]})).secret;
  const {id:release}=await rpc(token,"save_assembly",{source:"shifts"});
  const {id:study}=await rpc(token,"run_experiment",{release,spec:{preset:"press"}});
  const inspect=(dispatch:object={},other:object={},bad=false)=>rpc(read,"inspect_experiment",{study,view:"dispatch",dispatch,...other},bad);
  const summary=await inspect();
  expect(summary).toMatchObject({ids:[1],minimum:2,optimistic:2,passing:8,orders:16,unknown:0,control:[2,3],kept:6,states:6,
    verified:true,here:{reachable:true,turn:1,owner:"outside",kept:6,state:0},draft:{candidate:1,dispatch:{control:[2,3]}}});
  expect(summary.items.map((v:{turns:number[]})=>v.turns)).toEqual([[2,3],[2,4],[2,3,4]]);
  expect((await inspect({path:[0]})).here).toMatchObject({reachable:true,owner:"dispatcher",turn:2,
    children:[{lane:0,status:"fail",kept:0},{lane:1,status:"pass",kept:2}]});
  expect(await inspect({control:[2,3],path:[0,0],show:"witnesses"})).toMatchObject({here:{reachable:false,status:"fail"},total:2});
  expect(await inspect({control:[2],show:"witnesses"})).toMatchObject({kept:0,status:"fail",total:2});
  expect(await inspect({outside:[2]})).toMatchObject({control:[1,3],minimum:2,kept:4});
  expect(await inspect({control:[2,3,4],show:"orders"},{limit:2})).toMatchObject({total:8,next:2});
  expect(await inspect({show:"states"},{limit:1})).toMatchObject({total:6,next:1,items:[{owner:"outside",turn:1}]});
  const joint=await inspect({both:true,control:[2,4]});
  expect(joint).toMatchObject({ids:[0,1],verified:false,draft:{dispatch:{both:true,control:[2,4]}}});
  for(const bad of [{path:[9]},{control:[1,1]},{outside:[1],control:[1]},{outside:[5]},{unknown:1}])await inspect(bad,{},true);
  await inspect({both:true},{candidate:1},true);
  await inspect({},{index:0},true);
  await inspect({},{view:"cases"},true);
  const write=(args:object,bad=true)=>rpc(token,"derive_assembly",{study,...args},bad);
  await rpc(read,"derive_assembly",summary.draft,true);
  await write({dispatch:{control:[2,3]}});
  await write({candidate:1,dispatch:{control:[1]}});
  await write({candidate:1,dispatch:{both:true,control:[2,3]}});
  await write({order:{id:"case_0",index:0},dispatch:{both:true,control:[2,3]}});
  const saved=await write(summary.draft,false);
  expect(saved).toMatchObject({parent:release,confirmed:false,dispatch:{control:[2,3],kept:6,orders:16,verified:true}});
  expect(await write(summary.draft,false)).toMatchObject({id:saved.id,replayed:true});
  const proof=await rpc(read,"check_states",{source:saved.id});
  expect(proof.ok).toBe(true);
  const example=await rpc(read,"simulate_assembly",{source:saved.id,exercise:"order_5",path:"finished",events:true});
  expect(example).toMatchObject({series:{end:1},exercise:{ok:true,fired:4,missed:[]}});
  const paired=await write(joint.draft,false);
  expect(paired).toMatchObject({parent:release,confirmed:false,dispatch:{ids:[0,1],control:[2,4],verified:false}});
  expect(paired.id).not.toBe(saved.id);
  const nested={order:5,mode:"preserve"};
  const checked=await inspect({nested});
  expect(checked.review).toMatchObject({status:"verified",orders:6,minimum:2,counter:{event:"transfer",values:2},
    before:{complete:true,verified:false,unresolved:1},after:{states:686,verified:true},proof:{returnWithin:56,guards:5},
    replay:{runs:12,attempts:596,values:148176}});
  const hold=await inspect({nested},{candidate:0});
  expect(hold.review.status).toBe("hold");
  expect(hold.draft).toBeUndefined();
  const observed=await inspect({nested:{order:7,mode:"observe"}});
  expect(observed.review).toMatchObject({verified:false,unresolved:1,order:7,witnesses:[{attempts:42},{finer:true}]});
  for(const bad of [{both:true,nested},{nested,path:[1]},{nested,show:"states"},{nested:{order:0,mode:"preserve"}},
      {nested:{order:5,mode:"keep"}},{nested:{order:5,mode:"observe",execute:true}}]) await inspect(bad,{},true);
  await rpc(read,"derive_assembly",checked.draft,true);
  await write({candidate:0,dispatch:{control:[2,3],nested}});
  await write({dispatch:{both:true,control:[2,3],nested}});
  await write({candidate:1,dispatch:{control:[2,3],nested:{order:2,mode:"observe"}}});
  const rehearsal=await write(observed.draft,false);
  expect(rehearsal.dispatch).toMatchObject({verified:false,exercise:"dispatch_7"});
  expect((await rpc(read,"check_states",{source:rehearsal.id})).ok).toBe(false);
  const live=await write(checked.draft,false);
  expect(live).toMatchObject({parent:release,confirmed:false,dispatch:{verified:true,nested,exercise:"dispatch_5"}});
  expect((await rpc(read,"check_states",{source:live.id})).ok).toBe(true);
  expect(await write(checked.draft,false)).toMatchObject({id:live.id,replayed:true});
  const trace=await rpc(read,"simulate_assembly",{source:live.id,exercise:"dispatch_5",path:"turn_policy.finished",events:true});
  expect(trace).toMatchObject({series:{end:1},exercise:{ok:true,fired:47,missed:[]}});
  expect((await rpc(token,"list_projects",{})).items).toEqual([]);
},90000);

it("rechecks a nested scheduling claim at the tool boundary and keeps publication with the reviewer",async()=>{
  const {ctx,services,repos}=await setup();
  const {createSample}=await import("@/app/preview/sample");
  type V=import("@/domain/cloud/records").Version;
  const sample=createSample();
  const entry=await sample.read("?report="+sample.exampleStress()) as {version:string};
  const versions=catalog({repos,runs:createRunService(repos),now:Date.now});
  // Materialize the example with real workspace versions and release checks.
  async function materialize(previous:string,root=false):Promise<V>{
    const original=await sample.read("?version="+previous) as V;
    const {plan:{name,goal,policy},hierarchy}=original;
    const wiring=hierarchy?.wiring;
    const parts=[];
    if(wiring)for(const p of wiring.parts)parts.push({...p,version:(await materialize(p.version)).id});
    const v=wiring?await versions.combine(ctx,{name,goal,policy,wiring:{...wiring,parts}}):
      await versions.draft(ctx,{plan:original.plan});
    if(!root){
      const evidence=await versions.evaluateVersion(ctx,v.id,{trials:256,rounds:1,seed:73231});
      await versions.review(ctx,v.id,"publish",evidence.id);
    }
    return v;
  }
  const source=await materialize(entry.version,true);
  const caps=["systems:read","systems:design"] as const;
  const scorer=(await services.protocol.createToken(ctx,{name:"Evaluate",capabilities:[...caps],mcpTools:["evaluate_system","get_evaluation"]})).secret;
  const constructor=await services.protocol.createToken(ctx,{name:"Draft",capabilities:[...caps],mcpTools:["get_system","refine_system"]});
  const read=(await services.protocol.createToken(ctx,{name:"Inspect",capabilities:["systems:read"],mcpTools:["get_evaluation"]})).secret;
  const {id:report}=await rpc(scorer,"evaluate_system",{version:source.id,seed:73231,trials:256,rounds:8});
  const query=(stress:object)=>rpc(read,"get_evaluation",{report,stress});
  const uncertain=await query({});
  expect(uncertain).toMatchObject({verdict:"uncertain",paths:2,proposed:{path:2,shiftLimit:10}});
  expect(uncertain.proposal).toBeUndefined();
  const blocked={report,stress:{mix:uncertain.mix,shift:uncertain.shift,expected:uncertain.expected}};
  await rpc(constructor.secret,"refine_system",blocked,true);
  expect(await query({path:2,incident:"slow",offset:0})).toMatchObject({trace:expect.any(Array),
    result:{reason:"deadline"},probes:{examples:expect.arrayContaining([expect.objectContaining({instance:"desk.repair"})])}});
  await rpc(scorer,"get_evaluation",{report,stress:{},full:true},true);
  await rpc(scorer,"get_evaluation",{report,stress:{show:"paths",path:1}},true);
  const range=await query({shift:10});
  expect(range).toMatchObject({verdict:"review",proposal:{report,stress:{shift:10,expected:range.expected}}});
  await rpc(scorer,"refine_system",range.proposal,true);
  await rpc(read,"refine_system",range.proposal,true);
  await rpc(constructor.secret,"refine_system",{...range.proposal,stress:{...range.proposal.stress,shift:0}},true);
  const draft=await rpc(constructor.secret,"refine_system",range.proposal);
  expect(draft.state).toBe("draft");
  expect((await rpc(constructor.secret,"refine_system",range.proposal)).version).toBe(draft.version);
  expect(await rpc(constructor.secret,"get_system",{version:draft.version})).toMatchObject({
    parent:source.id,stress:{expected:range.expected,report,proposed:{path:2}}});
  const {runStudy,toolOutput}=await import("../../integrations/fabric1/study.mjs");
  const {client}=await import(/* @vite-ignore */ path.resolve("integrations/fabric1/client.mjs"));
  const profiles = (await import("@/lib/mcp/profiles.json")).default;
  const gateway = (token:string) => client({profiles,tools:manifest.mcp.tools},
    {FABRIC_MCP_URL:url,FABRIC_PROFILE:"full",FABRIC_TOKEN:token},
    (input:URL,init:RequestInit)=>POST(new Request(input,init)));
  const recipe={format:"fabric1.study.v1",source:{version:source.id,report},mix:[70,20,10],shift:10};
  const only=gateway(read);
  const planned=await runStudy(recipe,async(name,args)=>toolOutput(await only.call(name,args)));
  expect(planned.status,JSON.stringify(planned)).toBe("proposal");
  expect(planned.steps).toEqual([{tool:"get_evaluation",ok:true}]);
  const interrupted=await runStudy(planned.resume,async(name,args)=>toolOutput(await only.call(name,args)),{draft:true});
  expect(interrupted.status).toBe("stopped");
  expect(interrupted.resume).toEqual(planned.resume);
  const analyst=await services.protocol.createToken(ctx,{name:"Retest",capabilities:[...caps],mcpTools:["refine_system","get_evaluation"]});
  const retest=gateway(analyst.secret);
  const cohort={format:"fabric1.study-batch.v1",items:[{id:"Service",source:recipe.source}],
    mix:recipe.mix,comparisons:4,shift:10};
  const assigned=await query({show:"batch",shift:10});
  expect(assigned).toMatchObject({format:"fabric1.study-batch.v1",mix:[70,20,10],shift:10,
    comparisons:2*new Set([source.id,...source.hierarchy!.frames.map(f=>f.version)]).size});
  expect(assigned.items[0]).toEqual({id:"System",source:{report,version:source.id}});
  expect(await only.assembly({report,shift:10})).toEqual(assigned);
  await expect(only.assembly({report,shift:10,draft:true})).rejects.toThrow();
  expect(assigned.items.every((t:{source:{report:string}})=>t.source.report)).toBe(true);
  await rpc(read,"get_evaluation",{report,stress:{show:"batch",path:1}},true);
  const {schedulingMetrics}=await import("../../integrations/fabric1/metrics.mjs");
  const single=await only.batch(cohort,{budget:1,capture:true});
  expect(single,JSON.stringify(single)).toMatchObject({status:"complete",calls:1,counts:{held:1},comparisons:4,
    rows:[{id:"Service",status:"held",result:{reason:"uncertain",comparisons:4}}]});
  expect(await only.batch(cohort,{budget:3,draft:true})).toMatchObject({status:"stopped",reason:"check_workspace_and_grant",calls:0});
  expect(schedulingMetrics(single)).toMatchObject({batch:1,comparisons:4,calls:1,rows:[{outcome:"held"}]});
  const family=await retest.batch({...cohort,shift:0},{budget:3,draft:true,capture:true});
  expect(schedulingMetrics(family).rows[0].readings).toHaveLength(2);
  expect(family,JSON.stringify(family)).toMatchObject({status:"complete",calls:3,counts:{confirmed:1},comparisons:4});
  const checked=await versions.version(ctx,family.rows[0].result.confirmation.version);
  expect(checked).toMatchObject({state:"draft",parent:source.id,stress:{comparisons:4,shift:0,
    expected:family.rows[0].result.initial.expected}});
  expect(checked.id).not.toBe(draft.version);
  const refused=await only.study(planned.resume,{draft:true});
  expect(refused).toMatchObject({status:"stopped",reason:"check_workspace_and_grant",steps:[],missing:["refine_system"]});
  const run=await retest.study(planned.resume,{draft:true,capture:true});
  expect(run.status,JSON.stringify(run)).toBe("confirmed");
  expect(run.steps.every((s:{ok:boolean})=>s.ok)).toBe(true);
  expect(run.steps).toHaveLength(3);
  expect(run.confirmation?.version).toBe(draft.version);
  const exported=schedulingMetrics(run);
  expect(exported.rows[0].readings.map(r=>r.verdict)).toEqual(["review","unchanged"]);
  expect(JSON.stringify(exported)).not.toMatch(/bp_|ev_|[0-9a-f]{64}/);
  expect((await versions.version(ctx,draft.version)).state).toBe("draft");
  const result=await versions.version(ctx,draft.version);
  expect(result.hierarchy).toEqual(source.hierarchy);
  expect(result.sources).toEqual(source.sources);
  expect((await versions.report(ctx,draft.evaluation.id)).report.seed).toBe((73231+0x9e3779b9)>>>0);
  await expect(versions.review({...ctx,actorType:"agent",actorId:constructor.id,capabilities:[...caps]},draft.version,"publish",draft.evaluation.id)).rejects.toThrow();
  expect((await versions.version(ctx,draft.version)).state).toBe("draft");
  // A separate, favorable evaluation must not replace the registered
  // holdout during either limited testing or full publication.
  const other=await versions.evaluateVersion(ctx,draft.version,{seed:101,trials:256,rounds:1});
  expect(other.report.control.interval.lower).toBeGreaterThanOrEqual(.9);
  expect(other.report.byPath?.every(v=>v.control.meets)).toBe(true);
  for(const op of ["test","publish"] as const)
    await expect(versions.review(ctx,draft.version,op,other.id)).rejects.toThrow(/assigned retest/);
  expect((await versions.version(ctx,draft.version)).state).toBe("draft");
  expect((await versions.review(ctx,draft.version,"publish",draft.evaluation.id)).state).toBe("published");
},60000);

it("keeps review read-only, pins the three sources and records only a verified merge through MCP",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Merge review",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const author=await services.protocol.createToken(ctx,{
    name:"Draft recorder",capabilities:["systems:read","systems:design"],mcpTools:["save_assembly"]});
  const read=(source:string,merge:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source,view:"structure",structure:{merge},limit:2},deny);
  const save=(source:string,patch?:object,deny=false)=>rpc(author.secret,"save_assembly",{source,patch},deny);
  const sample={sample:"teams"};
  const report=await read("research",sample);
  expect(report).toMatchObject({edits:6,pending:0,events:"different",closed:true,states:41,over:1,
    replay:"different",external_action_authorized:false,draft_only:true});
  expect(JSON.stringify(report).length).toBeLessThan(950);
  const pin={...sample,stamp:report.stamp,expected:report.expected};
  expect(await read("research",{...pin,show:"trace",index:0})).toMatchObject({total:3,next:2,items:["assign","data.accept"]});
  expect(await read("research",{...pin,show:"pools"})).toMatchObject({total:1,items:[{jointOverrun:true}]});
  expect(await read("research",{...pin,show:"signals",fine:true})).toMatchObject({dt:.05,total:2});
  expect(await read("research",{...pin,show:"settings"})).toMatchObject({total:2,items:[{path:"data.capacity"},{path:"methods.capacity"}]});
  const conflict=await read("research",{sample:"conflict",show:"conflicts"});
  expect(conflict).toMatchObject({pending:1,total:1,items:[{id:"c6",unresolved:true}]});
  await read("research",{sample:"conflict",picks:{c6:"right"}},true);
  await read("research",{...pin,sample:"conflict"},true);
  expect(await read("research",{sample:"conflict",stamp:conflict.stamp,picks:{c6:"right"}})).toMatchObject({pending:0,over:0});
  const {id:base}=await save("research");
  const {id:left}=await save(base,{settings:{"data.capacity":9}});
  const {id:right}=await save(base,{settings:{"methods.capacity":8}});
  const summary=await read(base,{left,right});
  const merge={left,right,stamp:summary.stamp,expected:summary.expected,acknowledge:true};
  await rpc(reader.secret,"save_assembly",{source:base,patch:{merge}},true);
  await save(base,{merge:{...merge,left:right}},true);
  await save(base,{merge:{...merge,acknowledge:false}},true);
  await save(base,{merge,settings:{"data.capacity":99}},true);
  const result=await save(base,{merge});
  expect(result).toMatchObject({historyMatched:true,id:summary.target,parent:base,merge:{left,right}});
  expect(await save(base,{merge})).toMatchObject({historyMatched:true,replayed:true});
  await services.protocol.revokeToken(ctx,reader.id);
  await read(base,{left,right},true);
},30000);

it("limits search to the authorized drafts and rechecks the proposed withdrawals through MCP",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Alternative designs",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const author=await services.protocol.createToken(ctx,{
    name:"Model edits",capabilities:["systems:read","systems:design"],mcpTools:["save_assembly"]});
  const read=(source:string,merge:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source,view:"structure",structure:{merge},limit:2},deny);
  const save=(source:string,patch?:object,deny=false)=>rpc(author.secret,"save_assembly",{source,patch},deny);
  const {id:base}=await save("research");
  const {id:left}=await save(base,{settings:{"data.capacity":6}});
  const {id:right}=await save(base,{settings:{"methods.capacity":9}});
  const pair={left,right};
  const summary=await read(base,pair);
  const pin={...pair,stamp:summary.stamp,expected:summary.expected};
  const menu=await read(base,{...pin,show:"menu"});
  expect(menu).toMatchObject({total:2,items:[{id:"c1"},{id:"c2"}]});
  const search={checks:["capacity"],groups:[{edits:["c1"],cost:4},{edits:["c2"],cost:2}]};
  await read(base,{...pair,show:"alternatives",search},true);
  const result=await read(base,{...pin,show:"alternatives",search});
  expect(result).toMatchObject({external_action_authorized:false,draft_only:true,total:4});
  const key={...pin,search,reference:result.reference};
  expect(await read(base,{...key,show:"trials"})).toMatchObject({total:4,next:2,items:[{verdict:"failed"},{mask:2}]});
  await read(base,{...key,show:"trials",search:{...search,groups:[]}},true);
  await save(base,{merge:{...key,acknowledge:true}},true);
  await rpc(reader.secret,"save_assembly",{source:base,patch:{merge:{...pin,acknowledge:true}}},true);
  expect(result.review_picks).toEqual({c2:"base"});
  const proposal={...pair,stamp:summary.stamp,picks:result.review_picks};
  const check=await read(base,proposal);
  expect(check.over).toBe(0);
  expect(check.expected).not.toEqual(summary.expected);
  await save(base,{merge:{...proposal,expected:summary.expected,acknowledge:true}},true);
  await services.protocol.revokeToken(ctx,reader.id);
  await read(base,{...key,show:"options"},true);
},30000);

it("exposes port proofs without a write and restricts fresh contract revisions to designers",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Port reader",capabilities:["systems:read"],mcpTools:["inspect_assembly","simulate_assembly"]});
  const author=await services.protocol.createToken(ctx,{
    name:"Port author",capabilities:["systems:read","systems:design"],mcpTools:["save_assembly"]});
  const open=(source:string,portContracts:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source,view:"structure",structure:{portContracts},limit:2},deny);
  const save=(source:string,patch?:object,deny=false)=>rpc(author.secret,"save_assembly",{source,patch},deny);
  const {id}=await save("powertrain");
  const result=await open(id,{});
  expect(result).toMatchObject({source:id,status:"gap",installed:true,direct:true,composed:false,
    components:7,checks:53,proposals:1,first:{margin:["-6","0","0"]},draft_only:true,external_action_authorized:false});
  expect(JSON.stringify(result).length).toBeLessThan(850);
  const {expected,edit,first:{id:check}}=result;
  const detail={expected,check};
  expect(await open(id,{...detail,show:"support",side:"boundary"})).toMatchObject({total:5,next:2});
  expect(await open(id,{...detail,show:"limit",side:"installed"})).toMatchObject({margin:"0",value:"120"});
  expect(await open(id,{...detail,show:"difference"})).toMatchObject({total:2,concrete:"120"});
  expect(await open(id,{expected,show:"proposals"})).toMatchObject({items:[{copies:2,clause:{max:"0"}}]});
  await open(id,{show:"checks"},true);
  const candidate=await open(id,{edit});
  const patch={portContract:{edit,checked:candidate.expected}};
  expect(candidate).toMatchObject({status:"verified",checks:55});
  await rpc(reader.secret,"save_assembly",{source:id,patch},true);
  await rpc(reader.secret,"simulate_assembly",{source:id,patch},true);
  await save(id,{...patch,settings:{"north_feed":80}},true);
  await save(id,{portContract:{edit,checked:expected}},true);
  await open(id,{edit,expected},true);
  const next=await save(id,patch);
  expect(next).toMatchObject({id:candidate.source,parent:id});
  expect(await open(next.id,{})).toMatchObject({expected:candidate.expected,status:"verified"});
  expect(await open(id,{})).toMatchObject({expected,status:"gap"});
  await save(next.id,patch,true);
  const {id:bus}=await save("conservation");
  const head=await open(bus,{});
  const chain={refine:8,expected:head.expected};
  const done=await open(bus,{edit:chain});
  expect(done).toMatchObject({status:"verified",checks:62,refinement:{steps:4,stop:"verified"}});
  const one=await open(bus,{edit:{...chain,refine:1}});
  expect(one).toMatchObject({status:"gap",checks:56,refinement:{steps:1,stop:"step_limit"}});
  const history={edit:chain,expected:done.expected,show:"refinements"};
  expect(await open(bus,history)).toMatchObject({total:4,next:2,items:[{definition:"drive",copies:2},{definition:"drive",copies:2}]});
  await open(bus,{...history,expected:one.expected},true);
  const proposal={portContract:{edit:chain,checked:done.expected}};
  await rpc(reader.secret,"save_assembly",{source:bus,patch:proposal},true);
  await save(bus,{portContract:{edit:chain,checked:one.expected}},true);
  const confirmed=await save(bus,proposal);
  expect(confirmed).toMatchObject({id:done.source,parent:bus});
  expect(await open(confirmed.id,{})).toMatchObject({status:"verified",expected:done.expected});
  await save(confirmed.id,proposal,true);
  await services.protocol.revokeToken(ctx,reader.id);
  await open(id,{show:"checks",expected},true);
},45000);

it("bounds feedback with read access and only saves a rechecked design revision",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Feedback reader",capabilities:["systems:read"],mcpTools:["inspect_assembly","simulate_assembly"]});
  const author=await services.protocol.createToken(ctx,{
    name:"Feedback author",capabilities:["systems:read","systems:design"],mcpTools:["save_assembly"]});
  const open=(source:string,propagation:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source,view:"structure",structure:{propagation},limit:2},deny);
  const save=(source:string,patch?:object,deny=false)=>rpc(author.secret,"save_assembly",{source,patch},deny);
  const {id}=await save("rework");
  const result=await open(id,{});
  expect(result).toMatchObject({source:id,base:id,status:"breach",states:5,checked:5,open:0,
    safe_scale:"5/6",steady_scale:"5/6",breaches:3,options:5,first_witness_state:0,
    suggestion:{option:0},draft_only:true,external_action_authorized:false});
  expect(JSON.stringify(result).length).toBeLessThan(800);
  const {base,expected,suggestion:choice}=result;
  expect(await open(id,{show:"coordinates"})).toMatchObject({total:5,next:2,items:[{path:"east.intake.work"},{path:"east.review.work"}]});
  expect(await open(id,{expected,show:"states"})).toMatchObject({total:5,next:2,items:[{high:"48/5"},{high:"36/5"}]});
  expect(await open(id,{expected,show:"trace",state:0})).toMatchObject({total:33,next:2,attainable:true});
  expect(await open(id,{expected,show:"effects",state:0})).toMatchObject({total:5,next:2,items:[{contribution:"44/7"},{contribution:"0"}]});
  expect(await open(id,{expected,show:"options"})).toMatchObject({total:5,next:2,items:[{required:"8/9"},{required:"17/25"}]});
  expect(await open(id,{expected,show:"forecast",option:0})).toMatchObject({total:5,next:2});
  await open(id,{show:"trace",state:0},true);
  await open(id,{choice:{...choice,option:4}},true);
  const candidate=await open(id,{choice});
  expect(candidate).toMatchObject({status:"within",breaches:0,base:id});
  const patch={propagation:{base,choice,checked:candidate.expected}};
  await rpc(reader.secret,"save_assembly",{source:id,patch},true);
  await rpc(reader.secret,"simulate_assembly",{source:id,patch},true);
  await save(id,{...patch,settings:{share:.8}},true);
  await save(id,{propagation:{base,choice,checked:expected}},true);
  await open(id,{choice,expected},true);
  const next=await save(id,patch);
  expect(next).toMatchObject({id:candidate.source,parent:id});
  expect(await open(next.id,{})).toMatchObject({expected:candidate.expected,status:"within"});
  expect(await open(id,{})).toMatchObject({expected,status:"breach"});
  await save(next.id,patch,true);
  const plan={loads:[{state:"east.intake.work",rate:1,limit:1}]};
  const other=await open(next.id,{plan});
  expect(other).toMatchObject({status:"breach",checked:1});
  const custom=await save(next.id,{propagation:{base:next.id,plan,checked:other.expected}});
  expect(await open(custom.id,{})).toMatchObject({expected:other.expected});
  await services.protocol.revokeToken(ctx,reader.id);
  await open(id,{expected,show:"trace",state:0},true);
},45000);

it("pages signed histories and saves only the recomputed setting with design authority",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"History reader",capabilities:["systems:read"],mcpTools:["inspect_assembly","simulate_assembly"]});
  const author=await services.protocol.createToken(ctx,{
    name:"History author",capabilities:["systems:read","systems:design"],mcpTools:["save_assembly"]});
  const read=(source:string,histories:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source,view:"structure",structure:{histories},limit:2},deny);
  const save=(source:string,patch?:object,deny=false)=>rpc(author.secret,"save_assembly",{source,patch},deny);
  const {id}=await save("drift");
  const start=await read(id,{});
  expect(start).toMatchObject({source:id,status:"breach",constant:"within",states:4,requires_change:[0],
    target:{path:"left.x.error",safe_through:"15/4",hit_by:"61/16",segments:2},
    draft_only:true,external_action_authorized:false});
  const key={expected:start.expected};
  expect(await read(id,{...key,show:"states"})).toMatchObject({total:4,next:2});
  expect(await read(id,{...key,show:"pattern"})).toMatchObject({total:2,step:"1/16",items:[
    {begin:0,end:11,signs:"-000"},{begin:11,end:61,signs:"+000"}]});
  expect(await read(id,{...key,show:"trace"})).toMatchObject({next:2,total:62});
  await read(id,{show:"pattern"},true);
  await read(id,{...key,grid:{target:1},show:"states"},true);
  const search={divisions:64,budget:8};
  const result=await read(id,{search});
  expect(result).toMatchObject({setting:["left.x.decay",1.03125],stop:"verified",attempts:3,least_on_grid:true});
  expect(JSON.stringify(result).length).toBeLessThan(950);
  const {expected,selection}=result;
  expect(await read(id,{expected,search,show:"trials"})).toMatchObject({total:3,next:2,
    items:[{status:"breach",tick:1},{status:"breach",tick:1}]});
  const held=await read(id,{search:{...search,budget:1}});
  expect(held).toMatchObject({stop:"budget",attempts:1});
  expect(held.selection).toBeUndefined();
  await read(id,{selection:{...selection,expected:held.expected}},true);
  const after=await read(id,{selection});
  expect(after).toMatchObject({status:"within",constant:"within",draft_only:true});
  const patch={loadHistory:{selection,checked:after.expected}};
  await rpc(reader.secret,"save_assembly",{source:id,patch},true);
  await rpc(reader.secret,"simulate_assembly",{source:id,patch},true);
  await save(id,{...patch,settings:{"left.x.decay":2}},true);
  await save(id,{loadHistory:{selection,checked:expected}},true);
  const next=await save(id,patch);
  expect(next).toMatchObject({id:after.source,parent:id});
  expect(await read(next.id,{})).toMatchObject({expected:after.expected,status:"within"});
  await save(next.id,patch,true);
  const plan={loads:[{state:"left.x.error",rate:1,limit:.82457}],options:[
    {path:"left.x.decay",to:2},{path:"right.x.decay",to:2}]};
  const other=await rpc(reader.secret,"inspect_assembly",{source:id,view:"structure",structure:{propagation:{plan}}});
  const revised=await save(id,{propagation:{base:id,plan,checked:other.expected}});
  expect(await read(revised.id,{search})).toMatchObject({stop:"verified",attempts:3,least_on_grid:false});
  await services.protocol.revokeToken(ctx,reader.id);
  await read(id,key,true);
},45000);

it("returns only requested family counts through signed MCP and refuses ambiguous reads", async () => {
  const { repos, ctx, token, issue }=await setup();
  const publish=async(name:string)=>{
    const {version}=await rpc(token,"draft_system",{name,goal:"Classify requests",tasks:[{id:"assign",title:"Classify",failureRate:0}]});
    const score=await rpc(token,"evaluate_system",{version});
    await catalog({repos,runs:createRunService(repos),now:Date.now}).review(ctx,version,"publish",score.id);
    return version;
  };
  const version=await publish("Second router"),baseline=await publish("First router");
  const cases=[{input:"Private prompt X",expected:"Private result X",family:"Private family X"},
    {input:"Private prompt Y",expected:"Private result Y",family:"Private family Y"}];
  const spec={name:"Paired",version,baseline,output:"assign",baselineOutput:"assign",key:"paired",
    cases,agreement:{reference:"reviewed",minimum:40},grader:"label",repetitions:1};
  const info=await rpc(token,"register_benchmark",spec);
  expect((await rpc(token,"register_benchmark",spec)).id).toBe(info.id);
  const benchmark=info.id;
  const args={benchmark,split:"summary"};
  await rpc(token,"get_benchmark",args,true);
  await rpc(token,"get_benchmark",{split:"summary"},true);
  const {items}=await rpc(token,"launch_trials",{benchmark,start:0,count:4,maxCostMicros:info.maxCostMicros});
  const worker=await issue("independent-grader");
  for(const {project} of items){
    const {work}=await rpc(worker,"work_project",{project,op:"claim",key:"take",readOnly:true});
    expect(JSON.stringify(work)).not.toMatch(/Private (result|family)/);
    await rpc(worker,"work_project",{project,op:"report",key:"post",taskId:work.taskId,attempt:1,
      result:work.input.replace("prompt","result"),success:true,costMicros:20});
  }
  const summary=await rpc(token,"get_benchmark",args);
  expect(summary).toMatchObject({families:2,review:false,reference:"reviewed",minimum:40});
  expect(JSON.stringify(summary).length).toBeLessThan(400);
  expect(summary).not.toHaveProperty("report");
  const full=await rpc(token,"get_benchmark",{benchmark,full:true});
  for(const split of ["all","development","holdout"]){
    const item=await rpc(token,"get_benchmark",{benchmark,split});
    expect(item.report).toEqual(full.agreement[split]);
    expect(item).not.toHaveProperty("trials");
  }
  expect(full.agreement.all.candidate.reliable).toBe(2);
  expect(JSON.stringify([info,summary,full])).not.toMatch(/Private |labelId/);
  for(const bad of [{full:true},{limit:1},{cutoff:1},{offset:1},{split:"data"}])
    await rpc(token,"get_benchmark",{...args,...bad},true);
},45_000);

it("exposes ranked wiring and recomputes the reviewed proposal at the design boundary",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Wiring analyst",capabilities:["systems:read"],mcpTools:["inspect_assembly","simulate_assembly"]});
  const writer=await services.protocol.createToken(ctx,{
    name:"Wiring designer",capabilities:["systems:read","systems:design"],mcpTools:["save_assembly"]});
  const read=(source:string,wiring:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source,view:"structure",structure:{wiring},limit:2},deny);
  const save=(source:string,patch?:object,deny=false)=>rpc(writer.secret,"save_assembly",{source,patch},deny);
  const {id}=await save("yard");
  expect(await read(id,{show:"ports"})).toMatchObject({total:12,next:2});
  expect(await read(id,{show:"readings"})).toMatchObject({total:4,next:2});
  const request={
    sources:["north.rise","east.rise","west.rise","one.power","two.power","three.power"],
    targets:["north.cool","east.cool","west.cool","one.sensor","two.sensor","three.sensor"],
    start:22,limit:1,objective:{reading:3,direction:"min"},loads:[{"east.load":24}]};
  const q=await read(id,{request});
  expect(q).toMatchObject({source:id,total:36,sampled:1,passes:1,complete:false,next:23,best:22,
    assignment:[4,5,3,2,0,1],worst:1,draft_only:true,external_action_authorized:false});
  expect(JSON.stringify(q).length).toBeLessThan(700);
  const base={request,expected:q.expected};
  expect(await read(id,{...base,show:"choices"})).toMatchObject({total:36,next:2});
  expect(await read(id,{...base,show:"rows"})).toMatchObject({total:1});
  const pick={...base,rank:22};
  expect(await read(id,{...pick,show:"links"})).toMatchObject({total:6,next:2,
    items:[["two.power","north.cool"],["three.power","east.cool"]]});
  expect(await read(id,{...pick,show:"tests"})).toMatchObject({total:2,status:"pass"});
  expect(await read(id,{...pick,show:"circuits"})).toMatchObject({total:3,next:2,
    items:[[0,"B",6,[0,4],[],false],[1,"B",6,[1,5],[],false]]});
  expect(await read(id,{...pick,show:"steps",loop:1})).toMatchObject({next:2,total:6,sign:"B"});
  expect(await read(id,{...pick,show:"explain"})).toMatchObject({fix:{count:9,pick:[0,1,3,4]},complete:false});
  await read(id,{...pick,show:"steps",loop:4},true);
  await read(id,{...pick,show:"circuits",loop:1},true);
  await read(id,{...pick,show:"preview",rank:14},true);
  await read(id,{...pick,show:"preview",request:{...request,limit:2}},true);
  const {checked}=await read(id,{...pick,show:"preview"});
  expect(checked).toMatch(/^fs_/);
  const patch={wiring:{...pick,checked}};
  await rpc(reader.secret,"save_assembly",{source:id,patch},true);
  await rpc(reader.secret,"simulate_assembly",{source:id,patch},true);
  await save(id,{...patch,settings:{"east.load":24}},true);
  await save(id,{wiring:{...pick,checked:id}},true);
  const saved=await save(id,patch);
  expect(saved).toMatchObject({id:checked,parent:id});
  await save(checked,patch,true);
  expect(await read(id,{request})).toEqual(q);
},30000);
it("routes the rotating loads with one read grant and holds changed or out-of-range readings",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Startup analyst",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const read=(wiring:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source:"yard",view:"structure",structure:{wiring:{example:"rotation",...wiring}}},deny);
  const {expected,passes}=await read({});
  expect(passes).toBe(0);
  const report=await read({show:"fallback",expected});
  expect(report).toMatchObject({required:["east.load","north.load"],least:4,cost:2,
    status:"ready",complete:true,startup_only:true,draft_only:true,external_action_authorized:false});
  const query={show:"route",expected,policy:report.policy,observed:{"east.load":14,"north.load":35}};
  expect(await read(query)).toMatchObject({status:"matched",cases:[0,2],rank:14});
  expect(await read({...query,observed:{"east.load":14,"north.load":18}}))
    .toMatchObject({status:"outside",cases:[],rank:null});
  await read({...query,settings:{layouts:2,budget:1,signals:[]}},true);
  await read({...query,observed:{"east.load":14}},true);
  await read({...query,observed:{"east.load":14,"north.load":35,"west.load":9}},true);
  await rpc(reader.secret,"save_assembly",{source:"yard",patch:{wiring:query}},true);
},30000);

it("measures installed modes through read grants and checks draft edits independently",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Systems analyst",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const writer=await services.protocol.createToken(ctx,{
    name:"Systems designer",capabilities:["systems:read","systems:design"],mcpTools:["save_assembly"]});
  const read=(source:string,modes:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source,view:"structure",structure:{modes},limit:3},deny);
  const save=(source:string,patch?:object,deny=false)=>rpc(writer.secret,"save_assembly",{source,patch},deny);
  const {expected:joint,...q}=await read("twin",{});
  expect(joint).toMatch(/^fm_/);
  expect(q).toMatchObject({complete:true,miss:6,conditional:7,clear:23,external_action_authorized:false});
  const view={expected:joint};
  const checks=await read("twin",{...view,show:"checks",id:"14"});
  expect(checks).toMatchObject({status:"miss",issue:"Shared feeder · demand",alternative:"15",
    cases:[2,2],localFailures:[0,0],otherFailures:2});
  const nominal=await read("twin",{...view,show:"checks",id:"0"});
  const observed={...nominal.sample,"alpha.east.load":19,"beta.east.load":19};
  expect(await read("twin",{...view,show:"read",observed})).toMatchObject({status:"hold",layouts:null,firstHold:"7",
    total:4,next:3,items:["0","1","6"]});
  const picks=await read("twin",{...view,show:"occurrences"});
  expect(picks.items[0][3]).toBe(picks.items[1][3]);
  expect(await read("twin",{...view,show:"cases",at:1})).toMatchObject({path:"beta",next:3});
  await read("twin",{...view,show:"read",observed:{...observed,extra:7}},true);
  await read("twin",{...view,show:"rows",request:{limit:1}},true);
  await read("twin",{show:"checks",id:"14"},true);
  const {id}=await save("yard");
  const wiring=(spec:object)=>rpc(reader.secret,"inspect_assembly",
    {source:id,view:"structure",structure:{wiring:{example:"rotation",...spec}}});
  const {expected}=await wiring({});
  const {policy}=await wiring({show:"fallback",expected});
  const edit={op:"record",expected,policy,example:"rotation"};
  const {checked,...review}=await read(id,{show:"preview",edit});
  expect(review).toMatchObject({operation:"record",active_links_changed:false});
  const patch={modes:{edit,checked}};
  await rpc(reader.secret,"save_assembly",{source:id,patch},true);
  await save(id,{...patch,settings:{"east.load":24}},true);
  await save(id,{modes:{edit,checked:id}},true);
  expect(await save(id,patch)).toMatchObject({id:checked,parent:id});
  expect(await read(checked,{})).toMatchObject({pass:6,complete:true,conditional:0});
  await save(checked,patch,true);
  await read(checked,{...view,show:"signals"},true);
},30000);

it("uses one assembly read grant to distinguish a target from every pass and replay a necessary comparison",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Measurement reviewer",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const read=(scale:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source:"region",view:"structure",structure:{scale},limit:2},deny);
  expect(await read({show:"basis",slot:0})).toMatchObject({
    path:"zone1.site1.alpha",total:3,next:2,items:[
      ["east.load","kwh/hour",1,5,[14,24,14,35,14,9]],["north.load","kwh/hour",null,null,[35,35,35,14,9,19]]
    ]});
  const selectors=[{id:"shift",definition:"yard",count:24,states:["day","day","night","night","night","night"]},
    ...[1,2,3,4].map(i=>({id:"district"+i,definition:"yard",under:"zone"+i,count:6,states:["low","high","high","low","low","high"]}))];
  const trial={definition:"yard",count:24,path:"east.load",cost:3,tolerance:2};
  const request={trace:"held",selectors,panel:{probes:[trial]}};
  const include=[{show:"diagnosis"},{show:"loads",slot:0},{show:"panel"},{show:"panel_proof"}];
  const summary=await read({request,include});
  expect(summary).toMatchObject({trace:{target:"held",panel:"optimal",pairs:"17850625"},external_action_authorized:false});
  const [ranking,loads,block,proof]=summary.included;
  const input={request,expected:summary.expected};
  expect(ranking).toMatchObject({total:48,next:2,focus:{count:"1"}});
  expect(loads).toMatchObject({total:6,next:2,path:"zone1.site1.alpha"});
  expect(block).toMatchObject({status:"optimal",id:"4738381338321616895",cost:12,next:2,total:4,channels:72});
  expect(block).not.toHaveProperty("candidates");
  expect(block).not.toHaveProperty("circuit");
  expect(proof).toMatchObject({claim:"minimum_price",target:"4738381338321616895",passes:"17850625",nodes:145});
  const packet=await read({...input,show:"panel_ledger"});
  expect(packet.source_sha256).toBe(proof.source_sha256);
  expect(packet.ledger.optimum).toMatchObject({cost:12});
  expect(block.items[0]).toMatchObject({proposed:true,path:"zone1.site1.alpha.east.load",low:7,high:11});
  expect(await read({...input,show:"replay",id:block.items[0].without})).toMatchObject({flag:"fit"});
  await read({...input,show:"panel",request:{...request,panel:{probes:[{...trial,tolerance:2.5}]}}},true);
  await read({...input,show:"loads"},true);
  await read({request,include:[{show:"preview"}]},true);
  await rpc(reader.secret,"save_assembly",{source:"region"},true);
},30000);

it("lets a read-only agent price a repeated installation and inspect the first rejected unit",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Reservation reviewer",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const read=(allowance:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source:"regions",view:"structure",structure:{allowance},limit:2},deny);
  const request={pool:"power",path:"north.unit1",copies:"definition",change:"replace",ask:1550};
  const head=await read({request});
  expect(head).toMatchObject({maximum:1562,copies:32,external_action_authorized:false,rejected:{peak:50016}});
  expect(await read({request,show:"witness",expected:head.expected})).toMatchObject({
    total:32,next:2,items:[{path:"north.unit1"},{path:"north.unit2"}]});
  await read({request:{...request,ask:1400},show:"witness",expected:head.expected},true);
  await read({request:{...request,save:true}},true);
  await rpc(reader.secret,"inspect_assembly",
    {source:"regions",view:"structure",path:"north",structure:{allowance:{request}}},true);
  await rpc(reader.secret,"save_assembly",{source:"regions"},true);
});

it("reviews an operating policy from readings alone with one assembly read grant",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Review policies",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const read=(choice:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source:"drift",view:"structure",structure:{choice},limit:2},deny);
  const request={case:"service"};
  const head=await read(request);
  expect(head).toMatchObject({status:"ready",upper:10,conditions:8,next:{probe:"scope"},
    draft_only:true,external_action_authorized:false});
  const review={...request,expected:head.expected};
  expect(await read({...review,show:"conditions"})).toMatchObject({total:8,next:2});
  const history=[{probe:"scope",value:"restricted",elapsed:2}];
  expect(await read({...review,show:"next",history})).toMatchObject({next:{status:"read",probe:"volume"}});
  expect(await read({...review,show:"next",history:[...history,{probe:"volume",value:"steady",elapsed:2}]}))
    .toMatchObject({next:{status:"review",action:"review"},external_action_authorized:false});
  expect(await read({...review,show:"next",history:[{...history[0],elapsed:4}]}))
    .toMatchObject({next:{status:"hold",reason:"late"}});
  await read({...review,show:"next",row:1},true);
  await read({...review,show:"frontier",case:"blind"},true);
  await read({...request,show:"cell"},true);
  await read({...request,save:true},true);
  await rpc(reader.secret,"inspect_assembly",{source:"drift",view:"structure",
    path:"left",structure:{choice:request}},true);
  await rpc(reader.secret,"inspect_assembly",{source:"drift",view:"structure",
    structure:{continuous:{},choice:request}},true);
  await rpc(reader.secret,"save_assembly",{source:"drift"},true);
});

it("reviews, refines and replays continuous limits with one assembly read grant",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Read time limits",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const read=(continuous:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source:"drift",view:"structure",structure:{continuous},limit:2},deny);
  const request={case:"alias",refinements:3};
  const head=await read(request);
  expect(head).toMatchObject({status:"violation",passes:2,intervals:8,external_action_authorized:false});
  const expected=head.expected;
  expect(await read({...request,expected,show:"windows"})).toMatchObject({total:8,next:2});
  expect(await read({...request,expected,show:"play",detail:true})).toMatchObject({until:64,side:"low"});
  await read({...request,expected,case:"rates",show:"play"},true);
  await read({...request,save:true},true);
  await rpc(reader.secret,"inspect_assembly",{source:"drift",view:"structure",
    path:"left",structure:{continuous:request}},true);
  await rpc(reader.secret,"inspect_assembly",{source:"drift",view:"structure",
    structure:{continuous:request,tuning:{}}},true);
  await rpc(reader.secret,"save_assembly",{source:"drift"},true);
});

it("checks missing reservations with only an assembly read grant",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Capacity proof",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const read=(reservation:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source:"region",view:"structure",structure:{reservation},limit:2},deny);
  const request={pool:"reserve",amount:1};
  const head=await read(request);
  expect(head).toMatchObject({peak:394,minimum:31,replay:379,external_action_authorized:false});
  const expected=head.expected;
  expect(await read({...request,show:"selected",expected})).toMatchObject({total:31,next:2});
  expect(await read({...request,show:"proof",expected})).toMatchObject({claim:"minimum_overrun",lean_checked_here:false});
  await read({...request,amount:2,show:"witness",expected},true);
  await read({...request,save:true},true);
  await rpc(reader.secret,"inspect_assembly",
    {source:"region",view:"structure",path:"zone1",structure:{reservation:request}},true);
  await rpc(reader.secret,"save_assembly",{source:"region"},true);
});

it("reads aggregate demand with one grant and binds a repriced draft to its study",async()=>{
  const {services,ctx}=await setup();
  const reader=await services.protocol.createToken(ctx,{
    name:"Capacity reviewer",capabilities:["systems:read"],mcpTools:["inspect_assembly"]});
  const writer=await services.protocol.createToken(ctx,{
    name:"Capacity designer",capabilities:["systems:read","systems:design"],mcpTools:["save_assembly"]});
  const read=(source:string,scale:object,deny=false)=>rpc(reader.secret,"inspect_assembly",
    {source,view:"structure",structure:{scale},limit:3},deny);
  const save=(source:string,patch?:object,deny=false)=>rpc(writer.secret,"save_assembly",{source,patch},deny);
  const {id}=await save("region");
  expect(await read(id,{show:"quote"})).toMatchObject({
    total:"4738381338321616896",instances:24,models:1,replays:36,copies:12});
  expect(await read(id,{show:"installations"})).toMatchObject({
    total:24,next:3,items:[["zone1.site1.alpha","yard",6],["zone1.site1.beta","yard",6],["zone1.site2.alpha","yard",6]]});
  const selectors=[{id:"shift",definition:"yard",count:24,states:["day","day","night","night","night","night"]},
    ...[1,2,3,4].map(i=>({id:"district"+i,definition:"yard",under:"zone"+i,count:6,states:["low","high","high","low","low","high"]}))];
  const shared={selectors,budget:20};
  const linked=await read(id,{request:shared});
  expect(linked).toMatchObject({before:"4738381338321616896",drivers:5,selected:"268435472",eligible:"17850626",
    fit:{count:"17850625"},held:{count:"1",first:"4738381338321616895"},cost:0,external_action_authorized:false});
  const link={request:shared,expected:linked.expected};
  expect(await read(id,{...link,show:"drivers"})).toMatchObject({total:17,peak:4,next:3});
  expect(await read(id,{...link,show:"proof"})).toMatchObject({
    claim:"least_cost_maximum",groups:17,condition_tables:12,condition_joins:11});
  expect(await read(id,{...link,show:"replay",id:linked.held.first})).toMatchObject({
    flag:"held",conditions:[["shift","night"],["district1","high"],["district2","high"],["district3","high"],["district4","high"]],
    issue:"Resource shortage · grid"});
  await read(id,{...link,show:"preview"},true);
  await read(id,{request:{selectors:[{...selectors[0],count:23}]}},true);
  await save(id,{scale:{...link,checked:id}},true);
  const request={budget:20};
  const report=await read(id,{request});
  expect(report).toMatchObject({total:"4738381338321616896",cost:19,fit:{count:"423447983103861099"},
    budget:20,external_action_authorized:false,draft_only:true});
  const query={request,expected:report.expected};
  expect(await read(id,{...query,show:"replay",id:report.held.first})).toMatchObject({
    flag:"held",next:3,total:24,issue:"Resource shortage · reserve"});
  expect(await read(id,{...query,show:"frontier"})).toMatchObject({enumerated:14,total:7,next:3});
  const proof=await read(id,{...query,show:"proof"});
  expect(proof).toMatchObject({claim:"least_cost_maximum",source:id,expected:report.expected,groups:17,totals:145});
  expect(proof).not.toHaveProperty("ledger");
  const data=await read(id,{...query,show:"ledger"});
  expect(data.source_sha256).toBe(proof.source_sha256);
  expect(data.ledger.totals).toHaveLength(145);
  expect(data.ledger.tree).toHaveLength(17);
  expect(data.external_action_authorized).toBe(false);
  await read(id,{...query,show:"ledger",request:{budget:21}},true);
  await read(id,{...query,show:"pools",request:{budget:21}},true);
  await read(id,{show:"signals"},true);
  const {checked}=await read(id,{...query,show:"preview"});
  const patch={scale:{...query,checked}};
  await rpc(reader.secret,"save_assembly",{source:id,patch},true);
  await save(id,{...patch,settings:{"zone1.total":1}},true);
  await save(id,{scale:{...query,checked:id}},true);
  expect(await save(id,patch)).toMatchObject({id:checked,parent:id});
  expect(await read(checked,{})).toMatchObject({baseline:"423447983103861099",delta:"0"});
},60000);
