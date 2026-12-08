import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { stronglyConnected } from "@/domain/graph";
import {
  appSystemGraph,
  appSystems,
  analyze,
  buildOrgGraph,
  demoParts,
  diagramDigraph,
  isOrgUrn,
  levelView,
  overlaps,
  packSiblings,
  placeLabels,
  scene,
  sgDigraph,
  systemNodeUrn,
  VIEWS,
  type ManifestLite,
  type OrgGraphParts
} from "@/domain/orggraph";
import { levelView as sgLevelView, systemVersionIds, toDiagram, validateDiagram, validateGraph } from "@/domain/systemgraph";
import { RUNS } from "../graph/brute";

const parts = await demoParts();
const graph = buildOrgGraph("ws_demo", parts);

describe("organization graph", () => {
  it("is built with every wire passing rule P1 and every id an Admetos URN", () => {
    expect(graph.problems).toEqual([]);
    expect(graph.nodes.length).toBeGreaterThan(60);
    for (const n of graph.nodes) expect(isOrgUrn(n.id), n.id).toBe(true);
    for (const e of graph.edges) {
      expect(e.id).toMatch(/^urn:admetos:pipes:wire:(material|information|control|evaluation)\.[0-9a-f]{8}$/);
      expect(e.kind).toBe(e.type.kind);
    }
  });

  it("is deterministic", async () => {
    const again = buildOrgGraph("ws_demo", await demoParts());
    expect(JSON.stringify(again)).toBe(JSON.stringify(graph));
  });

  it("never reads another workspace", async () => {
    expect(JSON.stringify(graph)).not.toContain("99999");
    const other = buildOrgGraph("ws_other", await demoParts("ws_demo"));
    expect(other.nodes).toEqual([]);
    expect(other.edges).toEqual([]);
    const theirs = buildOrgGraph("ws_other", await demoParts("ws_other"));
    expect(JSON.stringify(theirs)).not.toContain("99999");
  });

  it("refuses a wire whose ports disagree (rule P1)", () => {
    const person = parts.structure.nodes.find((n) => n.kind === "person")!;
    const target = graph.nodes.find((n) => n.kind === "stock" && n.iface.inputs.length > 0)!;
    const input = target.iface.inputs[0];
    // A material wire into an input that S3 declared as something else on the same port name.
    const bad: OrgGraphParts = {
      ...parts,
      structure: {
        ...parts.structure,
        edges: [
          ...parts.structure.edges,
          {
            id: "urn:admetos:pipes:wire:control.deadbeef",
            kind: "control",
            from: person.id,
            fromPort: input.name,
            to: target.id,
            toPort: input.name,
            type: { name: input.name, kind: "control", unit: { calls: 1, week: -1 }, schema: { type: "label", values: ["x"] } },
            source: "model",
            volume: 1,
            observed: true
          }
        ]
      }
    };
    const g = buildOrgGraph("ws_demo", bad);
    expect(g.problems.map((p) => p.code)).toEqual(["P1"]);
    expect(g.edges.some((e) => e.id === "urn:admetos:pipes:wire:control.deadbeef")).toBe(false);
  });

  it("draws one event wire per publish and subscribe match, and nothing else", () => {
    const appId = fc.constantFrom("a", "b", "c", "d");
    const types = fc.uniqueArray(fc.constantFrom("com.admetos.x.one", "com.admetos.x.two", "com.admetos.x.three"), { maxLength: 3 });
    const manifests = fc.uniqueArray(fc.record({ appId, pub: types, sub: types }), { selector: (m) => m.appId, minLength: 1, maxLength: 4 });
    fc.assert(
      fc.property(manifests, (ms) => {
        const list: ManifestLite[] = ms.map((m) => ({ appId: m.appId, name: m.appId.toUpperCase(), events: { publishes: m.pub, subscribes: m.sub }, tools: [] }));
        const g = buildOrgGraph("ws", { workspaceId: "ws", asOf: "2026-12-07", manifests: list, structure: { systems: [], nodes: [], edges: [], bindings: [], roles: {} }, observations: [] });
        const expected = new Set<string>();
        for (const p of list) for (const t of p.events.publishes) for (const s of list) if (s.appId !== p.appId && s.events.subscribes.includes(t)) expected.add(`${p.appId}>${s.appId}>${t}`);
        const got = new Set(g.edges.map((e) => `${e.from.split(":").pop()}>${e.to.split(":").pop()}>${e.fromPort}`));
        expect(got).toEqual(expected);
        expect(g.problems).toEqual([]);
      }),
      RUNS
    );
  });

  it("conserves volume at every depth: a level view only merges and hides", () => {
    const top = new Map(graph.nodes.map((n) => [n.id, n]));
    for (const depth of [0, 1, 2, 3]) {
      const v = levelView(graph, depth);
      const drawn = new Set(v.nodes.map((n) => n.id));
      for (const e of v.edges) expect(drawn.has(e.from) && drawn.has(e.to)).toBe(true);
      const shown = v.edges.reduce((t, e) => t + e.volume, 0);
      const wires = new Set(v.edges.flatMap((e) => e.wires));
      const original = graph.edges.filter((e) => wires.has(e.id)).reduce((t, e) => t + e.volume, 0);
      expect(shown).toBeCloseTo(original, 6);
      expect(wires.size + v.internal).toBe(graph.edges.length);
      expect(top.size).toBe(graph.nodes.length);
    }
  });

  it("has reinforcing and balancing loops, each with a break suggestion on the loop", () => {
    const a = analyze(graph, levelView(graph, 2));
    expect(a.loops.some((l) => l.polarity === "R")).toBe(true);
    expect(a.loops.some((l) => l.polarity === "B")).toBe(true);
    for (const l of a.loops) if (l.breakAt) expect(l.edges).toContain(l.breakAt);
    const support = a.loops.find((l) => l.nodes.map((id) => a.byId.get(id)?.name).join(">").includes("Ticket backlog>Triage agent>Resolver agent"));
    expect(support?.polarity).toBe("B");
    expect(support?.delay).toBe(2);
  });
});

describe("apps' insides are S3 system graphs", () => {
  it("every app graph is valid S3 and its version id is the store's content hash", async () => {
    for (const s of parts.structure.systems) {
      expect(validateGraph(s.graph).filter((p) => p.severity === "error")).toEqual([]);
      expect(validateDiagram(toDiagram(s.graph))).toEqual([]);
      expect(s.versionId).toBe((await systemVersionIds({ graph: s.graph, templates: {} })).versionId);
    }
  });

  it("addresses every inside node by its version and S3 path", () => {
    for (const s of parts.structure.systems) {
      const ids = new Set(graph.nodes.filter((n) => n.id.includes(s.versionId)).map((n) => n.id));
      for (const n of s.graph.nodes) expect(ids.has(systemNodeUrn(s.versionId, n.id))).toBe(true);
    }
  });

  it("a level view of an app's inside has exactly the wiring S3's own level view has (R3)", () => {
    for (const s of parts.structure.systems) {
      for (const k of [1, 2]) {
        const flat = sgLevelView(s.graph, { systems: {}, templates: {} }, k);
        const expected = new Set<string>();
        flat.inputs.forEach((wires, i) => {
          for (const src of Object.values(wires)) if (!("outer" in src) && src.path !== flat.boxes[i].path) expected.add(`${src.path}>${flat.boxes[i].path}`);
        });
        const prefix = systemNodeUrn(s.versionId, "");
        const v = levelView(graph, k);
        const got = new Set(v.edges.filter((e) => e.from.startsWith(prefix) && e.to.startsWith(prefix) && e.wires.some((w) => graph.edges.find((x) => x.id === w)?.source === "model")).map((e) => `${e.from.slice(prefix.length)}>${e.to.slice(prefix.length)}`));
        // Org wires between two nodes of the same app (people excluded) are S3 wires only.
        expect(got).toEqual(expected);
      }
    }
  });

  it("reads the support loop as a plain digraph with the backlog, triage and resolver in one strong component", () => {
    const everest = appSystemGraph("everest").graph;
    const inner = everest.nodes.find((n) => n.id === "support_loop")!;
    if (!("expansion" in inner)) throw new Error("support_loop should be drawn inline");
    const g = sgDigraph(inner.expansion);
    const scc = stronglyConnected(g);
    const boxes = ["box:0", "box:1", "box:2"].map((id) => scc.of[g.index.get(id)!]);
    expect(new Set(boxes).size).toBe(1);
    expect(diagramDigraph(toDiagram(inner.expansion)).ids).toEqual(g.ids);
  });

  it("publishes one graph per app that models anything", async () => {
    const systems = await appSystems();
    expect(systems.map((s) => s.app).sort()).toEqual(parts.structure.systems.map((s) => s.app).sort());
  });
});

describe("map layouts", () => {
  it("never overlaps two placed labels", () => {
    fc.assert(
      fc.property(fc.array(fc.record({ x: fc.integer({ min: 0, max: 400 }), y: fc.integer({ min: 0, max: 300 }), r: fc.integer({ min: 2, max: 12 }), text: fc.string({ minLength: 1, maxLength: 18 }) }), { maxLength: 30 }), (items) => {
        const placed = placeLabels(items.map((it, i) => ({ id: `n${i}`, priority: i, ...it })), items, { width: 400, height: 300 }, 11);
        for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) expect(overlaps(placed[i].box, placed[j].box, 0)).toBe(false);
        for (const p of placed) expect(p.box.x >= 0 && p.box.y >= 0 && p.box.x + p.box.w <= 400 && p.box.y + p.box.h <= 300).toBe(true);
      }),
      RUNS
    );
  });

  it("packs sibling circles without overlap", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 40 }), { minLength: 1, maxLength: 18 }), (radii) => {
        const c = packSiblings(radii, 2);
        for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) expect(Math.hypot(c[i].x - c[j].x, c[i].y - c[j].y)).toBeGreaterThanOrEqual(c[i].r + c[j].r - 1e-6);
      }),
      { ...RUNS, numRuns: 80 }
    );
  }, 30000);

  it("every view is deterministic and keeps its nodes inside the frame, wide and compact", () => {
    for (const v of VIEWS) {
      const a = analyze(graph, levelView(graph, v.levels[0]));
      for (const compact of [false, true]) {
        const s1 = scene(v.id, { analysis: a, full: graph, compact });
        const s2 = scene(v.id, { analysis: a, full: graph, compact });
        expect(JSON.stringify(s1)).toBe(JSON.stringify(s2));
        expect(s1.summary.length).toBeGreaterThan(0);
        for (const n of s1.nodes) {
          expect(n.x - n.r, `${v.id} ${n.title}`).toBeGreaterThanOrEqual(-0.5);
          expect(n.y - n.r, `${v.id} ${n.title}`).toBeGreaterThanOrEqual(-0.5);
          expect(n.x + n.r, `${v.id} ${n.title}`).toBeLessThanOrEqual(s1.width + 0.5);
          expect(n.y + n.r, `${v.id} ${n.title}`).toBeLessThanOrEqual(s1.height + 0.5);
        }
        for (const t of s1.texts) expect(t.text).not.toMatch(/[–—]/);
      }
    }
  }, 60000);
});
