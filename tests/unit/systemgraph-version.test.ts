import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createWorkflowServices } from "@/domain/workflow";
import { normalizeContent } from "@/domain/systemgraph/normalize";
import type { SgGraph } from "@/domain/systemgraph/recursion";
import { systemVersionIds } from "@/domain/systemgraph/version";
import type { AppContext } from "@/lib/repositories/contracts";
import { lsystem, lsystemRoot } from "../support/lsystem";
import { randomInterface, randomSgGraph, rng, seeds } from "../support/systemgraph-arbitraries";

// Property runs are long on a loaded machine; the work, not the clock, is what is tested.
vi.setConfig({ testTimeout: 300_000 });
fc.configureGlobal({ seed: 20261208, numRuns: 60 });

/** The same value with every object's keys in a random order. */
function shuffleKeys(value: unknown, r: ReturnType<typeof rng>): unknown {
  if (Array.isArray(value)) return value.map((v) => shuffleKeys(v, r));
  if (!value || typeof value !== "object") return value;
  const entries = Object.entries(value as Record<string, unknown>);
  for (let i = entries.length - 1; i > 0; i--) {
    const j = r.int(0, i);
    [entries[i], entries[j]] = [entries[j], entries[i]];
  }
  return Object.fromEntries(entries.map(([k, v]) => [k, shuffleKeys(v, r)]));
}

describe("system versions", () => {
  it("the version id is the hash of the canonical content, stable under key reordering", async () => {
    await fc.assert(
      fc.asyncProperty(seeds, async (s) => {
        const r = rng(s);
        const content = { graph: randomSgGraph(r, randomInterface(r), 2), templates: {} };
        const a = await systemVersionIds(content);
        const b = await systemVersionIds(shuffleKeys(content, r) as typeof content);
        const renamed = { ...content, graph: { ...content.graph, nodes: content.graph.nodes.map((n, i) => (i === 0 ? { ...n, name: `${n.name}!` } : n)) } };
        const c = await systemVersionIds(renamed);
        return a.versionId === b.versionId && a.contentHash === b.contentHash && a.versionId === `sgv_${a.contentHash.slice(0, 32)}` && c.versionId !== a.versionId;
      })
    );
  });

  it("normalizing keeps a valid graph as it is, so stored content round-trips", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const content = { graph: randomSgGraph(r, randomInterface(r), 2), templates: lsystem(2, 1).templates };
        return JSON.stringify(normalizeContent(JSON.parse(JSON.stringify(content)))) === JSON.stringify(normalizeContent(content));
      })
    );
  });

  it("names the first field it cannot read", () => {
    expect(() => normalizeContent({ graph: { nodes: [{ id: "a", name: "A", iface: {}, behaviour: { kind: "spell" } }] } })).toThrow(/graph\.nodes\[0\]\.behaviour\.kind/);
    expect(() => normalizeContent({ graph: { nodes: [{ id: "a", name: "A", iface: {}, behaviour: { kind: "opaque" }, ref: "b" }] } })).toThrow(/exactly one of/);
    expect(() => normalizeContent({ graph: { outer: { inputs: [{ name: "x", kind: "magic", schema: { type: "number" } }] } } })).toThrow(/graph\.outer\.inputs\[0\]\.kind/);
  });
});

describe("the system graph store", () => {
  async function world() {
    const repos = createMockRepositories();
    const seeded = await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" });
    const owner: AppContext = { ...seeded, plan: "Builder" };
    const viewer: AppContext = { ...owner, userId: "usr_viewer", actorId: "usr_viewer", role: "Viewer" };
    const other = await repos.users.provision({ externalId: "mock|usr_2", email: "other@pipes.local", name: "Sam Okafor" });
    const intruder: AppContext = { ...other, plan: "Builder" };
    const systemId = (await repos.systems.list(owner.workspaceId))[0]!.id;
    const second = await repos.systems.create({ workspaceId: owner.workspaceId, userId: owner.userId, name: "Second", description: "" });
    return { repos, owner, viewer, intruder, systemId, second, graphs: createWorkflowServices(repos).systemGraphs };
  }
  const refusal = (p: Promise<unknown>) => p.then(() => null, (e: Error & { code?: string }) => e.code ?? e.constructor.name);
  const tree = { graph: lsystemRoot(4), templates: lsystem(2, 1).templates };

  it("saves a draft, publishes it once, and serves a level view", async () => {
    const { owner, systemId, graphs } = await world();
    const saved = await graphs.saveDraft(owner, systemId, tree);
    expect(saved.problems).toEqual([]);
    const first = await graphs.publish(owner, systemId);
    const again = await graphs.publish(owner, systemId);
    expect(first.created).toBe(true);
    expect(again).toMatchObject({ created: false, version: { id: first.version.id } });
    expect((await graphs.history(owner, systemId)).map((v) => v.id)).toEqual([first.version.id]);
    expect((await graphs.view(owner, systemId, { level: 1 })).view.boxes.map((b) => b.path)).toEqual(["tree"]);
    expect((await graphs.view(owner, systemId, { level: 2 })).view.boxes.map((b) => b.path)).toEqual(["tree.b0", "tree.j0", "tree.b1"]);
  });

  it("preserves identical publications in two workflows and checks the reviewed revision", async () => {
    const { graphs, owner, systemId, second } = await world();
    const a = await graphs.saveDraft(owner, systemId, tree, -1);
    await graphs.saveDraft(owner, second, tree, -1);
    const first = await graphs.publish(owner, systemId, a.head.rev);
    const copy = await graphs.publish(owner, second);
    expect(copy.version.id).toBe(first.version.id);
    expect((await graphs.get(owner, second)).published?.systemId).toBe(second);
    expect((await graphs.get(owner, systemId)).published?.systemId).toBe(systemId);
    expect(await refusal(graphs.publish(owner, systemId, a.head.rev))).toBe("conflict");
    expect(await refusal(graphs.saveDraft(owner, systemId, tree, a.head.rev))).toBe("conflict");
  });

  it("keeps a draft with problems but refuses to publish it", async () => {
    const { owner, systemId, graphs } = await world();
    const broken: SgGraph = { ...tree.graph, inputs: {} };
    const saved = await graphs.saveDraft(owner, systemId, { graph: broken, templates: tree.templates });
    expect(saved.problems.map((p) => p.code)).toContain("missing_source");
    expect(await refusal(graphs.publish(owner, systemId))).toBe("bad_request");
  });

  it("refuses a reference that would make a system contain itself (R1)", async () => {
    const { owner, systemId, second, graphs } = await world();
    const iface = { inputs: [], outputs: [] };
    const pointing = (target: string) => ({ graph: { outer: iface, nodes: [{ id: "inner", name: "Inner", iface, ref: target }], inputs: {}, outputs: {} }, templates: {} });
    await graphs.saveDraft(owner, second, pointing(systemId));
    await graphs.saveDraft(owner, systemId, { graph: { outer: iface, nodes: [], inputs: {}, outputs: {} }, templates: {} });
    await graphs.publish(owner, systemId);
    await graphs.publish(owner, second);
    const { problems } = await graphs.saveDraft(owner, systemId, pointing(second));
    expect(problems.map((p) => p.code)).toContain("R1");
    expect(await refusal(graphs.publish(owner, systemId))).toBe("bad_request");
  });

  it("answers not found for another workspace's system, and lets a viewer read but not write", async () => {
    const { owner, viewer, intruder, systemId, graphs } = await world();
    await graphs.saveDraft(owner, systemId, tree);
    expect(await refusal(graphs.get(intruder, systemId))).toBe("not_found");
    expect(await refusal(graphs.saveDraft(intruder, systemId, tree))).toBe("not_found");
    expect(await refusal(graphs.view(intruder, systemId, { level: 1 }))).toBe("not_found");
    expect((await graphs.get(viewer, systemId)).head?.systemId).toBe(systemId);
    expect(await refusal(graphs.saveDraft(viewer, systemId, tree))).not.toBeNull();
    expect(await refusal(graphs.get({ ...owner, systemScope: "sys_other" }, systemId))).toBe("not_found");
  });
});
