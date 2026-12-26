// @vitest-environment node
import { expect, it, vi } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { balance } from "@/domain/studio/examples";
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
