// @vitest-environment node
import { expect, it, vi } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { overview } from "@/domain/cloud/overview";
import { workGraph } from "@/domain/cloud/topology";
import { catalog, recheck } from "@/domain/studio/ledger";
import { materialize } from "@/domain/studio/study";
import { example, balance } from "@/domain/studio/examples";
import { applySettings } from "@/domain/studio/composition";
import { studioService } from "@/domain/studio/service";
import { createMockRepositories } from "@/lib/repositories/mock";
import type { AppContext } from "@/lib/repositories/contracts";

const editor: AppContext = {
  workspaceId: "team_a", userId: "a", actorId: "a", actorType: "user", role: "Editor", plan: "Builder"
};
const other = { ...editor, workspaceId: "team_b", actorId: "b", userId: "b" };
const viewer = { ...editor, role: "Viewer" as const };
const agent = { ...editor, actorType: "agent" as const, capabilities: ["systems:read"] };
const sample = balance("Sensitive title");

it("addresses identical content independently and immutably, including outbox subjects", async () => {
  const repos = createMockRepositories();
  const log = vi.spyOn(repos.documents, "commit");
  const api = studioService(repos);
  const original = await api.save(editor, sample);
  expect(original.id).toMatch(/^fs_[0-9a-f]{64}$/);
  expect(await api.list(agent)).toEqual([original]);
  expect(await api.list(other)).toEqual([]);
  await expect(api.version(other, original.id)).rejects.toMatchObject({ code: "not_found" });
  const firstKey = log.mock.calls[0][0].put.id;
  await expect(api.version(other, firstKey)).rejects.toMatchObject({ code: "not_found" });
  expect(await api.version(viewer, firstKey)).toMatchObject({ id: original.id });
  const copy = await api.save(other, sample);
  expect(copy.id).toBe(original.id);
  expect(log.mock.calls[1][0].put.id).not.toBe(firstKey);
  expect(await api.save(editor, sample, original.id)).toMatchObject({ ...original, replayed: true });
  const derived = await api.save(editor, applySettings(assemble(sample), { duration: 6 }), original.id);
  expect(derived.parent).toBe(original.id);
  expect(derived.id).not.toBe(original.id);
  expect(assemble((await api.version(editor, original.id)).book).controls.get("duration")).toBe(5);
  expect(await api.list(other)).toHaveLength(1);
  const changes = log.mock.calls.flatMap(([args]) => args.events ?? []);
  expect(JSON.stringify(changes)).not.toContain("Sensitive title");
  expect(changes.at(-1)?.links?.[0]?.urn).toContain(firstKey);
});

it("applies workspace roles, capabilities, scope, transfer checks and structural rules", async () => {
  const api = studioService(createMockRepositories());
  await expect(api.save(viewer, sample)).rejects.toThrow();
  await expect(api.save(agent, sample)).rejects.toMatchObject({ code: "not_allowed" });
  await expect(api.list({ ...agent, systemScope: "one" })).rejects.toMatchObject({ code: "not_allowed" });
  await expect(api.save(editor, balance("password=example_placeholder"))).rejects.toThrow(/credentials/i);
  await expect(api.save(editor, { ...sample, root: "absent" })).rejects.toMatchObject({ code: "bad_request" });
  await expect(api.save(editor, sample, "fs_" + "0".repeat(64))).rejects.toMatchObject({ code: "not_found" });
  expect(await api.list(editor)).toEqual([]);
});

it("records server-computed experiments once, separates changed specs and binds results to workspace", async () => {
  const repos = createMockRepositories();
  const log = vi.spyOn(repos.documents, "commit");
  const api = studioService(repos);
  const { id } = await api.save(editor, sample);
  const config = { axes: [{ path: "rate", values: [9, 13] }], validation: [{ duration: 4 }] };
  await expect(api.run(editor, id, { ...config, confirmed: true })).rejects.toMatchObject({ code: "bad_request" });
  await expect(api.run(agent, id, config)).rejects.toMatchObject({ code: "not_allowed" });
  const first = await api.run(editor, id, config);
  expect(await api.replay(agent,first.id)).toMatchObject({status:"matched",cases:first.trials,differences:0});
  await expect(api.replay(other,first.id)).rejects.toMatchObject({code:"not_found"});
  expect(first.study.trials.length).toBeGreaterThanOrEqual(3);
  expect(first.study.trials.every((t) => !t.error)).toBe(true);
  expect(await api.run(editor, id, config)).toMatchObject({ id: first.id, replayed: true });
  expect(await api.result(viewer, first.id)).toEqual(JSON.parse(JSON.stringify(first)));
  await expect(api.result(other, first.id)).rejects.toMatchObject({ code: "not_found" });
  expect((await api.run(editor, id, { ...config, finer: false })).id).not.toBe(first.id);
  expect(await api.history(viewer, id)).toHaveLength(2);
  expect(await api.history(other)).toEqual([]);
  expect(log.mock.calls.flatMap(([c]) => c.events?.map((e) => e.change))).toEqual(["assembly.saved", "experiment.recorded", "experiment.recorded"]);
});

it("tracks reused operating conditions on the source even when grids or splits change", async()=>{
  const repos=createMockRepositories(),api=studioService(repos);
  const source=await api.save(editor,sample);
  const study=await api.run(editor,source.id,{axes:[{path:"rate",values:[10]}],validation:[{duration:6},{duration:7}]});
  const baseline=assemble(sample).controls.get("rate")!;
  await api.run(editor,source.id,{design:[{duration:7}],validation:[{rate:baseline,duration:6}],finer:false});
  const graph=workGraph(await overview(repos,viewer));
  expect(graph.nodes.find(n=>n.ref===source.id)?.evidence).toMatchObject({
    studies:2,known:2,reserved:3,distinct:2,reused:1,seenInDesign:1
  });
  expect(graph.nodes.find(n=>n.ref===study.id)?.study?.coverage).toEqual({design:1,reserved:2,reused:1,seenInDesign:1});
  expect(JSON.stringify(graph)).not.toMatch(/conditions|duration|observations/);
  expect((await overview(repos,other)).studio).toBeUndefined();
  expect((await overview(repos,viewer,1)).studio?.more).toBe(true);
  const legacy=await api.history(editor);
  const saved=catalog([source],legacy.concat(legacy));
  expect(saved.assemblies[0].evidence).toMatchObject({studies:2,known:0,distinct:0});
  expect(saved.experiments[0].coverage).toBeUndefined();
});

it("compares exact cases, selection, identity and event evidence independent of acceptance",async()=>{
  const api=studioService(createMockRepositories());
  const {id}=await api.save(editor,example("water"));
  const record=await api.run(editor,id,{exercise:"reserve",finer:false});
  const source=await api.version(editor,id);
  const audit=()=>recheck(editor.workspaceId,source,record);
  expect(record.confirmed).toBe(false);
  expect((await audit()).status).toBe("matched");
  expect((await recheck(other.workspaceId,source,record)).issues).toEqual(["identity"]);
  expect((await recheck(editor.workspaceId,{...source,book:sample},record)).issues).toEqual(["source"]);
  expect((await recheck(editor.workspaceId,source,{...record,engine:"unknown"})).status).toBe("unsupported");
  record.study.trials[0].events!.steps[0][2]+=.1;
  record.study.selected++;
  record.trials++;
  expect(await audit()).toMatchObject({status:"different",first:0,differences:1,issues:["cases","selected","summary"]});
});

it("only creates a selection edge once a matching version is present", async()=>{
  const repos=createMockRepositories(),api=studioService(repos);
  const source=await api.save(editor,example("research"));
  const record=await api.run(editor,source.id,{axes:[{path:"data.capacity",values:[6,7,8]}],
    validation:[{"lab.base":12}],objective:{reading:2,direction:"max"}});
  const ids=async()=>workGraph(await overview(repos,viewer)).links.filter(e=>e.from==="experiment:"+record.id);
  expect(await ids()).toEqual([{from:"experiment:"+record.id,to:"assembly:"+source.id,relation:"evaluates"}]);
  const choice=materialize(assemble((await api.version(viewer,source.id)).book),record.study.candidates[record.selected]);
  const next=await api.save(editor,choice,source.id);
  expect(record.choice).toBe(next.id);
  expect(await ids()).toContainEqual({from:"experiment:"+record.id,to:"assembly:"+next.id,relation:"selects"});
});
