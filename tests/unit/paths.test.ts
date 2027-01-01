// @vitest-environment node
import { describe, expect, it } from "vitest";
import { traceRoute, simulateSystem } from "@/domain/simulation";
import { describePaths, graphOf, inspectPaths, traceLimit, type Link } from "@/domain/simulation/paths";
import { validateGraph, validateSystem } from "@/domain/validation";
import { sampleData, sampleSystem } from "@/lib/convex/mockData";

const node = (id: string, type = "Agent") => ({ id, type, title: "Private " + id, portIds: [id + "_in", id + "_out"] });
const link = (fromNodeId: string, toNodeId: string, id = fromNodeId + "-" + toNodeId) => ({ id, fromNodeId, toNodeId,
  systemId: "s", fromPortId: fromNodeId + "_out", toPortId: toNodeId + "_in" });

describe("structural route checks", () => {
  const steps = [node("start", "Input"), node("branch", "Decision"), node("review", "HumanApproval"), node("send", "Action"),
    node("end", "Output"), node("unused"), node("note", "Annotation")];
  const main = [link("start", "branch"), link("branch", "review"), link("review", "send"), link("send", "end")];
  it("reports a branch that skips a required review and returns IDs only", () => {
    expect(inspectPaths(steps, main).exposed).toEqual([]);
    const edges = [...main, link("branch", "send"), link("note", "send")];
    const review = inspectPaths(steps, edges, "branch-send");
    expect(review).toMatchObject({ entry: "start", covered: 5, reachable: 5, steps: 6, missing: [],
      exposed: ["send"], unreachable: ["unused"], trapped: [], ends: ["end"] });
    const summary = describePaths(review, "branch-send");
    if (!("example" in summary) || !summary.example) throw new Error("Expected a route through branch-send.");
    expect(summary.example.nodes).toEqual(["start", "branch", "send", "end"]);
    expect(JSON.stringify(summary)).not.toContain("Private");
    expect(describePaths(review, "other")).toMatchObject({ example: null });
    expect(traceRoute("s", graphOf(steps, edges), { decision: "secondary" }).pipeIds).toEqual(summary.example.pipes);
    expect(traceRoute("s", graphOf(steps, main), { decision: "secondary" }).status).toBe("halted");
    expect(traceRoute("s", graphOf(steps, main), {}, summary.example)).toMatchObject({ status: "halted", pipeIds: ["start-branch"] });
  });
  it("retains exact pipe identity even with identical step pairs", () => {
    const edges = [...main, link("branch", "review", "alternative")];
    const review = inspectPaths(steps, edges);
    expect(review.examples).toHaveLength(2);
    expect(traceRoute("s", graphOf(steps, edges), {}, review.examples[1]).pipeIds)
      .toEqual(["start-branch", "alternative", "review-send", "send-end"]);
  });
  it("distinguishes unreachable cycles, trapped paths and loops with an exit", () => {
    const nodes = [node("s", "Schedule"), node("retry", "Loop"), node("test"), node("end", "Output"), node("orphan")];
    const loop = [link("s", "retry"), link("retry", "test"), link("test", "retry"), link("orphan", "orphan")];
    const trapped = inspectPaths(nodes, loop);
    expect(trapped.loops).toEqual([{ nodes: ["retry", "test"], canExit: false }]);
    expect(trapped.trapped.sort()).toEqual(["retry", "s", "test"]);
    expect(traceRoute("s", graphOf(nodes, loop), {}, trapped.examples[0])).toMatchObject({ status: "halted", reason: expect.stringMatching(/no exit/) });
    const edges = [...loop, link("retry", "end")];
    const review = inspectPaths(nodes, edges, "test-retry");
    expect(review.trapped).toEqual([]);
    expect(review.loops[0].canExit).toBe(true);
    expect(traceRoute("s", graphOf(nodes, edges), {}, review.examples[0])).toMatchObject({ status: "success", pipeIds: ["s-retry", "retry-test", "test-retry", "retry-end"] });
    expect(traceRoute("s", graphOf(nodes, edges), {}).status).toBe("halted");
    expect(validateGraph("s", nodes, edges).issues.filter((i) => i.code === "invalid_cycle").map((i) => i.nodeId)).toEqual(["orphan"]);
    expect(validateGraph("s", nodes.slice(0, 4), edges.filter((e) => e.fromNodeId !== "orphan")).isValid).toBe(true);
  });
  it("reports a missing target without inventing an end step", () => {
    const edges = [link("start", "branch"), link("branch", "absent")];
    const review = inspectPaths(steps, edges);
    expect(review).toMatchObject({ invalid: ["branch-absent"], trapped: ["start", "branch"], ends: [] });
    expect(review.examples[0].stop).toBe("broken");
    expect(traceRoute("s", graphOf(steps, edges), {}).status).toBe("error");
    expect(traceRoute("s", graphOf([], []), {}).status).toBe("halted");
    expect(validateGraph("s", steps, edges).isValid).toBe(false);
  });
  it("keeps the same port-only graph in typed documents and editor bundles", () => {
    const { nodes, pipes, ports } = sampleData;
    const scoped = [...pipes, { ...pipes[0], id: "other", systemId: "elsewhere", toPortId: "missing" }];
    const run = simulateSystem(sampleSystem, nodes, ports, scoped, {});
    expect(run.pipeIds).toEqual(["pipe_1", "pipe_2", "pipe_3", "pipe_4"]);
    expect(inspectPaths(nodes, pipes)).toMatchObject({ reachable: 5, covered: 4, unreachable: ["n_unlinked"] });
    const authored = validateSystem(sampleSystem, nodes, ports, scoped);
    const editor = validateGraph(sampleSystem.id, nodes, scoped);
    expect(authored.issues).toEqual(editor.issues);
    expect(editor.issues.every((i) => i.nodeId === "n_unlinked")).toBe(true);
  });
  it("caps examples without losing the full counts and can prioritize a later branch", () => {
    const nodes = [node("start", "Input"), ...Array.from({ length: 80 }, (_, i) => node(String(i), "Output"))];
    const edges = nodes.slice(1).map((n) => link("start", n.id));
    const review = inspectPaths(nodes, edges, "start-79");
    expect(review).toMatchObject({ available: 80, covered: 16, reachable: 81 });
    expect(review.examples[0].through).toBe("start-79");
    expect(describePaths(review).missing).toMatchObject({ count: 64 });
    expect(describePaths(review).missing.ids.length).toBe(12);
    expect(inspectPaths(nodes, edges, undefined, 100).covered).toBe(32);
  });
  it("checks deep graphs iteratively and never reports a successful truncated trace", () => {
    const nodes = Array.from({ length: 5000 }, (_, i) => node(String(i)));
    const edges = nodes.slice(1).map((n, i) => link(String(i), n.id));
    const report = validateGraph("s", nodes, edges);
    expect(report.issues).toHaveLength(0);
    const review = inspectPaths(nodes, edges);
    expect(review).toMatchObject({ reachable: 5000, covered: traceLimit, trapped: [] });
    expect(traceRoute("s", graphOf(nodes, edges), {}, review.examples[0]).status).toBe("halted");
    expect(traceRoute("s", graphOf(nodes, edges), {}).status).toBe("halted");
  });
  it("checks every directed graph on three unlabeled steps against an independent closure", () => {
    const nodes = [node("s", "Trigger"), node("0"), node("1"), node("2")];
    for (let mask = 0; mask < 512; mask++) {
      const edges: Link[] = [link("s", "0")];
      for (let i = 0; i < 9; i++) if (mask & (1 << i)) edges.push(link(String(Math.floor(i / 3)), String(i % 3)));
      const matrix = nodes.map((a) => nodes.map((b) => edges.some((e) => e.fromNodeId === a.id && e.toNodeId === b.id)));
      const sinks = matrix.map((row) => row.every((v) => !v));
      for (let k = 0; k < 4; k++) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) matrix[i][j] ||= matrix[i][k] && matrix[k][j];
      const present = (_: unknown, i: number) => i === 0 || matrix[0][i];
      const review = inspectPaths(nodes, edges);
      expect(review.missing).toEqual([]);
      expect(review.loops.flatMap((g) => g.nodes).sort()).toEqual(nodes.filter((n, i) => present(n, i) && matrix[i][i]).map((n) => n.id));
      expect(review.trapped.sort()).toEqual(nodes.filter((n, i) => present(n, i) && !sinks[i] && !matrix[i].some((v, j) => v && sinks[j])).map((n) => n.id).sort());
      const graph = graphOf(nodes, edges);
      for (const example of review.examples) {
        const trace = traceRoute("s", graph, {}, example);
        expect(trace.status).toEqual(example.stop === "end" ? "success" : "halted");
        expect(trace.pipeIds).toEqual(example.pipes);
      }
    }
  });
});
