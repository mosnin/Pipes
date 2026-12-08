import type { WorkflowSnapshot } from "./types";

/**
 * What version a run ran. A run freezes the workflow as it stands (nodes, pipes, step specs,
 * routes, rails), so its version is the hash of exactly that content: two runs share a version id
 * only when they ran the same thing. A named version (system_versions) records the graph alone, so
 * a run carries a name only when the graph it froze is that named graph; edit the graph after
 * naming a version and runs go back to unnamed until someone names the new one.
 */

/** JSON with sorted keys and no undefined, so equal content always serializes the same way. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The version id of a frozen workflow: `wfv_` and the first 128 bits of its content hash. */
export async function snapshotVersionId(snapshot: WorkflowSnapshot): Promise<string> {
  return `wfv_${(await sha256Hex(canonicalJson(snapshot))).slice(0, 32)}`;
}

type Graph = { nodes: string; pipes: string };

function graphKey(nodes: { id: string; type: string; title: string; description?: string }[], pipes: { from: string; to: string }[]): Graph {
  return {
    nodes: canonicalJson([...nodes].map((n) => ({ id: n.id, type: n.type, title: n.title, description: n.description || undefined })).sort((a, b) => a.id.localeCompare(b.id))),
    pipes: canonicalJson(pipes.map((p) => `${p.from}>${p.to}`).sort())
  };
}

/** The graph a named version recorded (a pipes_schema_v1 export), or null when it cannot be read. */
function exportedGraph(exported: string, systemId: string): Graph | null {
  try {
    const doc = JSON.parse(exported) as {
      nodes?: { id: string; systemId: string; type: string; title: string; description?: string }[];
      ports?: { id: string; nodeId: string }[];
      pipes?: { systemId: string; fromPortId: string; toPortId: string }[];
    };
    const nodeOfPort = new Map((doc.ports ?? []).map((p) => [p.id, p.nodeId]));
    const nodes = (doc.nodes ?? []).filter((n) => n.systemId === systemId);
    const pipes = (doc.pipes ?? [])
      .filter((p) => p.systemId === systemId)
      .map((p) => ({ from: nodeOfPort.get(p.fromPortId) ?? "", to: nodeOfPort.get(p.toPortId) ?? "" }))
      .filter((p) => p.from && p.to);
    return graphKey(nodes, pipes);
  } catch {
    return null;
  }
}

/** The newest named version whose graph is the one this snapshot froze, if any. */
export function namedVersionFor<V extends { id: string; name: string; createdAt: string; snapshot: string }>(versions: readonly V[], systemId: string, snapshot: WorkflowSnapshot): V | undefined {
  const frozen = graphKey(snapshot.nodes, snapshot.pipes.map((p) => ({ from: p.fromNodeId, to: p.toNodeId })));
  return [...versions]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .find((v) => {
      const named = exportedGraph(v.snapshot, systemId);
      return named !== null && named.nodes === frozen.nodes && named.pipes === frozen.pipes;
    });
}
