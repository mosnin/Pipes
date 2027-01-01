// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { strFromU8, unzipSync } from "fflate";
import { expect, it } from "vitest";
import { GET } from "@/app/api/skills/route";
import { POST } from "@/app/api/mcp/route";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";
import { listSkills } from "@/lib/skills/catalog";
import profiles from "@/lib/mcp/profiles.json";
import manifest from "../../public/.well-known/admetos-app.json";

// Check one actual download with fresh CLI directories, catalogs and clients.
async function fetchKit() {
  const url = "https://fabric1.si/api/skills?kit=agent";
  const response = GET(new Request(url));
  expect(response.headers.get("content-disposition")).toContain("fabric1-agent-kit.zip");
  return unzipSync(new Uint8Array(await response.arrayBuffer()));
}

let archive: ReturnType<typeof fetchKit> | undefined;
async function download() {
  const files = await (archive ??= fetchKit());
  const read = (path: string) => strFromU8(files["fabric1/" + path]);
  const { client, destination, serve, dispatch } = await import(/* @vite-ignore */ resolve("integrations/fabric1/client.mjs"));
  const catalog = JSON.parse(read("catalog.json"));
  return { files, catalog, read, client, destination, serve, dispatch };
}

it("delivers both plugin manifests, the approved catalog and exactly the public skills", async () => {
  const { files, catalog, read } = await download();
  const expected = [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".mcp.json", "client.mjs", "assignment.mjs", "study.mjs", "signals.mjs", "repairs.mjs", "outages.mjs", "clocks.mjs", "work-mix.mjs", "repair-metrics.mjs", "observations.mjs", "watch.mjs", "fleet.mjs", "batch.mjs", "metrics.mjs", "catalog.json", "README.md"];
  for (const skill of listSkills()) expected.push("skills/" + skill.name + "/SKILL.md");
  expect(Object.keys(files).sort()).toEqual(expected.map((f) => "fabric1/" + f).sort());
  expect(catalog).toEqual({ profiles, tools: manifest.mcp.tools, assignments:expect.any(Object), descriptors:expect.any(Array), families:expect.any(Object) });
  const names = new Set(manifest.mcp.tools.map((t) => t.name));
  for (const group of Object.values(profiles)) expect(group.every((n) => names.has(n))).toBe(true);
  expect(JSON.parse(read(".codex-plugin/plugin.json")).mcpServers).toBe("./.mcp.json");
  expect(JSON.parse(read(".claude-plugin/plugin.json")).name).toBe("fabric1");
  expect(JSON.parse(read(".mcp.json")).mcpServers.fabric1.url).toBe(manifest.mcp.url);
  expect(GET(new Request("https://fabric1.si/api/skills?kit=agent&name=walk-a-run")).status).toBe(400);
});

// Keep the independent CLI processes isolated. A failed batch check should
// still leave a result for the bridge, the study planner and the archive.
async function unpack() {
  const {read}=await download();
  const dir = mkdtempSync(join(tmpdir(), "kit-"));
  try {
    writeFileSync(join(dir, "assignment.mjs"), read("assignment.mjs"));
    writeFileSync(join(dir, "client.mjs"), read("client.mjs"));
    writeFileSync(join(dir, "study.mjs"), read("study.mjs"));
    writeFileSync(join(dir, "signals.mjs"), read("signals.mjs"));
    writeFileSync(join(dir, "repairs.mjs"), read("repairs.mjs"));
    writeFileSync(join(dir, "clocks.mjs"), read("clocks.mjs"));
    writeFileSync(join(dir, "work-mix.mjs"), read("work-mix.mjs"));
    writeFileSync(join(dir, "repair-metrics.mjs"), read("repair-metrics.mjs"));
    writeFileSync(join(dir, "outages.mjs"), read("outages.mjs"));
    writeFileSync(join(dir, "observations.mjs"), read("observations.mjs"));
    writeFileSync(join(dir, "metrics.mjs"), read("metrics.mjs"));
    writeFileSync(join(dir, "batch.mjs"), read("batch.mjs"));
    writeFileSync(join(dir, "catalog.json"), read("catalog.json"));
    const run = (action: string, input = "") => spawnSync(process.execPath, ["client.mjs", action], { cwd: dir, encoding: "utf8", input,
      env: { NODE_ENV: "test", FABRIC_MCP_URL: "https://admetos.si/mcp/acme", FABRIC_TOKEN: "disposable-test-token" } });
    return {run,dispose:()=>rmSync(dir,{force:true,recursive:true})};
  }catch(error){
    rmSync(dir,{force:true,recursive:true});
    throw error;
  }
}

it("checks study plans in the downloaded client without executing them",async()=>{
  const {run,dispose}=await unpack();
  try{
    const plan=run("study-plan",JSON.stringify({format:"fabric1.study.v1",mix:[70,20,10],shift:15,
      source:{report:"ev_"+"0".repeat(32),version:"bp_"+"0".repeat(32)}}));
    expect(plan.status).toBe(0);
    expect(JSON.parse(plan.stdout)).toEqual({mode:"report",calls:["get_evaluation"],maximum:1});
    expect(run("study-plan",JSON.stringify({execute:true})).status).toBe(2);
  }finally{dispose();}
});

it("resumes the pending batch item and refuses changed comparison counts",async()=>{
  const {run,dispose}=await unpack();
  try{
    const {batchId}=await import("../../integrations/fabric1/batch.mjs");
    const report=(c:string)=>({version:"bp_"+c.repeat(32),report:"ev_"+c.repeat(32)});
    const request:import("../../integrations/fabric1/batch.mjs").Batch={format:"fabric1.study-batch.v1",mix:[70,20,10],shift:10,items:[
      {id:"System",source:report("0")},{id:"Component",source:report("1")}]};
    const batch=run("batch-plan",JSON.stringify(request));
    expect(batch.status).toBe(0);
    expect(JSON.parse(batch.stdout)).toMatchObject({maximum:2,comparisons:4,methods:["get_evaluation"]});
    const saved={request,result:{format:"fabric1.study-batch-result.v1",id:await batchId(request),comparisons:4,
      rows:[{id:"System",status:"held"},{id:"Component",status:"pending"}]}};
    const pending=run("batch-pending",JSON.stringify(saved));
    expect(pending.status).toBe(0);
    expect(JSON.parse(pending.stdout)).toEqual({...request,comparisons:4,items:[request.items[1]]});
    saved.result.comparisons=2;
    expect(run("batch-pending",JSON.stringify(saved)).status).toBe(1);
  }finally{dispose();}
});

it("opens the packaged stdio bridge without exposing its bearer",async()=>{
  const {run,dispose}=await unpack();
  try{
    const config = run("config");
    expect(config.status).toBe(0);
    expect(JSON.parse(config.stdout)).toEqual({ mcpServers: { fabric1: { type: "http", url: "https://admetos.si/mcp/acme" } } });
    const bridge = run("stdio", '{"jsonrpc":"2.0","id":1,"method":"initialize"}\n{"jsonrpc":"2.0","id":2,"method":"ping"}\n');
    expect(bridge.status).toBe(0);
    expect(bridge.stdout.trim().split("\n").map((s) => JSON.parse(s).id)).toEqual([1, 2]);
    expect(bridge.stdout + bridge.stderr).not.toContain("disposable-test-token");
  }finally{dispose();}
});

it("uses a live Fabric1 MCP handler, narrows each profile and refuses calls outside it", async () => {
  const { client, catalog, dispatch } = await download();
  const repos = createMockRepositories();
  const ctx = await repos.users.provision({ externalId: "mock|agent", name: "Test", email: "test@example.test" });
  await repos.entitlements.upsertPlanState({ workspaceId: ctx.workspaceId, plan: "Builder", status: "active" });
  const token = await createBoundedServices(repos).protocol.createToken({ ...ctx, plan: "Builder" }, {
    name: "fixture", capabilities: ["systems:read"]
  });
  let dispatched = 0;
  const transport = async (url: URL, init: RequestInit) => {
    expect(url.origin + url.pathname).toBe(manifest.mcp.url);
    expect(init.redirect).toBe("error");
    dispatched++;
    return POST(new Request(url, init));
  };
  const settings = { FABRIC_MCP_URL: manifest.mcp.url, FABRIC_TOKEN: token.secret };
  const guide = client(catalog, settings, transport);
  expect(await guide.doctor()).toMatchObject({ profile: "guide", available: 3, writes: 0 });
  const call = { jsonrpc: "2.0", id: "8", method: "tools/call", params: { name: "get_product_map", arguments: { area: "systems" } } };
  const response = await dispatch(call, guide);
  expect(response.result.structuredContent.tools).toContain("list_systems");
  expect(response.result.structuredContent.tools).not.toContain("draft_system");
  await expect(guide.call("work_project", {})).rejects.toThrow("outside_profile");
  expect(dispatched).toBe(2);
  const worker = client(catalog, { ...settings, FABRIC_PROFILE: "worker" }, transport);
  expect((await worker.doctor()).missingOrRestricted).toContain("work_project");
  expect((await worker.call("work_project", {})).isError).toBe(true);
  expect((await worker.call("get_skill", { name: "work-a-project" })).structuredContent.name).toBe("work-a-project");
});

it("checks the full assigned write route, honors a deliberate one-step grant and leaves pure reads at one call",async()=>{
  const {client}=await import(/* @vite-ignore */ resolve("integrations/fabric1/client.mjs"));
  const version="bp_"+"1".repeat(32),report="ev_"+"2".repeat(32);
  const scope={format:"fabric1.study.v1",mix:[70,20,10],shift:15};
  const source={design:{name:"Panel review",goal:"Check dependencies"}};
  const payload={...scope,options:{trials:192,seed:67,objective:"latency"},source};
  const listed=[{name:"design_system",inputSchema:{properties:{name:{},goal:{},trials:{},seed:{},objective:{}}}}];
  const token="disposable-transport-token";
  const sent:string[]=[];
  const api=client({profiles,tools:manifest.mcp.tools},
    {FABRIC_MCP_URL:manifest.mcp.url,FABRIC_TOKEN:token,FABRIC_PROFILE:"designer"},
    async (_url:URL,init:RequestInit)=>{
      const m=JSON.parse(String(init.body));
      sent.push(m.method==="tools/list"?"list":m.params.name);
      return Response.json({jsonrpc:"2.0",id:m.id,result:m.method==="tools/list"?{tools:listed}:
        m.params.name==="design_system"?{structuredContent:{version,state:"draft",report,warnings:[]}}:{isError:true,content:[]}});
    });
  expect(await api.study(payload)).toMatchObject({status:"stopped",steps:[],missing:["get_evaluation"]});
  expect(sent.splice(0)).toEqual(["list"]);
  expect(await api.study(payload,{one:true})).toMatchObject({status:"paused",resume:{source:{version,report}}});
  expect(sent.splice(0)).toEqual(["list","design_system"]);
  expect(await api.study({...scope,source:{version,report}})).toMatchObject({status:"stopped",reason:"request_refused"});
  expect(sent.splice(0)).toEqual(["get_evaluation"]);
  const legacy={name:"get_evaluation",inputSchema:{properties:{report:{}}}};
  (listed as unknown[]).push(legacy);
  expect(await api.study(payload)).toMatchObject({status:"stopped",reason:"update_service",missing:["get_evaluation"]});
  expect(sent.splice(0)).toEqual(["list"]);
  Object.assign(legacy.inputSchema.properties,{stress:{}});
  expect(await api.study(payload,{draft:true})).toMatchObject({status:"stopped",missing:["refine_system"]});
  expect(sent.splice(0)).toEqual(["list"]);
  expect(await api.study({...payload,publish:true})).toMatchObject({status:"invalid",steps:[]});
  expect(sent).toEqual([]);
});

it("requests a single product for managed profiles and checks every acknowledged projection", async () => {
  const { client, catalog } = await download();
  const key = "com.admetos/tool-filter";
  const env = { FABRIC_MCP_URL: "https://admetos.si/mcp/acme", FABRIC_TOKEN: "fake-token-for-test" };
  const ack = { [key]: { app: "pipes" } };
  const tool = { name: "pipes_get_skill", inputSchema: { type: "object" } };
  function session(result: object, profile = "guide") {
    return client(catalog, { ...env, FABRIC_PROFILE: profile }, async (url: URL, init: RequestInit) => {
      const message = JSON.parse(String(init.body));
      expect(url.pathname).toBe("/mcp/acme/all");
      expect(message.method).toBe("tools/list");
      expect(message.params).toEqual(profile === "full" ? {} : {
        _meta: { [key]: { app: "pipes", names: catalog.profiles[profile] } }
      });
      return Response.json({ jsonrpc: "2.0", id: message.id, result });
    });
  }
  for (const profile of Object.keys(catalog.profiles)) {
    await expect(session({ tools: [], _meta: ack }, profile).tools()).resolves.toEqual([]);
  }
  await expect(session({ tools: [tool], _meta: ack }).tools()).resolves.toMatchObject([{ name: "get_skill" }]);
  await expect(session({ tools: [tool] }, "full").tools()).resolves.toMatchObject([{ name: "get_skill" }]);
  for (const result of [
    { tools: [tool], _meta: { [key]: { app: "other" } } },
    { tools: [tool, tool], _meta: ack }, { tools: [tool], _meta: ack, nextCursor: "next" },
    ...["get_skill", "other_get_skill", "pipes_work_project", "pipes_constructor"].map(name =>
      ({ tools: [{ ...tool, name }], _meta: ack }))
  ]) await expect(session(result).tools()).rejects.toThrow("invalid_catalog");
});

it("keeps a workspace mount on discovery and calls and refuses bare shared addresses", async () => {
  const { client, catalog, destination } = await download();
  const base = "https://admetos.si/mcp/workspaces";
  for (const url of [base, base+"/", "https://admetos.si/mcp/apps", base+"/acme/all", base+"/a?redirect=b"]) {
    expect(() => destination(url)).toThrow("set_FABRIC_MCP_URL_to_your_organization_endpoint");
  }
  const paths: string[] = [];
  const session = client(catalog, { FABRIC_MCP_URL: base+"/acme", FABRIC_TOKEN: "fake-token-for-test" },
    async (url: URL, init: RequestInit) => {
      const {id, method} = JSON.parse(init.body as string);
      paths.push(url.href);
      expect(init.redirect).toBe("error");
      const result = method === "tools/list"
        ? {tools:[{name:"pipes_get_skill",inputSchema:{type:"object"}}]}
        : {content:[{type:"text",text:"ok"}]};
      return Response.json({jsonrpc:"2.0",id,result});
    });
  await session.tools();
  await session.call("get_skill",{name:"work-a-project"});
  expect(paths).toEqual([base+"/acme/all",base+"/acme"]);
});

it("filters other gateway applications and handles paginated discovery on the approved path", async () => {
  const { client, catalog } = await download();
  const prefixed = (name: string) => ({ name, inputSchema: { type: "object" } });
  const mandate = "mnd_" + "z".repeat(26);
  let requests = 0;
  const handler = async (url: URL, init: RequestInit) => {
    requests++;
    const { id, params, method } = JSON.parse(init.body as string);
    let result;
    if (method === "tools/list") {
      expect(url.href).toBe("https://admetos.si/mcp/acme/all");
      result = params.cursor ? { tools: [prefixed("pipes_list_skills")] }
        : { nextCursor: "next", tools: ["pipes_get_skill", "pipes_work_project", "other_get_skill", "pipes_future_tool"].map(prefixed) };
    } else {
      expect(url.href).toBe("https://admetos.si/mcp/acme");
      expect(params).toEqual({ name: "admetos_call", arguments: { name: "pipes_get_skill", arguments: { name: "work-a-project" }, mandate } });
      result = { content: [{ type: "text", text: "ok" }] };
    }
    return Response.json({ jsonrpc: "2.0", id, result });
  };
  const bridge = client(catalog, { FABRIC_MCP_URL: "https://admetos.si/mcp/acme", FABRIC_TOKEN: "fake-token-for-test", FABRIC_MANDATE_ID: mandate }, handler);
  expect(await bridge.doctor()).toMatchObject({ available: 2, missingOrRestricted: ["get_product_map"] });
  await bridge.call("get_skill", { name: "work-a-project" });
  expect(requests).toBe(3);
});

it("limits message size, recovers framing, honors retry hints and keeps credentials off both streams", async () => {
  const { client, catalog, destination, serve } = await download();
  for (const endpoint of ["http://fabric1.si/api/mcp", "https://fabric1.si/api/mcp?org=other", "https://example.test/api/mcp",
    "https://user@admetos.si/mcp/acme", "https://admetos.si/mcp/a/extra"])
    expect(() => destination(endpoint)).toThrow();
  const token = "fake-token-for-test";
  const session = client(catalog, { FABRIC_TOKEN: token, FABRIC_MCP_URL: manifest.mcp.url }, async () =>
    new Response(token, { status: 429, headers: { "retry-after": "19" } }));
  const output: Array<{ result?: unknown; id?: string; error?: { message: string; data?: { retryAfterSeconds?: number } } }> = [];
  const input = [Buffer.alloc(530000, "X"), Buffer.from('\n{\n{"jsonrpc":"2.0","method":"notifications/initialized"}\n'),
    Buffer.from('{"jsonrpc":"2.0","id":3,"method":"tools/'), Buffer.from('list"}\n{"jsonrpc":"2.0","id":"ok","method":"ping"}')];
  await serve(session, Readable.from(input), (item: object) => output.push(item));
  expect(output.map((o) => o.error?.message)).toEqual(["message_too_large", "bad_json", "rate_limited", undefined]);
  expect(output[2].error?.data?.retryAfterSeconds).toBe(19);
  expect(output[3].id).toBe("ok");
  expect(JSON.stringify(output)).not.toContain(token);
});

it("does not claim against older schemas, leaked context, stale posts or invalid worker adapters",async()=>{
  const {runSignalJobs}=await import(/* @vite-ignore */ resolve("integrations/fabric1/signals.mjs"));
  const input={project:"prj_"+"1".repeat(32),expected:"frc_"+"d".repeat(64),tasks:["control1"],role:"Controller",batch:"check",budgetMicros:25};
  const signal={expected:input.expected,unit:"V",timeUnit:"s",hold:1,kind:"confirm",ticket:input.project+".control1.1",
    path:"east",posts:[{path:"v",index:1,validThrough:105}],key:"1",exact:"1/3"};
  const work={signal,taskId:"control1",role:input.role,attempt:1,input:"",inputs:[],until:109,costLimitMicros:20,effect:"read"};
  const schema={op:{},project:{},role:{},readOnly:{},taskId:{},leaseSeconds:{},key:{},attempt:{},result:{},costMicros:{},success:{},
    signal:{type:"boolean"},signalGuard:{type:"object",properties:{expected:{},cap:{}}}};
  const jobs:Record<string,unknown>[]=[];
  const tools=async()=>[{name:"work_project",inputSchema:{properties:schema}}];
  const fixture=(item:object)=>({tools,call:async(name:string,cmd:Record<string,unknown>)=>{
    jobs.push(cmd);
    return {structuredContent:{projectId:input.project,replayed:false,state:"running",change:{
      type:"claimed",taskId:"control1",attempt:1},work:item}};
  }});
  const approve={key:"1",exact:"1/3",evidence:"ref_1",costMicros:3};
  let callbacks=0;
  const adapt=()=>{callbacks++;return approve;};
  const opts={now:()=>100};
  expect(await runSignalJobs({...fixture(work),tools:async()=>[]},input,adapt,opts)).toMatchObject({status:"stopped",calls:0});
  expect(await runSignalJobs(fixture(work),{...input,tasks:["a","a"]},adapt,opts)).toMatchObject({reason:"check_assignment",calls:0});
  const cancel=new AbortController();
  cancel.abort();
  expect(await runSignalJobs(fixture(work),input,adapt,{...opts,signal:cancel.signal})).toMatchObject({status:"paused",calls:0});
  expect(jobs).toEqual([]);
  for(const item of [{...work,until:100},{...work,costLimitMicros:26},{...work,input:"private context"},
    {...work,effect:"external"},{...work,signal:{...signal,key:"0"}},{...work,signal:{...signal,ticket:"other"}},
    {...work,signal:{...signal,posts:[{path:"v",index:1,validThrough:99}]}}]){
    expect(await runSignalJobs(fixture(item),input,adapt,opts)).toMatchObject({status:"stopped",calls:1});
  }
  expect(callbacks).toBe(0);
  for(const cb of [()=>({...approve,costMicros:21}),()=>({...approve,exact:"0.3333"}),
    ()=>({...approve,notes:"sensitive"}),()=>{throw Error("sensitive");}]){
    const result=await runSignalJobs(fixture(work),input,cb,opts);
    expect(result).toMatchObject({status:"stopped",calls:1,unresolvedMicros:20});
    expect(JSON.stringify(result)).not.toMatch(/sensitive|ref_1|1\/3/);
  }
  expect(jobs.every(q=>q.op==="claim"&&q.signal===true&&q.readOnly===true)).toBe(true);
});
