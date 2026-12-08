import { DESIGN_KIND } from "@/domain/design/service";
import type { createRunService } from "@/domain/runs/service";
import type { WorkflowSnapshot } from "@/domain/runs/types";
import type { RecordChange } from "@/lib/admetos/events-contract";
import type { AppContext, RepositorySet, StoredDocument } from "@/lib/repositories/contracts";

// Runs an agent finished and a person marked wrong (src/domain/runs/correction.ts), for the
// corrections tests and the conformance kit.

/**
 * An in-memory store with Convex's commit semantics that keeps the Admetos events each commit carries.
 * `links` maps a user id to the Admetos subject their account is linked to (`users.admetosSubject`).
 */
export function correctionRepos(snapshot: WorkflowSnapshot, links: Record<string, string> = {}) {
  const docs = new Map<string, StoredDocument<any>>();
  const events: RecordChange[] = [];
  const key = (kind: string, id: string) => `${kind}/${id}`;
  const now = () => new Date().toISOString();
  const write = (d: { kind: string; id: string; workspaceId: string; refId?: string; data: unknown }) => {
    const prev = docs.get(key(d.kind, d.id));
    docs.set(key(d.kind, d.id), { ...d, createdAt: prev?.createdAt ?? now(), updatedAt: now() } as StoredDocument<any>);
  };
  const repos = {
    documents: {
      async get(kind: string, id: string) {
        return docs.get(key(kind, id)) ?? null;
      },
      async put(input: any) {
        write(input);
        return docs.get(key(input.kind, input.id));
      },
      async list(kind: string, filter: { refId?: string }) {
        return [...docs.values()].filter((d) => d.kind === kind && (!filter.refId || d.refId === filter.refId));
      },
      async commit(input: any) {
        const existing = docs.get(key(input.put.kind, input.put.id));
        const currentRev = existing ? Number(existing.data?.rev ?? 0) : -1;
        if (currentRev !== input.put.expectedRev) return { ok: false, currentRev };
        const { expectedRev: _e, ...put } = input.put;
        for (const d of [put, ...(input.inserts ?? [])]) write(d);
        events.push(...(input.events ?? []));
        return { ok: true };
      }
    },
    systems: {
      async getBundle() {
        return { system: { id: "sys", workspaceId: "wks", name: "Refunds" }, nodes: snapshot.nodes.map((n) => ({ ...n })), pipes: snapshot.pipes.map((p) => ({ ...p })), versions: [] };
      }
    },
    users: {
      async admetosSubject(userId: string) {
        return links[userId] ?? null;
      }
    },
    audits: { async add() {} }
  } as unknown as RepositorySet;
  write({ kind: DESIGN_KIND, id: "sys", workspaceId: "wks", refId: "sys", data: { steps: snapshot.steps, routes: snapshot.routes, nodeDefinitions: {}, subsystems: [] } });
  return { repos, docs, events };
}

export const refundFlow: WorkflowSnapshot = {
  nodes: [
    { id: "in", type: "Input", title: "Request in" },
    { id: "pay", type: "Action", title: "Pay the refund" }
  ],
  pipes: [{ id: "p1", fromNodeId: "in", toNodeId: "pay" }],
  steps: {},
  routes: { p1: { routeKind: "success" } }
};

export const admetosAgent: AppContext = { userId: "usr_1", workspaceId: "wks", role: "Owner", plan: "Pro", actorType: "agent", actorId: "admetos:agt_refunder01" } as AppContext;
export const person: AppContext = { ...admetosAgent, actorType: "user", actorId: "usr_1" };

/** An agent walks the refund flow to the end. */
export async function finishedRun(ctx: AppContext, runs: ReturnType<typeof createRunService>) {
  const run = await runs.start(ctx, { systemId: "sys", trigger: "mcp", input: { note: "customer typed this" } });
  let current = run;
  for (let i = 0; i < 4 && current.status === "running"; i++) current = await runs.complete(ctx, run.id, { outcome: "success", output: { said: "private output" }, notes: "private note" });
  return current;
}

