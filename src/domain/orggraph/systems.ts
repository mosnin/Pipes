import {
  checkWire,
  createOpener,
  EMPTY_LIBRARY,
  flattenGraph,
  type Behaviour,
  type Library,
  type SgGraph,
  type SgNode
} from "@/domain/systemgraph";
import { wireId, type OrgEdge, type OrgNode, type OrgNodeKind, type OrgProblem } from "./model";

/**
 * The org graph's system nodes, wires and nesting come from S3 system graphs
 * (src/domain/systemgraph/recursion.ts), not from a second model. An app's
 * modelled inside is one published `SgGraph`, stored as an immutable
 * `system_version` (`sgv_` plus a content hash). Every node of it, at every
 * depth, becomes an org node addressed by that version and its S3 path:
 *
 *   urn:admetos:pipes:system_node:<sgv id>.<path>
 *
 * so a node's address never changes under it: a changed graph is a new
 * version with new addresses. The wiring is S3's own flattening, which by law
 * L4 is the true wiring between primitives; `levelView` in model.ts then
 * collapses it to any depth exactly as S3's `levelView` does (R3), which a
 * test checks. Only the org-level kinds S3 lacks (people, teams, apps,
 * mandates, claims) are added outside these graphs.
 */

export type NodeNote = { kind?: OrgNodeKind; load?: number };
export type WireNote = Partial<Pick<OrgEdge, "polarity" | "delay" | "capacity" | "volume">>;

export type OrgSystem = {
  /** The node the graph is the inside of: an app (`urn:admetos:app:<id>`) or a system. */
  root: string;
  /** The app that holds it. */
  app: string;
  /** The published version, `sgv_<32 hex>`, from `systemVersionIds`. */
  versionId: string;
  graph: SgGraph;
  lib?: Library;
  /** By S3 path: the org kind where the behaviour alone does not say it, and the work held. */
  nodes?: Readonly<Record<string, NodeNote>>;
  /** By `<target path>.<input port>`: what the wire carries a week, its sign, delay and capacity. */
  wires?: Readonly<Record<string, WireNote>>;
};

export const SG_VERSION_ID = /^sgv_[0-9a-f]{32}$/;
export const systemNodeUrn = (versionId: string, path: string) => `urn:admetos:pipes:system_node:${versionId}.${path}`;

/** The org kind a primitive's behaviour implies. */
export function kindOfBehaviour(b: Behaviour): OrgNodeKind {
  if (b.kind === "agent") return "agent";
  if (b.kind === "dynamics") return "stock";
  if (b.kind === "external") return "tool";
  return "system";
}

/**
 * One system graph as org nodes and wires. Expanded nodes (inline or by
 * reference) become `system` nodes holding their children; primitives take
 * their kind from the behaviour or the note. Wires that enter from the
 * graph's outer boundary are left to the org wiring outside it, so nothing is
 * drawn twice. Every wire is checked by S2's rule P1.
 */
export function fromSystemGraph(s: OrgSystem): { nodes: OrgNode[]; edges: OrgEdge[]; problems: OrgProblem[] } {
  if (!SG_VERSION_ID.test(s.versionId)) throw new Error(`${s.versionId} is not a system version id.`);
  const lib = s.lib ?? EMPTY_LIBRARY;
  const open = createOpener(lib);
  const nodes: OrgNode[] = [];
  const walk = (g: SgGraph, prefix: string, parent: string): void => {
    for (const n of g.nodes) {
      const path = prefix + n.id;
      const id = systemNodeUrn(s.versionId, path);
      const opened = open(n);
      const note = s.nodes?.[path] ?? {};
      const kind: OrgNodeKind = note.kind ?? ("behaviour" in opened ? kindOfBehaviour(opened.behaviour) : "system");
      nodes.push({ id, kind, name: n.name, app: s.app, parent, vsm: n.role, load: note.load, iface: n.iface });
      if ("graph" in opened) walk(opened.graph, `${path}.`, id);
    }
  };
  walk(s.graph, "", s.root);

  const flat = flattenGraph(s.graph, lib);
  const ifaceOf = new Map(flat.boxes.map((b) => [b.path, b.iface]));
  const edges: OrgEdge[] = [];
  const problems: OrgProblem[] = [];
  flat.boxes.forEach((box, k) => {
    for (const [port, src] of Object.entries(flat.inputs[k]).sort(([a], [b]) => a.localeCompare(b))) {
      if ("outer" in src) continue;
      const from = systemNodeUrn(s.versionId, src.path);
      const to = systemNodeUrn(s.versionId, box.path);
      const out = ifaceOf.get(src.path)?.outputs.find((p) => p.name === src.port);
      const inp = box.iface.inputs.find((p) => p.name === port);
      const id = wireId(out?.kind ?? "information", from, to, `${src.port}>${port}`);
      if (!out || !inp) {
        problems.push({ wire: id, code: "unknown_port", message: `${src.path}.${src.port} or ${box.path}.${port} is not declared.` });
        continue;
      }
      const reason = checkWire(out, inp);
      if (reason) {
        problems.push({ wire: id, code: "P1", message: reason });
        continue;
      }
      const note = s.wires?.[`${box.path}.${port}`] ?? {};
      edges.push({
        id,
        kind: out.kind,
        from,
        fromPort: src.port,
        to,
        toPort: port,
        type: out,
        source: "model",
        volume: note.volume ?? 0,
        polarity: note.polarity,
        delay: note.delay,
        capacity: note.capacity,
        observed: (note.volume ?? 0) > 0
      });
    }
  });
  return { nodes, edges, problems };
}

/** Every node of a graph with its S3 path, depth first, in node order. */
export function sgPaths(g: SgGraph, lib: Library = EMPTY_LIBRARY, prefix = ""): Array<{ path: string; node: SgNode }> {
  const open = createOpener(lib);
  return g.nodes.flatMap((n) => {
    const opened = open(n);
    const here = { path: prefix + n.id, node: n };
    return "graph" in opened ? [here, ...sgPaths(opened.graph, lib, `${prefix}${n.id}.`)] : [here];
  });
}
