// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { convexWorld } from "../support/convex-world";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
import { activity, overview, queue, reviews } from "@/domain/cloud/overview";
import { neighborhood, workGraph } from "@/domain/cloud/topology";
import { graphNeighbors, projection, syncProjection } from "@/lib/cloud/aura";
import { createSwitchService } from "@/domain/rails/switches";
import { createRunService } from "@/domain/runs/service";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const fixture = async () => {
  const { repos, owner, other, t } = await convexWorld();
  let clock = Date.now();
  const runtime = { repos, runs: createRunService(repos), now: () => clock };
  const library = catalog(runtime);
  const jobs = projects(runtime);
  const version = await library.draft(owner, { plan: {
    name: "Synthetic audit", goal: "Review a fixture",
    tasks: [{ id: "look", title: "Read", role: "Reader", failureRate: 0 }, { id: "check", title: "Review", kind: "approval", needs: ["look"], costMicros: 0, failureRate: 0 }]
  } });
  const report = await library.evaluateVersion(owner, version.id);
  await library.review(owner, version.id, "publish", report.id);
  const { id } = await jobs.start(owner, version.id, "Restricted text", "launch");
  return { id, owner, other, jobs, repos, t, now: () => clock, tick: (ms: number) => { clock += ms; } };
};

describe("Convex fleet", () => {
  it("dispatches once, exposes expired leases, and removes completed work from all active queues", async () => {
    const { id, owner, other, jobs, repos, now, tick } = await fixture();
    expect((await queue(repos, other, now())).ready).toHaveLength(0);
    expect((await queue(repos, owner, now(), "NoRole")).ready).toHaveLength(0);
    expect((await queue(repos, owner, now(), "Reader")).ready).toMatchObject([{ id, roles: ["Reader"] }]);
    const claims = await Promise.all(Array.from({ length: 12 }, (_, i) => jobs.execute(owner, id, { op: "claim", leaseSeconds: 15 }, "take-" + i)));
    expect(claims.filter((x) => x.work)).toHaveLength(1);
    expect(await queue(repos, owner, now())).toEqual({ ready: [], due: [], more: false });
    // Follow the lease issued by database time even when a cold CI worker takes a second to load.
    tick(claims.find((c) => c.work)!.work!.until! - now() + 1);
    expect((await queue(repos, owner, now())).due).toEqual([id]);
    await jobs.execute(owner, id, { op: "sync" }, "check-expiry");
    const attempt = await jobs.execute(owner, id, { op: "claim", role: "Reader" }, "second");
    expect(attempt.work?.attempt).toBe(2);
    await jobs.execute(owner, id, { op: "report", taskId: "look", attempt: 2, success: true, costMicros: 0, result: "Private receipt" }, "done");
    expect((await reviews(repos, owner)).items).toMatchObject([{ project: id, id: "check" }]);
    expect((await reviews(repos, other)).items).toEqual([]);
    expect(JSON.stringify(await activity(repos, owner))).not.toMatch(/Restricted text|Private receipt/);
    await jobs.execute(owner, id, { op: "decide", taskId: "check", approve: true, result: "OK" }, "approve");
    expect((await reviews(repos, owner)).items).toEqual([]);
    expect((await queue(repos, owner, now() + 1e7)).due).toEqual([]);
    expect((await overview(repos, owner)).projects).toMatchObject([{ id, state: "completed" }]);
  });

  it("projects opaque IDs, bounds traversal and intersects graph results with current permissions", async () => {
    const { repos, owner, other, id } = await fixture();
    const graph = workGraph(await overview(repos, owner));
    const focus = "project:" + id;
    expect(neighborhood(graph, focus, 2)?.links.length).toBe(2);
    expect(neighborhood(graph, focus, 2, 2)?.more).toBe(true);
    expect(neighborhood(workGraph(await overview(repos, other)), focus)).toBeNull();
    const key = "synthetic".repeat(5);
    const scoped = projection(graph, owner.workspaceId, key);
    const reversed = projection({ nodes: [...graph.nodes].reverse(), links: [...graph.links].reverse() }, owner.workspaceId, key);
    expect(reversed.version).toBe(scoped.version);
    expect(JSON.stringify(scoped)).not.toMatch(/Restricted text|Synthetic audit|sys_|prj_|bp_/);
    expect(projection(graph, other.workspaceId, key).nodes).not.toEqual(scoped.nodes);
    const config = { url: "https://example.test", user: "test", password: "test", key };
    const response = (row: unknown[]) => async () => Response.json({ data: { values: [row] } });
    const result = await graphNeighbors(config, graph, owner.workspaceId, focus, response([100, scoped.nodes.map((n) => n.id)]));
    expect(result?.keys).toEqual([graph.links.find((l) => l.to === focus)?.from]);
    await expect(syncProjection(config, graph, owner.workspaceId, 100, response([]))).rejects.toThrow("newer graph");
    await expect(syncProjection(config, graph, owner.workspaceId, 100, response([scoped.version]))).resolves.toMatchObject({ at: 100, objects: graph.nodes.length });
  });
});

it("finds a specialist beyond 500 unrelated offers and isolates roles, due work and workspace", async () => {
  const { repos, owner, other, t } = await convexWorld();
  const kind = "cloud_task_queue";
  const workspaceId = owner.workspaceId;
  const item = (i: number, role: string, readOnly: boolean, due: number) => ({
    kind, id: "test-" + i, workspaceId, refId: "ready",
    data: { id: "test-" + i, roles: [role], readRoles: readOnly ? [role] : [], nextCheck: due, updatedAt: i, rev: 1 }
  });
  for (let start = 0; start < 512; start += 64) {
    const [head, ...inserts] = Array.from({ length: 64 }, (_, j) => item(start + j, "Writer", false, 8000));
    expect(await repos.documents.commit({ put: { ...head, expectedRev: -1 }, inserts })).toMatchObject({ ok: true });
  }
  await repos.documents.put(item(512, "Auditor", true, 7000));
  await repos.documents.put(item(513, "Specialist", false, 5000));
  const found = await queue(repos, owner, 6000, "Auditor", 5, true);
  expect(found).toMatchObject({ ready: [{ id: "test-512" }], due: ["test-513"], more: false });
  expect(await queue(repos, other, 8000)).toEqual({ ready: [], due: [], more: false });
  expect((await queue(repos, owner, 6000, "Writer", 1)).more).toBe(true);
  expect((await queue(repos, owner, 6000, "Writer", 1, true)).ready).toEqual([]);
  const observation=item(514,"Writer",true,8400);
  await repos.documents.put({...observation,data:{...observation.data,roles:[],readRoles:[],measurementRoles:["Writer"]}});
  expect((await queue(repos,owner,6000,"Writer",1,true,true)).ready).toMatchObject([{id:"test-514",roles:["Writer"]}]);
  expect((await queue(repos,owner,6000,"Writer",1,true)).ready).toEqual([]);
  expect((await queue(repos,other,6000,"Writer",1,true,true)).ready).toEqual([]);
  await repos.documents.put({...observation,refId:"closed"});
  expect((await queue(repos,owner,6000,undefined,1,true,true)).ready).toEqual([]);
  await repos.documents.put({ ...item(512, "Auditor", true, 7000), refId: "closed" });
  await repos.documents.remove(kind, "test-513");
  expect(await queue(repos, owner, 7000, "Auditor", 1, true)).toEqual({ ready: [], due: [], more: false });
}, 30_000);

it("indexes turn work independently and commits choices with duty history inside Convex",async()=>{
  const {repos,owner,other}=await convexWorld();
  const runtime={repos,runs:createRunService(repos),now:Date.now};
  const library=catalog(runtime),jobs=projects(runtime);
  const {turnPlan}=await import("@/domain/cloud/turn-plan");
  const plan=turnPlan({slots:2,lanes:[{source:"left",batch:1},{source:"right",batch:1}],cadence:1,
    fixed:[],control:[2],start:0,unit:"s",outcomes:["fail","pass","pass","unknown"]});
  const version=await library.draft(owner,{plan});
  const report=await library.evaluateVersion(owner,version.id,{trials:192});
  await library.review(owner,version.id,"publish",report.id);
  const {id}=await jobs.start(owner,version.id,"Private forecast","launch");
  const get=async()=>queue(repos,owner,Date.now(),undefined,5,true,false,undefined,true);
  expect((await queue(repos,owner,Date.now())).ready).toEqual([]);
  expect((await get()).ready).toMatchObject([{id,roles:["Intake"]}]);
  expect((await queue(repos,other,Date.now(),undefined,5,true,false,undefined,true)).ready).toEqual([]);
  const first=await jobs.execute(owner,id,{op:"claim",turn:true},"in");
  expect(first.work?.turn).toMatchObject({prefix:"",owner:"outside"});
  const observed={ticket:first.work!.turn!.ticket,lane:0,evidence:"request_1"};
  const send={op:"report",taskId:"turn_1",attempt:1,success:true,result:JSON.stringify(observed),costMicros:8};
  await jobs.execute(owner,id,send,"outside");
  expect((await jobs.execute(owner,id,send,"outside")).replayed).toBe(true);
  expect((await get()).ready).toEqual([]);
  expect((await jobs.execute(owner,id,{op:"claim",turn:true},"blocked")).work).toBeUndefined();
  const grant=await repos.agentTokens.create({workspaceId:owner.workspaceId as Id<"workspaces">,name:"Dispatcher",
    createdByUserId:owner.userId,tokenHash:"test-dispatch",tokenPreview:"test",capabilities:["runs:write","runs:read"]});
  const agent={...owner,actorType:"agent" as const,actorId:grant.id,capabilities:["runs:write","runs:read"]};
  const offers=await queue(repos,agent,Date.now(),"Dispatcher",5,true,false,undefined,true);
  expect(offers.ready).toMatchObject([{id,roles:["Dispatcher"]}]);
  expect(offers.ready[0]).not.toHaveProperty("restrictions");
  const {work}=await jobs.execute(agent,id,{op:"claim",turn:true,role:"Dispatcher"},"out");
  expect(work).toMatchObject({input:"",inputs:[],turn:{prefix:"A",choices:[{lane:1,kept:1}]}});
  const result=(lane:number)=>({...send,taskId:"turn_2",result:JSON.stringify({ticket:work!.turn!.ticket,lane,evidence:"reply_2"})});
  await expect(jobs.execute(agent,id,result(0),"reply")).rejects.toThrow();
  await jobs.execute(agent,id,result(1),"reply");
  const gate={op:"decide",taskId:"review",approve:true,result:"Ready"};
  await expect(jobs.execute(owner,id,gate,"review")).rejects.toThrow();
  const record=await jobs.detail(owner,id);
  expect(record.project.work.turn_2.turn).toEqual({lane:1,evidence:"reply_2"});
  expect(record.info).toMatchObject({reviews:["review"],spent:16});
  expect(record.project.work.transcript.result).toBeUndefined();
  expect((await get()).ready).toEqual([]);
},45000);

it("checks a grant again inside a lease transaction and journals replay exactly once", async () => {
  const { id, repos, t, owner, jobs } = await fixture();
  const workspaceId = owner.workspaceId as Id<"workspaces">;
  const token = await repos.agentTokens.create({ workspaceId, name: "Reviewer", createdByUserId: owner.userId,
    tokenHash: "local-test", tokenPreview: "test", capabilities: ["runs:write"] });
  const worker = { ...owner, actorId: token.id, actorType: "agent" as const, capabilities: ["runs:write"] };
  const take = () => jobs.execute(worker, id, { op: "claim" }, "claim-key");
  expect((await take()).work?.taskId).toBe("look");
  expect((await take()).replayed).toBe(true);
  await expect(jobs.execute(worker, id, { op: "sync" }, "claim-key")).rejects.toMatchObject({ code: "conflict" });
  const grant = { workspaceId, userId: owner.userId, tokenId: token.id };
  expect(await repos.agentTokens.change({ ...grant, change: { action: "pause", revision: 0 } })).toBe("changed");
  await expect(take()).rejects.toMatchObject({ code: "not_allowed" });
  await expect(jobs.execute(worker, id, { op: "report", taskId: "look", attempt: 1,
    success: true, result: "Ignored", costMicros: 1 }, "paused")).rejects.toMatchObject({ code: "not_allowed" });
  expect(await repos.agentTokens.change({ ...grant, change: { action: "resume", revision: 1 } })).toBe("changed");
  expect((await take()).replayed).toBe(true);
  await repos.agentTokens.revoke(token.id);
  await expect(take()).rejects.toMatchObject({ code: "not_allowed" });
  await expect(jobs.execute(worker, id, { op: "report", taskId: "look", attempt: 1,
    success: true, result: "Ignored", costMicros: 1 }, "end")).rejects.toMatchObject({ code: "not_allowed" });
  const log = await t.run((ctx) => ctx.db.query("audit_events").withIndex("by_workspace_action",
    (q) => q.eq("workspaceId", workspaceId).eq("action", "project.claimed")).collect());
  expect(log).toHaveLength(1);
  expect(log[0].actorId).toBe(token.id);
  expect((await jobs.detail(owner, id)).info).toMatchObject({ rev: 1, active: 1, spent: 0 });
});

it("enforces an active Admetos installation, agent stop and member role at the project mutation", async () => {
  const { id, t, owner, jobs } = await fixture();
  const workspaceId = owner.workspaceId as Id<"workspaces">;
  const userId = owner.userId as Id<"users">;
  const worker = { ...owner, actorId: "admetos:reviewer", actorType: "agent" as const, capabilities: ["runs:write"] };
  const take = () => jobs.execute(worker, id, { op: "claim" }, "lease");
  await expect(take()).rejects.toMatchObject({ code: "not_allowed" });
  await t.run((ctx) => ctx.db.patch(workspaceId, { admetosOrgId: "org-test" }));
  expect((await take()).work?.taskId).toBe("look");
  await t.run((ctx) => ctx.db.insert("admetos_agent_blocks", { orgId: "org-test", agentId: "reviewer", reason: "revoked", at: Date.now() }));
  await expect(take()).rejects.toMatchObject({ code: "not_allowed" });
  const stop = () => jobs.execute(owner, id, { op: "cancel" }, "stop");
  const membership = await t.run((ctx) => ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) =>
    q.eq("workspaceId", workspaceId).eq("userId", userId)).unique());
  await t.run((ctx) => ctx.db.patch(membership!._id, { role: "Viewer" }));
  await expect(stop()).rejects.toMatchObject({ code: "not_allowed" });
  await t.run(async (ctx) => {
    await ctx.db.patch(membership!._id, { role: "Owner" });
    await ctx.db.patch(workspaceId, { admetosEndedAt: Date.now() });
  });
  await expect(stop()).rejects.toMatchObject({ code: "not_allowed" });
});

it("isolates a revoked worker, duplicate lease and invalid receipt while other batch entries commit", async () => {
  const { owner, jobs, id, repos } = await fixture();
  const token = await repos.agentTokens.create({ name: "Revoked", workspaceId: owner.workspaceId,
    createdByUserId: owner.userId, capabilities: ["runs:write"], tokenHash: "void", tokenPreview: "fixture" });
  await repos.agentTokens.revoke(token.id);
  const agent = { ...owner, actorType: "agent" as const, actorId: token.id, capabilities: ["runs:write"] };
  const claim = { op: "claim", role: "Reader" };
  const take = () => jobs.execute(owner, id, claim, "duplicate");
  const results = await Promise.all([
    jobs.execute(agent, id, claim, "duplicate").catch((e) => e.code),
    take(), take(),
    jobs.execute(owner, id, { op: "report", taskId: "look", attempt: 88, success: true, result: "bad", costMicros: 1 },
      "invalid").catch((e) => e.code)
  ] as const);
  expect(results[0]).toBe("not_allowed");
  expect(results[3]).toBe("conflict");
  expect(results.slice(1, 3).map((v) => v.replayed).sort()).toEqual([false, true]);
  expect((await jobs.detail(owner, id)).info).toMatchObject({ rev: 1, active: 1, spent: 0 });
  await createSwitchService(repos).set(owner.workspaceId, { scope: "workspace", targetId: owner.workspaceId, mode: "pause", setBy: owner.userId });
  await expect(take()).rejects.toMatchObject({ code: "kill_switch" });
  // A stop blocks handing out a work packet, including replay. In-flight results may still settle.
  const finish = await jobs.execute(owner, id, { op: "report", taskId: "look", attempt: 1, success: true,
    result: "Checked", costMicros: 3 }, "settle");
  expect(finish.rev).toBe(2);
});

it("pages past the worker's own reviews while retaining other jobs with the same role",async()=>{
  const { repos, owner, other } = await convexWorld();
  const { workspaceId } = owner;
  const role = "Support";
  const reserved = (i:number, mixed=false) => ({
    kind:"cloud_task_queue", id: "batch-"+i, workspaceId, refId:"ready",
    data:{ id:"batch-"+i,roles:[role],readRoles:[role],nextCheck:4000,updatedAt:10,rev:1,
      restrictions: {pools:[[owner.actorType+":"+owner.actorId]], jobs:[{role,read:true,avoid:[0]},
        ...(mixed?[{role,read:true,avoid:[]}]:[])]} }
  });
  const [head,...inserts] = Array.from({length:51},(_,i)=>reserved(i));
  expect(await repos.documents.commit({put:{...head,expectedRev:-1},inserts})).toMatchObject({ok:true});
  await repos.documents.put({...reserved(52,true),data:{...reserved(52,true).data,updatedAt:11}});
  const first = await queue(repos,owner,3000,role,1,true);
  expect(first).toMatchObject({ready:[],due:[],more:true,cursor:expect.any(String)});
  const next = await queue(repos,owner,3000,role,1,true,false,first.cursor);
  expect(next.ready.map(r=>r.id)).toEqual(["batch-52"]);
  expect(JSON.stringify(next)).not.toMatch(/restrictions|pools|avoid/);
  const third = await queue(repos,{...owner,actorId:"other"},3000,role,1,true);
  expect(third.ready).toHaveLength(1);
  expect(JSON.stringify(third)).not.toContain(owner.actorId);
  expect((await queue(repos,other,3000,role)).ready).toEqual([]);
},30_000);
