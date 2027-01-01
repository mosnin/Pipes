// Offline, deterministic comparison of a release review with real work packets.
// Run from the repository root with node scripts/verify-upgrade.mjs.
import { createJiti } from "jiti";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const get = createJiti(import.meta.url, { alias: { "@": resolve("src") } });
const { composeSystems, shape } = get("@/domain/cloud/hierarchy");
const { planOf } = get("@/domain/cloud/plan");
const { reach } = get("@/domain/cloud/reach");
const { planChange } = get("@/domain/cloud/upgrade");
const { startProject, transition, finalize } = get("@/domain/cloud/runtime");
const { packet } = get("@/domain/cloud/records");
const versions = new Map();
function put(content) {
  const id = "bp_" + (versions.size + 1).toString(16).padStart(32, "0");
  const v = { id, rev: 1, state: "published", pins: {}, ...content };
  versions.set(id, v);
  return v;
}
const read = async (id) => versions.get(id);
const goal = "Compare reachable results with synthetic work packets";
function assemble(units, links = []) {
  const parts = Object.entries(units).map(([id, version]) => ({ id, version: version.id }));
  return put(composeSystems({ name: "Module", goal, wiring: { parts, links } }, Object.values(units)));
}
const node = (id, needs = [], extra = {}) => ({ id, needs, title: id, failureRate: 0, costMicros: 1, ...extra });
const plan = (tasks) => put({ plan: planOf({ name: "Evidence", goal, tasks }) });
const tasks = [
  node("route", [], { routes: ["left", "right"] }),
  node("a", ["route"], { when: { task: "route", route: "left" } }),
  node("b", ["route"], { when: { task: "route", route: "right" } }),
  node("join", ["a", "b"], { kind: "merge", merge: ["a", "b"] })
];
const old = plan(tasks);
const next = plan([node("preface"), ...tasks, node("private", ["route"])]);
const slots = ["first", "second", "third"];
const summary = { configurations: 0, replacements: 0, projects: 0, reports: 0, automaticMerges: 0,
  skippedTasks: 0, pairObservations: 0, addedPairs: 0, heldBack: 0 };
function run(assembly, target) {
  const { plan, hierarchy } = assembly;
  const actual = new Map();
  let now = 0;
  const context = () => ({ actor: { id: "worker", type: "agent" }, at: ++now, plan });
  // Each slot chooses left or right. No route enumerator from the planner is used here.
  for (let mask = 0; mask < 8; mask++) {
    const p = startProject({ id: "demo", version: assembly.id, input: "Synthetic workload" }, context());
    const names = new Map();
    for (const task of plan.tasks) {
      const work = p.work[task.id];
      if (work.phase === "skipped") { summary.skippedTasks++; continue; }
      const direct = new Set(), sources = new Set();
      let name;
      if (task.kind === "merge") {
        // Automatic merges forward the chosen answer unchanged. Attribute
        // that result to the winning task and to the merge itself.
        assert.equal(work.phase, "done");
        const chosen = names.get(work.joinedFrom);
        assert.ok(chosen);
        name = chosen.split(".")[0] + ".join";
        direct.add(chosen);
        for (const k of JSON.parse(work.result)) sources.add(k);
        summary.automaticMerges++;
      } else {
        transition(p, { op: "claim", taskId: task.id, leaseSeconds: 120 }, context());
        finalize(p, plan, [], now);
        const { inputs, attempt, instance } = packet(p, plan, task.id, hierarchy);
        name = instance.path + "." + instance.task;
        const slot = slots.indexOf(instance.path);
        assert.ok(slot >= 0);
        for (const input of inputs) {
          assert.ok(names.has(input.id));
          direct.add(names.get(input.id));
          for (const source of JSON.parse(input.output)) sources.add(source);
          sources.add(names.get(input.id));
        }
        const choice = task.routes ? { route: mask & (1 << slot) ? "right" : "left" } : {};
        const result = JSON.stringify([...sources, name]);
        transition(p, { op: "report", taskId: task.id, attempt, result, success: true, ...choice, costMicros: 1 }, context());
        finalize(p, plan, [], now);
        summary.reports++;
      }
      names.set(task.id, name);
      const inside = (n) => n.startsWith(target + ".");
      for (const source of sources) if (inside(source) !== inside(name)) {
        const key = source + ">" + name;
        const entry = actual.get(key) ?? { count: 0, direct: direct.has(source) };
        entry.count++;
        actual.set(key, entry);
        summary.pairObservations++;
      }
    }
    assert.equal(p.state, "completed");
    summary.projects++;
  }
  const expected = reach(assembly, target).edges;
  assert.deepEqual(actual, new Map([...expected].map(([key, { count, direct }]) => [key, { count, direct }])));
  return actual;
}

for (let i = 0; i < 27; i++) {
  const links = [];
  for (const [j, [from, to]] of [["first", "second"], ["second", "third"], ["first", "third"]].entries()) {
    const mode = [null, "wait", "results"][Math.floor(i / 3 ** j) % 3];
    if (mode) links.push({ from, to, mode });
  }
  const root = assemble({ first: old, second: old, third: old }, links);
  const original = JSON.stringify(root);
  summary.configurations++;
  for (const path of slots) {
    const { first, changes, study } = await planChange({ root: root.id, path, replacement: next.id }, read);
    const a = run(root, path), b = run(put(first), path);
    const direct = (view) => [...view.keys()].filter((k) => view.get(k).direct).sort();
    assert.deepEqual(direct(a), direct(b));
    assert.deepEqual(changes.map((e) => e.from + ">" + e.to).sort(), [...b.keys()].filter((k) => !a.has(k)).sort());
    for (const [k, edge] of a) assert.deepEqual(b.get(k), edge);
    for (const e of changes) assert.ok(e.change === "added" && e.to === path + ".private");
    summary.heldBack += study.origin.heldBack;
    summary.addedPairs += changes.length;
    summary.replacements++;
  }
  assert.equal(JSON.stringify(root), original);
}

// Exercise the maximum depth and task count together. Verify the immediate
// parent is real and the other fifteen projections leave no stored versions.
const many = Array.from({ length: 128 }, (_, n) => node("task" + n, n ? ["task" + (n - 1)] : []));
let tree = plan(many);
const candidate = plan(many.map((t, n) => n === 0 ? { ...t, role: "Auditor" } : t));
for (let i = 0; i < 16; i++) tree = assemble({ child: tree });
const size = versions.size;
const request = { root: tree.id, path: Array(16).fill("child").join("."), replacement: candidate.id };
const { first, study } = await planChange(request, read);
assert.equal(study.stages.length, 16);
assert.equal(study.access.modified.length, 1);
assert.equal(first.hierarchy.frames.length, 1);
assert.equal(versions.size, size);
assert.equal((await planChange(request, read)).study.origin.review, study.origin.review);
console.log(JSON.stringify({ source: "scripts/verify-upgrade.mjs", workload: "Synthetic decisions, wait links, result links and automatic merges",
  ...summary, mismatches: 0, deep: { ...shape(tree.hierarchy), tasks: tree.plan.tasks.length, projectedParents: study.stages.length,
    savedParents: versions.size - size, repeatableReview: true } }, null, 2));
