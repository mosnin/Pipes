// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
import { createRunService } from "@/domain/runs/service";
import { composeSystems, instanceOf, type Wiring } from "@/domain/cloud/hierarchy";
import { addresses, reach } from "@/domain/cloud/reach";
import { planChange, nextChange } from "@/domain/cloud/upgrade";
import { inputsFor, planOf, type TaskInput } from "@/domain/cloud/plan";
import type { Version } from "@/domain/cloud/records";
import { MOUNT_KIND, RELEASE_KIND } from "@/domain/cloud/kinds";
import { convexWorld, localProvider } from "../support/convex-world";

vi.mock("@/lib/admetos/events", async (original) => ({ ...(await original<typeof import("@/lib/admetos/events")>()), drainSoon: () => undefined }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const goal = "Test evidence independently";
function graph() {
  const records = new Map<string, Version>();
  function put(item: Pick<Version, "plan" | "hierarchy">) {
    const v: Version = { id: "bp_" + (records.size + 1).toString(16).padStart(32, "0"), rev: 1,
      state: "published", pins: {}, createdAt: 0, createdBy: "owner", ...item };
    records.set(v.id, v);
    return v;
  }
  const make = (name: string, tasks: TaskInput[]) => put({ plan: planOf({ name, goal, tasks }) });
  const group = (name: string, children: Record<string, Version>, links: Wiring["links"]) => {
    const parts = Object.entries(children).map(([id, v]) => ({ id, version: v.id }));
    return put(composeSystems({ name, goal, wiring: { parts, links } }, Object.values(children)));
  };
  const data = make("Data", [{ id: "event", title: "Read" }]);
  const sample = make("Evidence", [{ id: "sample", title: "Source" }, { id: "record", title: "Finding", needs: ["sample"] }]);
  const newTasks: TaskInput[] = [
    { id: "other", title: "Another entry", role: "Independent reviewer" },
    { id: "sample", title: "Source" }, { id: "conflict", title: "Conflicts", role: "Critic", needs: ["sample"] },
    { id: "record", title: "Finding", needs: ["sample"] }
  ];
  const candidate = make("Independent evidence", newTasks);
  const panel = group("Panel", { study: sample }, []);
  const root = group("Root", { source: data, main: panel, replica: panel, sink: data }, [
    { from: "source", to: "main", mode: "results" }, { from: "main", to: "replica", mode: "wait" },
    { from: "main", to: "sink", mode: "results" }, { from: "replica", to: "sink", mode: "results" }
  ]);
  const spec = { root: root.id, path: "main.study", replacement: candidate.id };
  return { records, make, group, data, root, panel, sample, candidate, newTasks, spec,
    change: (patch = {}) => planChange({ ...spec, ...patch }, async (id) => records.get(id)!) };
}

it("makes a connection change visible on a reused leaf and keeps the sibling on its original contract",async()=>{
  const {make,change,sample}=graph();
  const revised=make("New access",sample.plan.tasks.map(t=>({...t,toolkit:t.id==="record"?"gmail":"slack"})));
  const {study,changes,first}=await change({replacement:revised.id});
  expect(study.connections).toEqual([{task:"main.study.record",after:"gmail"},{task:"main.study.sample",after:"slack"}]);
  expect(study.origin.toolkitChanges).toBe(2);
  expect(changes.some(c=>c.participant?.after.toolkit==="gmail")).toBe(true);
  expect(first.plan.tasks.filter(t=>t.toolkit)).toHaveLength(2);
});

it("rebuilds through moving compiler IDs without expanding result access or updating replicas", async () => {
  const { change, sample, root, panel, records, candidate } = graph();
  const before = JSON.stringify(root);
  const { study, first } = await change();
  expect(study.origin).toMatchObject({ parent: panel.id, source: sample.id, replacement: candidate.id, stages: 2, heldBack: 3, added: 1 });
  expect(study.uses).toEqual(["main.study", "replica.study"]);
  expect(study.stages[1].transfers).toMatchObject([
    { from: "source", to: "main", heldBack: ["study.other"], renumbered: 1 },
    { from: "main", to: "sink", heldBack: ["study.other", "study.conflict"], renumbered: 1 }
  ]);
  expect(study.access.before.direct).toBe(study.access.after.direct);
  expect(JSON.stringify(root)).toBe(before);
  const published = { ...panel, ...first, id: "bp_" + "a".repeat(32) };
  records.set(published.id, published);
  const next = nextChange(study.origin, published.id);
  const { first: final, study: second } = await change(next);
  expect(nextChange(second.origin, "done")).toBeUndefined();
  expect(final.hierarchy.frames.find((f) => f.path === "replica.study")?.version).toBe(sample.id);
  expect(final.hierarchy.frames.find((f) => f.path === "main.study")?.version).toBe(candidate.id);
  const names = addresses(final);
  const inputs = (k: string) => inputsFor(final.plan.tasks.find((t) => names.get(t.id) === k)!).map((id) => names.get(id));
  expect(inputs("main.study.sample")).toEqual(["source.event"]);
  expect(inputs("main.study.other")).toEqual([]);
  expect(inputs("replica.study.sample")).toEqual([]);
  expect(inputs("sink.event")).toEqual(["main.study.record", "replica.study.record"]);
  expect(final.hierarchy.wiring?.links[1]).toEqual({ from: "main", to: "replica", mode: "wait" });
  expect(first.plan.tasks).toHaveLength(4);
});

it("stops on lost ports, unknown paths, adapted recipes, nonpublished candidates and ancestors", async () => {
  const { change, panel, root, candidate, spec, make } = graph();
  const altered = make("Renamed", [{ id: "sample", title: "Source" }, { id: "newRecord", title: "Other", needs: ["sample"] }]);
  await expect(change({ replacement: altered.id })).rejects.toThrow(/preserve.*study.record/);
  await expect(change({ path: "bad.path" })).rejects.toThrow(/existing instance/);
  await expect(change({ replacement: root.id })).rejects.toThrow(/ancestor/);
  await expect(change({ path: "a.".repeat(16) + "a" })).rejects.toThrow();
  candidate.state = "retired";
  await expect(change()).rejects.toThrow(/published/);
  candidate.state = "published";
  delete panel.hierarchy!.wiring;
  await expect(change(spec)).rejects.toThrow(/local edits/);
});

it("counts possible incoming data on each actual branch and ignores timing dependencies", () => {
  const { make, group, data } = graph();
  const branch = make("Branch", [
    { id: "route", title: "Choose", routes: ["left", "right"] },
    { id: "alpha", title: "Path A", needs: ["route"], when: { task: "route", route: "left" } },
    { id: "beta", title: "Path B", needs: ["route"], when: { task: "route", route: "right" } },
    { id: "join", title: "Join", needs: ["alpha", "beta"], kind: "merge", merge: ["alpha", "beta"] }
  ]);
  const v = group("Root", { from: data, branch, sink: data }, [
    { from: "from", to: "branch", mode: "results" }, { from: "branch", to: "sink", mode: "wait" }
  ]);
  const access = reach(v, "branch");
  expect(access.edges.get("from.event>branch.alpha")?.count).toBe(1);
  expect(access.edges.get("from.event>branch.beta")?.count).toBe(1);
  expect(access.edges.get("from.event>branch.join")?.count).toBe(2);
  expect(access.edges.size).toBe(4);
});

async function world(local = false) {
  const { repos, owner, other } = await (local ? localProvider() : convexWorld());
  const runtime = { repos, runs: createRunService(repos), now: () => Date.now() };
  const library = catalog(runtime), jobs = projects(runtime);
  async function publish(v: Version) {
    const result = await library.evaluateVersion(owner, v.id, { seed: 72, trials: 64, rounds: 1 });
    await library.review(owner, v.id, "publish", result.id);
    return library.version(owner, v.id);
  }
  const build = async (name: string, tasks: TaskInput[]) => publish(await library.draft(owner, { plan: { name, goal,
    tasks: tasks.map((task) => ({ failureRate: 0, ...task })) } }));
  const leaf = await build("Review", [{ id: "check", title: "Evidence", role: "Researcher" }]);
  const candidate = await build("Second reviewer", [{ id: "check", title: "Evidence", role: "Auditor" }, { id: "memo", title: "Separate note", role: "Clerk" }]);
  const sibling = await build("Verdict", [{ id: "verdict", title: "Judge" }]);
  const parent = await publish(await library.combine(owner, { name: "Committee", goal, wiring: {
    parts: [{ id: "team", version: leaf.id }, { id: "judge", version: sibling.id }],
    links: [{ from: "team", to: "judge", mode: "results" }] } }));
  const root = await publish(await library.combine(owner, { name: "Lab", goal, wiring: {
    parts: [{ id: "first", version: parent.id }, { id: "second", version: parent.id }] } }));
  const spec = { root: root.id, path: "second.team", replacement: candidate.id };
  const study = await library.impact(owner, spec);
  const request = { ...spec, review: study.origin.review };
  return { repos, owner, other, library, jobs, parent, leaf, sibling, candidate, root, spec, study, request };
}

for (const name of ["fixture", "convex"]) it.skipIf(name === "convex" && process.env.FABRIC1_LOAD !== "local")(
  "traces repeated uses, rechecks revisions, publishes in stages and leaves the admitted project intact on " + name, async () => {
    const { repos, owner, other, library, jobs, root, parent, leaf, candidate, spec, study, request } = await world(name === "convex");
    expect(study.origin).toMatchObject({ parent: parent.id, source: leaf.id, stages: 2, changed: 1, heldBack: 1 });
    expect(study.cases[0]).toMatchObject({ from: "second.team.check", to: "second.judge.verdict", change: "source",
      participant: { party: "from", before: { role: "Researcher" }, after: { role: "Auditor" } } });
    const used = await library.usages(owner, leaf.id);
    expect(used.occurrences).toBe(3);
    expect(used.items.find((r) => r.parent === root.id)?.paths).toEqual(["first.team", "second.team"]);
    await expect(library.usages(other, leaf.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(library.impact(other, spec)).rejects.toMatchObject({ code: "not_found" });
    await expect(library.upgrade(owner, { ...request, path: "first.team" })).rejects.toMatchObject({ code: "conflict" });
    const started = await jobs.start(owner, root.id, "Synthetic example", "before");
    const first = await library.upgrade(owner, request);
    expect(first.version).toMatchObject({ state: "draft", parent: parent.id, upgrade: study.origin, count: 3 });
    expect((await library.upgrade(owner, request)).version.id).toBe(first.version.id);
    const next = nextChange(study.origin, first.version.id)!;
    await expect(library.impact(owner, next)).rejects.toMatchObject({ code: "release_gate" });
    await library.review(owner, first.version.id, "publish", first.evaluation.id);
    const upper = await library.impact(owner, next);
    const final = await library.upgrade(owner, { ...next, review: upper.origin.review });
    expect(final.version.upgrade?.previous).toMatchObject([{ path: request.path, published: first.version.id, evaluation: first.evaluation.id }]);
    expect(upper.dependencies).toBe(5);
    await library.review(owner, final.version.id, "publish", final.evaluation.id);
    const later = await jobs.start(owner, final.version.id, "Another example", "after");
    const prior = await jobs.detail(owner, started.id);
    const actual = await jobs.detail(owner, later.id);
    expect(prior.plan.tasks.length).toBe(4);
    expect(actual.plan.tasks.length).toBe(5);
    expect(prior.hierarchy?.frames.find((f) => f.path === "second.team")?.version).toBe(leaf.id);
    const changed = actual.plan.tasks.find((t) => t.role === "Auditor")!;
    expect(instanceOf(actual.hierarchy, changed.id)).toMatchObject({ path: "second.team", version: candidate.id });
    expect(actual.hierarchy?.frames.find((f) => f.path === "first.team")?.version).toBe(leaf.id);
    if (repos.documents.releaseHeaders) {
      const headers = [candidate.id, leaf.id];
      expect(await repos.documents.releaseHeaders(other.workspaceId, headers)).toEqual([]);
      expect(await repos.documents.releaseHeaders(owner.workspaceId, headers)).toMatchObject([{ id: candidate.id }, { id: leaf.id }]);
    }
    await library.review(owner, candidate.id, "retire");
    await expect(library.impact(owner, next)).rejects.toThrow(/descendant/);
    expect((await jobs.detail(owner, later.id)).plan.tasks).toHaveLength(5);
    await repos.documents.remove(MOUNT_KIND, root.id + "." + leaf.id);
    expect((await library.usages(owner, leaf.id)).items.find((r) => r.parent === root.id)?.paths).toHaveLength(2);
  }, 65_000);

it("rolls back a draft when a sibling is retired during the review transaction", async () => {
  const { repos, sibling, library, owner, request } = await world();
  const commit = repos.documents.commit.bind(repos.documents);
  let intervened = false;
  vi.spyOn(repos.documents, "commit").mockImplementation(async (batch) => {
    if (batch.put.kind === RELEASE_KIND && batch.guard?.releases && !intervened) {
      intervened = true;
      await library.review(owner, sibling.id, "retire");
    }
    return commit(batch);
  });
  await expect(library.upgrade(owner, request)).rejects.toMatchObject({ code: "conflict" });
  expect(intervened).toBe(true);
  expect(await repos.documents.list(RELEASE_KIND, { workspaceId: owner.workspaceId })).toHaveLength(5);
});

it("checks the source and the reviewer again before publication", async () => {
  const { library, owner, candidate, request } = await world();
  const changed = await library.upgrade(owner, request);
  await library.review(owner, candidate.id, "retire");
  await expect(library.review(owner, changed.version.id, "publish", changed.evaluation.id)).rejects.toMatchObject({ code: "release_gate" });
  expect((await library.version(owner, changed.version.id)).state).toBe("draft");
});

it("traces a same-name task that switches confidential results from left to right, including path 32", async () => {
  const { make, group, data, change } = graph();
  const branch = (swap: boolean) => make("Panel", [
    { id: "route", title: "Choose", routes: ["left", "right"] },
    { id: "alpha", title: "Path A", needs: ["route"], when: { task: "route", route: swap ? "right" : "left" } },
    { id: "beta", title: "Path B", needs: ["route"], when: { task: "route", route: swap ? "left" : "right" } },
    { id: "join", title: "Join", needs: ["alpha", "beta"], kind: "merge", merge: ["alpha", "beta"] }
  ]);
  const b = branch(false);
  const root = group("Review", { source: data, first: b, second: b, third: b, fourth: b, target: b }, [
    { from: "source", to: "target", mode: "results" }
  ]);
  const { changes, study } = await change({ root: root.id, path: "target", replacement: branch(true).id });
  expect(study.access.before.paths).toBe(32);
  expect(study.access.total).toMatchObject({ added: 0, removed: 0, opens: 2, closes: 2 });
  expect(changes.map((r) => r.change)).toEqual(["conditions", "conditions"]);
  const alpha = changes.find((r) => r.to === "target.alpha")!;
  expect(alpha.opens).toContainEqual({ task: "target.route", route: "right" });
  expect(alpha.closes).toContainEqual({ task: "target.route", route: "left" });
  expect(study.access.modified.sort()).toEqual(["target.alpha", "target.beta"]);
  const extra = make("Rearranged", [...b.plan.tasks].reverse());
  const unchanged = await change({ root: root.id, path: "target", replacement: extra.id });
  expect(unchanged.changes).toEqual([]);
});

it("does not treat upstream results as consumed by a rule that reads only the common input", () => {
  const { make, group, data } = graph();
  const rules = make("Policy", [
    { id: "choose", title: "Choose", kind: "rule", rule: { field: "price", op: "gte", value: 15 }, routes: ["left", "right"] },
    { id: "alpha", title: "A", needs: ["choose"], when: { task: "choose", route: "left" } },
    { id: "beta", title: "B", needs: ["choose"], when: { task: "choose", route: "right" } }
  ]);
  const root = group("Group", { data, rules }, [{ from: "data", to: "rules", mode: "results" }]);
  expect(reach(root, "rules").edges.size).toBe(0);
});

it("checks current access in the same transaction as the change", async () => {
  const { library, request, repos, owner } = await world();
  const commit = repos.documents.commit.bind(repos.documents);
  let revoked = false;
  vi.spyOn(repos.documents, "commit").mockImplementation(async (batch) => {
    if (batch.put.kind === RELEASE_KIND && batch.guard?.releases && !revoked) {
      revoked = true;
      await repos.memberships.updateRole(owner.workspaceId, owner.userId, "Viewer");
    }
    return commit(batch);
  });
  await expect(library.upgrade(owner, request)).rejects.toMatchObject({ code: "not_allowed" });
  expect(revoked).toBe(true);
  expect(await repos.documents.list(RELEASE_KIND, { workspaceId: owner.workspaceId })).toHaveLength(5);
});
