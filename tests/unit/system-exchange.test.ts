// @vitest-environment node
import { expect, it } from "vitest";
import { pathToFileURL } from "node:url";
import { bindImport, parseSystemFile, portable, prepareImport, SYSTEM_FORMAT } from "@/domain/cloud/exchange";
import { examples, planOf } from "@/domain/cloud/plan";
import { checklistLimit } from "@/domain/cloud/operate";
import { pathsOf } from "@/domain/cloud/paths";
import { startProject, status } from "@/domain/cloud/runtime";

it("retains required toolkit slugs through exchange and refuses a lossy checklist",()=>{
  const connected=planOf({name:"Check origin",goal:"Read release status",tasks:[{id:"read",title:"Read release",toolkit:"github"}]});
  const file=portable(connected);
  const incoming=prepareImport(parseSystemFile(JSON.stringify(file)));
  expect(incoming.notes.join(" ")).toContain("Only toolkit names transfer");
  const rebound=bindImport(incoming,{});
  expect(rebound.tasks[0].toolkit).toBe("github");
  expect(checklistLimit(rebound)).toContain("Workspace connection");
  expect(()=>prepareImport({...file,plan:{...file.plan,tasks:[{...file.plan.tasks[0],token:"forged"}]}})).toThrow();
});

const node = (node_key: string, node_type = node_key, config = {}) => ({
  id: "store-" + node_key, workflow_id: "private-source", node_key, node_type, config, position: { x: 0, y: 0 }
});
const edge = (source_node_key: string, target_node_key: string, source_handle?: string) => ({ source_node_key, target_node_key, source_handle });
function sample(expression = "{{start.orders[0].amount}} >= 1000") {
  return {
    nodes: [
      node("start"), node("route", "condition", { expression }),
      node("primary", "web_search", { provider: "exa", query_template: "{{topic}} invoices" }),
      node("secondary", "web_fetch", { url_template: "https://private.example.test/?key=never-copy" }),
      node("join", "merge"), node("review", "subagent", { skill_id: "external-id", task_template: "Read {{join}}." }), node("end")
    ],
    edges: [
      edge("start", "route"), edge("route", "primary", "true"), edge("route", "secondary", "false"),
      edge("primary", "join"), edge("secondary", "join"), edge("join", "review"), edge("review", "end")
    ]
  };
}

it("converts key and stored edge shapes identically, with no source bindings, triggers, URLs or permissions", () => {
  const graph = sample();
  const stored = {
    ...graph, edges: graph.edges.map((e) => ({ source_node_id: "store-" + e.source_node_key,
      target_node_id: "store-" + e.target_node_key, source_handle: e.source_handle ?? null }))
  };
  const draft = prepareImport({ ...graph, workspace_id: "private-workspace", trigger_id: "private-trigger" });
  expect(draft).toEqual(prepareImport({ graph: stored }));
  expect(JSON.stringify(draft)).not.toMatch(/private|external-id|never-copy|store-|invoices|template|https:/);
  expect(draft.source).toBe("Poggle");
  const plan = bindImport(draft, {});
  expect(plan.tasks.map((t) => t.id)).toEqual(["p2", "p3", "p4", "p5", "p6", "p7"]);
  expect(plan.tasks[0].rule).toEqual({ field: "orders.0.amount", op: "gte", value: 1000 });
  expect(plan.tasks.every((t) => t.effect === "read" && !t.skills.length && !t.workflowId)).toBe(true);
  expect(plan.tasks[3].merge).toEqual(["p3", "p4"]);
  expect(pathsOf(plan)).toHaveLength(2);
  for (const amount of [999, 1000]) {
    const project = startProject({ id: "local", input: JSON.stringify({ orders: [{ amount }] }), version: "test" },
      { actor: { id: "synthetic", type: "user" }, at: 5, plan });
    expect(status(project, plan, 5).ready).toEqual([amount === 1000 ? "p3" : "p4"]);
  }
});

it("requires explicit source-text inclusion, converts placeholders to references and refuses credential patterns", () => {
  const graph = sample();
  const draft = prepareImport({ name: "Read only", description: "Research an invoice", graph }, true);
  expect(draft.plan.goal).toBe("Research an invoice");
  expect(draft.plan.tasks[1].instructions).toContain("[project input.topic] invoices");
  expect(draft.plan.tasks[4].instructions).toContain("[task p5]");
  expect(JSON.stringify(draft)).not.toMatch(/private|external-id|never-copy|https:/);
  graph.nodes[2].config = { query_template: "Post to https://not-allowed.test/" };
  expect(prepareImport(graph, true).notes.join(" ")).toMatch(/omitted/);
  expect(JSON.stringify(prepareImport(graph, true))).not.toContain("not-allowed.test");
  graph.nodes[2].config = { query_template: "client_secret=never-store" };
  expect(() => prepareImport(graph, true)).toThrow(/credentials/);
  expect(() => prepareImport(graph)).not.toThrow();
  graph.nodes[2].config = { query_template: "{{unknown.text}}" };
  expect(() => prepareImport(graph, true)).toThrow(/reference/);
});

it("distinguishes parallel from exclusive inputs, keeps common dependencies and respects topological order", () => {
  const graph = sample();
  graph.nodes.push(node("shared", "transform"));
  graph.edges.push(edge("start", "shared"), edge("shared", "join"));
  const join = prepareImport(graph).plan.tasks.find((t) => t.id === "p5")!;
  expect(join.needs).toEqual(["p3", "p4", "p8"]);
  expect(join.merge).toEqual(["p3", "p4"]);
  const parallel = { nodes: [node("end"), node("x", "transform"), node("start"), node("y", "transform"), node("merge")],
    edges: [edge("start", "x"), edge("start", "y"), edge("x", "merge"), edge("y", "merge"), edge("merge", "end")] };
  const plan = prepareImport(parallel).plan;
  expect(pathsOf(plan)).toHaveLength(1);
  expect(plan.tasks[2]).toMatchObject({ id: "p5", needs: ["p2", "p4"] });
  expect(plan.tasks[2].merge).toBeUndefined();
  expect(plan.tasks.at(-1)?.id).toBe("p1");
});

it("rejects unsupported graphs and expressions before producing a draft", () => {
  for (const expression of ["{{start.total}} = 1", "{{start.amount}} >= 0 || true", "{{end.status}} == 1",
    "{{start.constructor}} == 2", "{{start.status}} >= \"text\"", "{{start.a}} == 9999999999999999999"]) {
    expect(() => prepareImport(sample(expression))).toThrow();
  }
  const graph = sample();
  for (const bad of [
    { nodes: [...graph.nodes, node("z", "tool")] },
    { nodes: [...graph.nodes, node("orphan", "web_fetch")] },
    { nodes: [...graph.nodes, node("join", "merge")] },
    { nodes: graph.nodes.map((n) => ({ ...n, id: "reused" })) },
    { edges: [...graph.edges, edge("x", "end")] },
    { edges: graph.edges.map((e) => ({ ...e, source_node_id: "store-start" })) },
    { edges: [...graph.edges, edge("review", "primary")] },
    { edges: graph.edges.map((e) => ({ ...e, source_handle: undefined })) },
    { edges: [...graph.edges, edge("review", "end")] },
    { edges: graph.edges.filter((e) => e.target_node_key !== "secondary") }
  ]) expect(() => prepareImport({ ...graph, ...bad })).toThrow();
});

it("moves only a plan and requires one destination binding per distinct workflow", () => {
  const source = planOf({ name: "Local", goal: "Run", tasks: [
    { id: "left", title: "First", kind: "workflow", workflowId: "private-workflow" },
    { id: "right", title: "Repeat", kind: "workflow", workflowId: "private-workflow", needs: ["left"] },
    { id: "other", title: "Independent", kind: "workflow", workflowId: "other-private" }
  ] });
  const transfer = portable(source);
  const text = JSON.stringify(transfer);
  expect(text).not.toContain("private");
  expect(source.tasks[0].workflowId).toBe("private-workflow");
  const copy = prepareImport(parseSystemFile(text));
  expect(copy.slots).toEqual([{ id: "workflow_1", tasks: ["First", "Repeat"] }, { id: "workflow_2", tasks: ["Independent"] }]);
  expect(() => bindImport(copy, {})).toThrow(/workflow/);
  expect(() => bindImport(copy, { abc: "unrelated" })).toThrow(/unknown/);
  expect(() => bindImport(copy, Object.create({ workflow_1: "a", workflow_2: "b" }))).toThrow(/workflow/);
  const restored = bindImport(copy, { workflow_1: "a", workflow_2: "b" });
  expect(restored.tasks.map((t) => t.workflowId)).toEqual(["a", "a", "b"]);
  expect(portable(restored)).toEqual(transfer);
  expect(() => prepareImport({ ...transfer, grants: ["all"] })).toThrow();
  expect(() => prepareImport({ format: "unknown", plan: source })).toThrow();
  expect(() => prepareImport({ format: SYSTEM_FORMAT, plan: { ...source, createdBy: "secret" } })).toThrow();
});

it("limits file input, rejects duplicate keys and preserves conditions, approvals and policy", () => {
  expect(() => parseSystemFile(" ".repeat(524289))).toThrow(/512/);
  expect(() => parseSystemFile('{"format":"a","format":"b"}')).toThrow(/duplicate/);
  for (const seed of Object.values(examples)) {
    const plan = planOf(seed);
    const prepared = prepareImport(parseSystemFile("\uFEFF" + JSON.stringify(portable(plan))));
    expect(bindImport(prepared, {})).toEqual(plan);
  }
});

const templates = process.env.POGGLE_TEMPLATE_PATH;
it.skipIf(!templates)("translates all real Poggle templates and round-trips both import modes", async () => {
  const { WORKFLOW_TEMPLATES } = await import(/* @vite-ignore */ pathToFileURL(templates!).href);
  expect(WORKFLOW_TEMPLATES.length).toBeGreaterThanOrEqual(5);
  for (const source of WORKFLOW_TEMPLATES) for (const include of [false, true]) {
    const draft = prepareImport(source, include);
    const plan = bindImport(draft, {});
    const file = portable(plan);
    expect(JSON.stringify(file)).not.toMatch(/REPLACE_ME|https?:|skill_id|provider_id|source_node_id/);
    expect(bindImport(prepareImport(file), {})).toEqual(plan);
  }
});
