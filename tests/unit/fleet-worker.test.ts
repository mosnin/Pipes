// @vitest-environment node
import { expect, it, vi } from "vitest";
import { handle, tick } from "../../workers/fleet";
import { connect, target, type Data, type Env } from "../../workers/fleet/transport";
import { perform, type Packet } from "../../workers/fleet/perform";

const env: Env = {
  FABRIC_MCP_URL: "https://fabric1.si/api/mcp", FABRIC_WORKER_TOKEN: "test-only-worker-grant",
  DISPATCH_SECRET: "x".repeat(36), FLEET_ROLE: "Reader",
  OPENAI_API_KEY: "test-only-model-grant", OPENAI_MODEL: "fixture",
  INPUT_MICROS_PER_MILLION: "1000000", OUTPUT_MICROS_PER_MILLION: "3000000"
};
const project = "prj_" + "2".repeat(32);
const packet = (fields: Data = {}): Packet => ({
  taskId: "Test", attempt: 1, effect: "read", role: "Reader", instructions: "Summarize the change",
  until: Date.now() + 160000, costLimitMicros: 10000, skills: [], ...fields
});
const req = (path: string, data?: Data, key = env.DISPATCH_SECRET, kind = "application/json") =>
  new Request("https://worker.test" + path, {
    method: data ? "POST" : "GET", headers: { authorization: "Bearer " + key, "content-type": kind },
    body: data ? JSON.stringify(data) : undefined
  });
const wave = { project, key: "wave-1", count: 1 };

it("serves a fixed synthetic comparison with no credentials or external calls, closing private routes", async () => {
  const net = vi.fn();
  const a = await (await handle(req("/v1/example"), {}, net)).json();
  expect(a).toMatchObject({ simulated: true, model: "fabric-scheduler-v2" });
  expect(a.results.map((r: Data) => r.samples)).toEqual([48, 48, 48]);
  expect(a.results[0].p95Ms).toBeGreaterThan(a.results[2].p95Ms);
  expect(await (await handle(req("/v1/example"), env, net)).json()).toEqual(a);
  expect((await handle(req("/v1/queue"), {}, net)).status).toBe(503);
  expect((await handle(req("/v1/queue", undefined, "invalid"), env, net)).status).toBe(401);
  expect((await handle(req("/v1/queue"), { ...env, FABRIC_WORKER_TOKEN: env.DISPATCH_SECRET }, net)).status).toBe(503);
  expect((await handle(req("/v1/queue?role=Admin"), env, net)).status).toBe(400);
  expect((await handle(req("/v1/dispatch", wave, undefined, "text/plain"), env, net)).status).toBe(415);
  expect((await handle(req("/v1/dispatch", { ...wave, key: "a".repeat(5000) }), env, net)).status).toBe(413);
  for (const bad of [{ count: 0 }, { count: 3 }, { key: "x\ny" }, { role: "Admin" }, { op: "approve" }, { url: "other" }]) {
    expect((await handle(req("/v1/dispatch", { ...wave, ...bad }), env, net)).status).toBe(400);
  }
  expect(net).not.toHaveBeenCalled();
});

it("uses a private identity binding for the managed gateway and observes Retry-After", async () => {
  for (const url of ["http://fabric1.si/api/mcp", "https://admetos.si/mcp", "https://admetos.si/mcp/acme?role=foo", "https://fabric1.si/internal"]) {
    expect(() => target({ FABRIC_MCP_URL: url })).toThrow();
  }
  const send = vi.fn(async (request: Request) => {
    expect(request.redirect).toBe("error");
    expect(request.headers.get("authorization")).toBe("Bearer short-lived-managed");
    expect((await request.json()).params).toMatchObject({ name: "admetos_call", arguments: {
      name: "pipes_project_queue", arguments: { readOnly: true, role: "Reader" }
    } });
    return new Response(null, { status: 429, headers: { "retry-after": "43" } });
  });
  const result = await handle(req("/v1/queue"), {
    ...env, FABRIC_MCP_URL: "https://admetos.si/mcp/fixture",
    CREDENTIALS: { fetch: async () => Response.json({ access_token: "short-lived-managed" }) }
  }, send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(result.status).toBe(429);
  expect(result.headers.get("retry-after")).toBe("43");
  expect(await result.json()).toEqual({ error: "backoff", retryAfter: 43 });
});

it("will not execute a claim with a different effect, role, expiry or project", async () => {
  for (const work of [packet({ effect: "external" }), packet({ runId: "child" }), packet({ toolkit: "github" }), packet({ role: "Other" }),
    packet({ until: Date.now() }), packet({ costLimitMicros: -3 }), packet({ taskId: "bad key" })]) {
    const send = vi.fn(async () => Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: {
      projectId: project, state: "running", work, replayed: false
    } } }));
    const result = await handle(req("/v1/dispatch", wave), env, send);
    expect(result.status).toBe(207);
    expect(await result.json()).toMatchObject({ items: [{ status: "deferred", error: "invalid_claim" }] });
    expect(send).toHaveBeenCalledTimes(1);
  }
});

it("preflights available context, time and cost and fails closed without provider prices", async () => {
  const send = vi.fn();
  for (const fields of [{ costLimitMicros: 100 }, { input: "a".repeat(24000) }, { input: "password=fixture1234" }, { until: Date.now() + 20000 }]) {
    expect(await perform(env, send, packet(fields), [], "fixture")).toMatchObject({ success: false, costMicros: 0 });
  }
  await expect(perform({ ...env, INPUT_MICROS_PER_MILLION: undefined }, send, packet(), [], "fixture")).rejects.toThrow("invalid_configuration");
  expect(send).not.toHaveBeenCalled();
});

it("constrains the provider, counts real usage and withholds a potentially sensitive reply", async () => {
  const run = async (result: string) => perform(env, async (request) => {
    expect(request.url).toBe("https://api.openai.com/v1/responses");
    expect(request.headers.get("authorization")).toBe("Bearer test-only-model-grant");
    const data = await request.json();
    expect(data.store).toBe(false);
    expect(data.tools).toBeUndefined();
    expect(data.input).not.toContain(project);
    return Response.json({ status: "completed", usage: { input_tokens: 111, output_tokens: 45, input_tokens_details: { cached_tokens: 30 } },
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ result, success: true }) }] }] });
  }, packet({ project }), [], "fixture");
  expect(await run("Review the change")).toEqual({ success: true, result: "Review the change", costMicros: 246, usage: { inputTokens: 111, outputTokens: 45, cachedTokens: 30 } });
  const withheld = await run("apiKey=synthetic-example");
  expect(withheld).toMatchObject({ success: false, costMicros: 246 });
  expect(withheld.result).not.toContain("synthetic-example");
  expect(await perform(env, async () => new Response(null, { status: 429 }), packet(), [], "fixture")).toMatchObject({ success: false, costMicros: 0 });
  expect(await perform(env, async () => { throw Error("missing receipt"); }, packet(), [], "fixture")).toMatchObject({ success: false, costMicros: 10000 });
});

it("supports text-only JSON-RPC responses and rejects mismatched calls", async () => {
  const call = await connect(env, async () => Response.json({ id: 1, jsonrpc: "2.0",
    result: { content: [{ type: "text", text: JSON.stringify({ ready: [], due: [] }) }] } }));
  expect(await call("project_queue", {})).toMatchObject({ ready: [] });
  await expect(call("project_queue", {})).rejects.toThrow("tool_refused");
});

it("preserves the server's write limit even inside a successful JSON-RPC response", async () => {
  const send = vi.fn(async () => Response.json({ jsonrpc: "2.0", id: 1, result: {
    isError: true, structuredContent: { code: "RATE_LIMITED", retryAfterSeconds: 23 }
  } }));
  const result = await handle(req("/v1/dispatch", wave), env, send);
  expect(result.status).toBe(207);
  expect(result.headers.get("retry-after")).toBe("23");
  expect(await result.json()).toMatchObject({ items: [{ status: "deferred", error: "backoff", retryAfter: 23 }] });
  expect(send).toHaveBeenCalledTimes(1);
});

it("requires explicit opt-in, synchronizes overdue work and shares a fixed slot limit across projects", async () => {
  const second = "prj_" + "c".repeat(32);
  const third = "prj_" + "d".repeat(32);
  const seen: string[] = [];
  let synced = false;
  const send = vi.fn(async (request: Request) => {
    const { id, params: { name, arguments: args } } = await request.json();
    expect(args.readOnly || args.op === "sync").toBe(true);
    const result = (structuredContent: Data) => Response.json({ id, jsonrpc: "2.0", result: { structuredContent } });
    if (name === "project_queue") return result(synced ? {
      ready: [{ id: project }, { id: second }, { id: third }], due: []
    } : { ready: [], due: [project] });
    if (args.op === "sync") { synced = true; return result({ projectId: project }); }
    expect(args.op).toBe("claim");
    seen.push(args.project);
    return result({ projectId: args.project, state: "running", replayed: true });
  });
  expect(await tick(100, env, send)).toEqual({ disabled: true });
  expect(send).not.toHaveBeenCalled();
  const output = await tick(100, { ...env, ALLOW_AUTONOMOUS_READS: "true" }, send);
  expect(output).toMatchObject({ synced: 1, projects: 2, slots: 2, reported: 0, deferred: 0 });
  expect(seen).toEqual([project, second]);
  expect(JSON.stringify(output)).not.toContain(project);
});

it("binds a managed mandate to the credential source and refuses incompatible destinations", async () => {
  const mandate = "mnd_" + "x".repeat(26);
  const outbound: Data[] = [];
  const send = async (request: Request) => {
    const { id, params } = await request.json();
    outbound.push(params.arguments);
    return Response.json({ jsonrpc: "2.0", id, result: { structuredContent: { ready: [] } } });
  };
  const config = { ...env, FABRIC_MCP_URL: "https://admetos.si/mcp/fixture",
    CREDENTIALS: { fetch: async () => Response.json({ access_token: "short-lived-managed", mandate }) } };
  const session = await connect(config, send);
  await session("project_queue", { readOnly: true });
  expect(outbound).toEqual([{ name: "pipes_project_queue", mandate, arguments: { readOnly: true } }]);
  await expect(connect({ ...env, FABRIC_MANDATE_ID: mandate }, send)).rejects.toThrow("invalid_configuration");
  await expect(connect({ ...config, FABRIC_MANDATE_ID: "mnd_" + "a".repeat(26) }, send)).rejects.toThrow("credential_unavailable");
  expect(outbound).toHaveLength(1);
});

it("constrains routing to declared labels and accounts for rejected decisions", async () => {
  const routes = ["billing", "technical", "unclear"];
  for (const route of [undefined, null, "unexpected", "billing"]) {
    const receipt = await perform(env, async (request: Request) => {
      const body = await request.json();
      expect(body.text.format.schema.properties.route.enum).toEqual([...routes, null]);
      expect(body.text.format.schema.required).toContain("route");
      expect(JSON.parse(body.input).task.routes).toEqual(routes);
      return Response.json({ status: "completed", usage: { input_tokens: 101, output_tokens: 23 },
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ route, result: "Evidence", success: true }) }] }] });
    }, packet({ routes }), [], "example");
    expect(receipt).toMatchObject({ success: route === "billing", costMicros: 170, usage: { inputTokens: 101, outputTokens: 23 } });
    expect(receipt.route).toBe(route === "billing" ? route : undefined);
  }
});

it("acknowledges a route vote beyond the old attempt cap and distinguishes a split from a lost receipt", async () => {
  for (const type of ["vote_recorded", "no_majority", "completed"]) {
    const send = vi.fn(async (request: Request) => {
      const json = await request.json();
      if (!json.params) return Response.json({ status: "completed", usage: { input_tokens: 101, output_tokens: 23 },
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ route: "billing", result: "Evidence", success: true }) }] }] });
      const args = json.params.arguments;
      const result = (structuredContent: Data) => Response.json({ id: json.id, jsonrpc: "2.0", result: { structuredContent } });
      if (args.op === "claim") return result({ projectId: project, state: "running", replayed: false,
        work: packet({ voteLimit: 5, attempt: 6, routes: ["billing", "technical", "request"] }) });
      expect(args).toMatchObject({ op: "report", project, taskId: "Test", attempt: 6, route: "billing" });
      return result({ projectId: project, change: { taskId: "Test", attempt: 6, type } });
    });
    const response = await handle(req("/v1/dispatch", wave), env, send);
    expect(await response.json()).toMatchObject({ items: [{ status: type === "completed" ? "reported" : type }] });
  }
});

it("passes only the placement context of a nested task to a bound performer", async () => {
  const instance = { path: "methods.replicate", names: ["Methods", "Blind replication"], task: "review" };
  const work = packet({ instance: { ...instance, version: "private-source", siblings: ["withheld"] }, inputs: [{result:"Question"}] });
  let body = "";
  const receipt = await perform({ ...env, PERFORMER: { fetch: async request => {
    body = await request.text();
    return Response.json({ success:true, costMicros:50, result:"Independent answer" });
  }} }, vi.fn(), work, [], "test");
  expect(JSON.parse(body).task).toMatchObject({ instance, inputs:work.inputs });
  expect(body).not.toMatch(/private-source|withheld/);
  expect(receipt).toMatchObject({success:true, costMicros:50});
});

it("follows a bounded number of reserved review pages before taking leases",async()=>{
  const pages:unknown[]=[];
  const send=vi.fn(async(request:Request)=>{
    const {id,params:{name,arguments:args}}=await request.json();
    expect(name).toBe("project_queue");
    expect(args.readOnly).toBe(true);
    pages.push(args.cursor);
    return Response.json({id,jsonrpc:"2.0",result:{structuredContent:{
      ready:[],due:[],more:true,cursor:"page-"+pages.length
    }}});
  });
  expect(await tick(101,{...env, ALLOW_AUTONOMOUS_READS:"true"},send)).toMatchObject({projects:0,slots:0});
  expect(pages).toEqual([undefined,"page-1","page-2"]);
});

it("limits review context to allocated inputs and return types, and bills malformed replies",async()=>{
  const detail={round:2,limit:3,side:"review",field:"audit.score",type:"number",answer:"part3_t1"};
  const work=packet({feedback:[{...detail,threshold:80,path:"private-origin",expected:"sensitive-answer"}],
    inputs:[{id:"part3_t1",output:"Claim"}]});
  const judge=async(result:string)=>{
    let body="";
    const receipt=await perform({...env,PERFORMER:{fetch:async req=>{
      body=await req.text();
      return Response.json({success:true,result,costMicros:62});
    }}},vi.fn(),work,[],"test");
    expect(JSON.parse(body).task.feedback).toEqual([detail]);
    expect(body).not.toMatch(/threshold|private-origin|sensitive-answer/);
    return receipt;
  };
  expect(await judge('{"audit":{"score":79}}')).toMatchObject({success:true,costMicros:62});
  for(const bad of ['{"audit":{"score":"79"}}','{"audit":{"score":13,"score":79}}','no score']) {
    expect(await judge(bad)).toEqual({success:false,costMicros:62,result:"Review is missing its typed result."});
  }
});
