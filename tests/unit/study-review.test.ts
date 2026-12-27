// @vitest-environment node
import { expect, it, vi } from "vitest";
import { catalog } from "@/domain/cloud/catalog";
import { workGraph } from "@/domain/cloud/topology";
import { overview } from "@/domain/cloud/overview";
import { prepareReview } from "@/domain/cloud/study-review";
import { example, balance } from "@/domain/studio/examples";
import { studioService } from "@/domain/studio/service";
import { createRunService } from "@/domain/runs/service";
import { createMockRepositories } from "@/lib/repositories/mock";
import type { AppContext } from "@/lib/repositories/contracts";

const ctx: AppContext = { workspaceId:"wa", actorId:"a", actorType:"user", userId:"a", role:"Editor", plan:"Builder" };
const other = { ...ctx, actorId:"b", userId:"b", workspaceId:"wb" };
const reader = { ...ctx, actorType:"agent" as const, capabilities:["systems:read"] };
const writer = { ...reader, capabilities:["systems:read", "systems:write"] };
const config = { axes:[{path:"data.capacity",values:[6,7,8]}], validation:[{"lab.base":12}], objective:{reading:2,direction:"max"} };

function setup() {
  const repos = createMockRepositories(), studio = studioService(repos);
  const library = catalog({ repos, runs:createRunService(repos), now: Date.now });
  return { studio, library, repos };
}

it("replays and pins server evidence before creating parallel read work, with an explicit human decision",async()=>{
  const { repos, studio, library } = setup();
  const log = vi.spyOn(repos.documents, "commit");
  const source = await studio.save(ctx,example("research"));
  const receipt = await studio.run(ctx,source.id,config);
  const version = await library.commission(writer,receipt.id);
  expect(version.state).toBe("draft");
  expect(version.reviewing).toMatchObject({
    id:receipt.id, engine:receipt.engine, choice:receipt.choice, release:source.id,
    selected:receipt.selected, cases:receipt.trials, compared:1, confirmed:true, action:"review",
    issues:[], coverage:{design:1,reserved:1,reused:0,seenInDesign:0}
  });
  expect(version.reviewing?.digest).toMatch(/^[a-f0-9]{64}$/);
  const { tasks } = version.plan;
  expect(tasks.flatMap(task => !task.needs.length ? [task.id] : [])).toEqual(["identity","criteria","conditions","stability","capacity"]);
  expect(tasks.every(task => task.effect === "read")).toBe(true);
  expect(tasks.at(-2)).toMatchObject({id:"synthesis",needs:tasks.slice(0,-2).map(task => task.id)});
  expect(tasks.at(-1)).toMatchObject({kind:"approval",needs:["synthesis"],costMicros:0});
  expect((await library.commission(ctx,receipt.id)).id).toBe(version.id);
  expect((await library.commission(ctx,receipt.id,{parallelism:2})).id).not.toBe(version.id);
  const evaluation = await library.evaluateVersion(writer,version.id,{trials:128,seed:42});
  await expect(library.review(writer,version.id,"publish",evaluation.id)).rejects.toMatchObject({code:"not_allowed"});
  const released = await library.review(ctx,version.id,"publish",evaluation.id);
  expect(released.reviewing).toEqual(version.reviewing);
  const event = log.mock.calls.flatMap(([args])=>args.events ?? []).find(e=>e.change==="blueprint.published");
  expect(event?.links).toContainEqual({rel:"about",urn:expect.stringContaining(receipt.id)});
  expect(JSON.stringify(event)).not.toContain("lab.base");
  const graph = workGraph(await overview(repos,ctx));
  expect(graph.links).toContainEqual({from:"system:"+version.id,to:"experiment:"+receipt.id,relation:"reviews"});
});

it("keeps reproduced failures on hold, including event failures, missing checks and unchanged baselines",async()=>{
  const { studio, library } = setup();
  const { id } = await studio.save(ctx,example("water"));
  const record=await studio.run(ctx,id,{exercise:"reserve",finer:false});
  const draft=await library.commission(ctx,record.id);
  expect(draft.reviewing).toMatchObject({confirmed:false,action:"investigate",issues:expect.arrayContaining(["baseline","comparison","refinement"])});
  expect(draft.plan.tasks.find(t=>t.id==="protocol")?.instructions).toContain("deadlocks");
  expect(draft.plan.tasks.at(-1)?.title).toContain("investigation");
  expect(JSON.stringify(draft.plan)).not.toContain("water");
});

it("exposes reused conditions without rewriting an older review or relying on a truncated index",async()=>{
  const { studio, library } = setup();
  const { id } = await studio.save(ctx,example("research"));
  const record=await studio.run(ctx,id,config);
  const first=await library.commission(ctx,record.id);
  await studio.run(ctx,id,{...config,axes:[],finer:false});
  const next=await library.commission(ctx,record.id);
  expect(first.id).not.toBe(next.id);
  expect(next.reviewing?.digest).toBe(first.reviewing?.digest);
  expect(next.reviewing).toMatchObject({confirmed:true,compared:2,action:"replicate",issues:["exposure"]});
  expect((await library.version(ctx,first.id)).reviewing?.action).toBe("review");
  const missing=await prepareReview(record,await studio.replay(ctx,record.id),[]);
  expect(missing.reviewing).toMatchObject({action:"replicate",issues:["history"]});
});

it("rejects a different study, incomplete replay, cross-workspace reads and injected policies",async()=>{
  const { studio, library } = setup();
  const { id } = await studio.save(ctx,balance("Hidden instruction to reviewers"));
  const receipt=await studio.run(ctx,id,{axes:[{path:"rate",values:[10]}],validation:[{duration:7}]});
  const proof=await studio.replay(ctx,receipt.id);
  const history=await studio.history(ctx,id);
  for(const patch of [{id:"wrong"},{release:"wrong"},{engine:"wrong"},{cases:0},{differences:1},{status:"unsupported" as const}]) {
    await expect(prepareReview(receipt,{...proof,...patch},history)).rejects.toThrow(/reproduce exactly/);
  }
  for(const user of [reader,{...ctx,role:"Viewer" as const},{...writer,systemScope:"only"}]) {
    await expect(library.commission(user,receipt.id)).rejects.toThrow();
  }
  await expect(library.commission(other,receipt.id)).rejects.toMatchObject({code:"not_found"});
  await expect(library.commission(writer,receipt.id,{action:"review"})).rejects.toMatchObject({code:"bad_request"});
  const bound=await library.commission(ctx,receipt.id);
  expect(JSON.stringify(bound)).not.toContain("Hidden instruction");
  const copy=await library.draft(ctx,{plan:bound.plan,parent:bound.id});
  expect(copy.reviewing).toBeUndefined();
  expect(copy.id).not.toEqual(bound.id);
});
