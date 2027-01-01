// @vitest-environment node
import { expect, it, vi } from "vitest";
import { catalog } from "@/domain/cloud/catalog";
import { workGraph } from "@/domain/cloud/topology";
import { overview } from "@/domain/cloud/overview";
import { craneSearch } from "@/domain/studio/examples/crane-search";
import { prepareReview } from "@/domain/cloud/study-review";
import { example, balance } from "@/domain/studio/examples";
import { coolingBench } from "@/domain/studio/calibration/bench";
import { studioService } from "@/domain/studio/service";
import { createRunService } from "@/domain/runs/service";
import { createMockRepositories } from "@/lib/repositories/mock";
import type { AppContext } from "@/lib/repositories/contracts";

const config = { axes:[{path:"data.capacity",values:[6,7,8]}], validation:[{"lab.base":12}], objective:{reading:2,direction:"max"} };

async function setup() {
  const repos = createMockRepositories(), studio = studioService(repos);
  const library = catalog({ repos, runs:createRunService(repos), now: Date.now });
  const user = await repos.users.provision({ externalId:"study-review", name:"Reviewer", email:"review@example.test" });
  const ctx: AppContext = { ...user, plan:"Builder" };
  const other = { ...ctx, actorId:"b", userId:"b", workspaceId:"wb" };
  const reader = { ...ctx, actorType:"agent" as const, capabilities:["systems:read"] };
  const capabilities = ["systems:read", "systems:design"];
  const grant = await repos.agentTokens.create({ workspaceId:ctx.workspaceId, createdByUserId:ctx.userId,
    tokenHash:"review-" + crypto.randomUUID(), tokenPreview:"study", name:"Study designer", capabilities });
  const writer = { ...reader, actorId:grant.id, capabilities };
  return { studio, library, repos, ctx, other, reader, writer };
}

it("replays and pins server evidence before creating parallel read work, with an explicit human decision",async()=>{
  const { repos, studio, library, ctx, writer } = await setup();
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
  const { studio, library, ctx } = await setup();
  const { id } = await studio.save(ctx,example("water"));
  const record=await studio.run(ctx,id,{exercise:"reserve",finer:false});
  const draft=await library.commission(ctx,record.id);
  expect(draft.reviewing).toMatchObject({confirmed:false,action:"investigate",issues:expect.arrayContaining(["baseline","comparison","refinement"])});
  expect(draft.plan.tasks.find(t=>t.id==="protocol")?.instructions).toContain("deadlocks");
  expect(draft.plan.tasks.at(-1)?.title).toContain("investigation");
  expect(JSON.stringify(draft.plan)).not.toContain("water");
});

it("exposes reused conditions without rewriting an older review or relying on a truncated index",async()=>{
  const { studio, library, ctx } = await setup();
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
  const { studio, library, ctx, reader, writer, other } = await setup();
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


it("routes the joint design to a separate read-only removal check before approval",async()=>{
  const {studio,library,ctx,writer}=await setup();
  const {id}=await studio.save(ctx,example("crane"));
  const record=await studio.run(ctx,id,craneSearch);
  const review=await library.commission(writer,record.id);
  expect(review.reviewing).toMatchObject({action:"review",confirmed:true,search:{evaluated:27,cost:6,frontier:2,changes:3}});
  const check=review.plan.tasks.find(t=>t.id==="coupling");
  expect(check).toMatchObject({effect:"read"});
  expect(JSON.stringify(check)).toContain("inspect_experiment");
  expect(review.plan.tasks.at(-2)?.needs).toContain("coupling");
  expect(review.plan.tasks.at(-1)?.kind).toBe("approval");
  expect(JSON.stringify(review.plan)).not.toMatch(/Overhead crane|plant\.drive/);
},60000);

it("assigns independent coverage and failure work without mistaking a confirmed sample for a full search",async()=>{
  const {studio,library,ctx,writer}=await setup();
  const source=await studio.save(ctx,example("pumping"));
  const inputs={design:[{peak:61}],validation:[{peak:63}],objective:{reading:3,direction:"max"}};
  const partial=await studio.run(ctx,source.id,{...inputs,synthesis:{priority:"risk",budget:15,seed:20,trials:16}});
  expect(partial.confirmed).toBe(true);
  const draft=await library.commission(writer,partial.id);
  expect(draft.reviewing).toMatchObject({action:"replicate",confirmed:true,issues:["exploration"],
    search:{total:"64",affordable:"54",evaluated:16,cost:15,budget:15,changes:3,shared:1,invalid:0}});
  expect(draft.plan.tasks.filter(t=>t.id==="alternatives" || t.id==="mission").map(t=>t.effect)).toEqual(["read","read"]);
  expect(draft.plan.tasks.at(-2)?.needs).toEqual(expect.arrayContaining(["alternatives","mission","conditions"]));
  expect(draft.plan.tasks.at(-1)?.kind).toBe("approval");
  expect(JSON.stringify(draft.plan)).not.toContain("Emergency water network");
  const full=await studio.run(ctx,source.id,{...inputs,validation:[{peak:62}],synthesis:{budget:15,trials:60}});
  const review=await library.commission(writer,full.id);
  expect(review.reviewing).toMatchObject({action:"review",issues:[],search:{frontier:2,cost:13,evaluated:54}});
},35000);

it("checks measurement provenance and whether the data distinguish the parameters before review",async()=>{
  const {studio,library,ctx,writer}=await setup();
  const {id}=await studio.save(ctx,example("cooling"));
  const record=await studio.run(ctx,id,coolingBench());
  const review=await library.commission(writer,record.id);
  expect(review.reviewing).toMatchObject({action:"review",confirmed:true,
    fit:{admissible:1,signals:2,stable:3,transferred:3,training:66,reserved:22},
    coverage:{traces:{reused:0,seenInDesign:0}}});
  expect(review.plan.tasks.at(-2)?.needs).toEqual(expect.arrayContaining(["readings","parameters"]));
  expect(review.plan.tasks.filter(t=>["readings","parameters"].includes(t.id)).every(t=>t.effect==="read")).toBe(true);
  const brief=JSON.stringify(review);
  for (const key of ["loop.removed","conductance","294.41","outlet","KWh"]) expect(brief).not.toContain(key);
  const alt=coolingBench(),sensor=alt.calibration!;
  alt.validation=[{load:37.99,speed:.9}];
  sensor.channels.reverse();
  for(const channel of sensor.channels) channel.tolerance*=40;
  for(const trace of sensor.traces) for(const r of trace) [r[1],r[2]]=[r[2],r[1]];
  sensor.traces.at(-1)![1][0]+=1e-12;
  const repeated=await studio.run(ctx,id,alt);
  const request=await library.commission(writer,repeated.id);
  expect(request.reviewing).toMatchObject({action:"replicate",confirmed:true,issues:expect.arrayContaining(["readings","distinction"]),
    coverage:{reused:0,seenInDesign:0,traces:{reused:1,seenInDesign:0}}});
  const next=coolingBench();
  next.validation=[];
  next.calibration!.traces[2]=next.calibration!.traces.pop()!;
  await studio.run(ctx,id,next);
  const again=await library.commission(writer,record.id);
  expect(again.reviewing).toMatchObject({action:"replicate",coverage:{traces:{reused:1,seenInDesign:1}}});
  expect((await library.version(ctx,review.id)).reviewing?.action).toBe("review");
},38000);

it("separates trigger coverage from timing reconstruction before a shared signoff",async()=>{
  const {studio,library,ctx,writer}=await setup();
  const source=await studio.save(ctx,example("transfers"));
  const receipt=await studio.run(ctx,source.id,{exercise:"recurring",paired:true,
    axes:[{path:"primary.cooling.pack.contact",values:[13]}],validation:[{"primary.cooling.fan":23}]});
  expect(receipt).toMatchObject({confirmed:false,selected:1,safe:true});
  const draft=await library.commission(writer,receipt.id);
  expect(draft.reviewing?.issues).toContain("triggers");
  expect(draft.reviewing?.action).toBe("investigate");
  const checks=draft.plan.tasks.filter(t=>["timing","triggers"].includes(t.id));
  expect(checks).toHaveLength(2);
  expect(checks.every(t=>t.effect==="read" && !t.needs.length)).toBe(true);
  expect(draft.plan.tasks.at(-2)?.needs).toEqual(expect.arrayContaining(["timing","triggers"]));
  expect(draft.plan.tasks.at(-1)?.kind).toBe("approval");
},30000);
