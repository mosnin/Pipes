import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import type { Outcome } from "./evidence";
import { OUTCOME_KIND } from "./kinds";

export async function recent<T>(repos: RepositorySet, ctx: AppContext, kind: string, limit: number, refId?: string, oldest = false) {
  const { documents } = repos;
  const rows = documents.recent
    ? await documents.recent<T>(kind, ctx.workspaceId, limit, refId, oldest)
    : (await documents.list<T>(kind, { workspaceId: ctx.workspaceId, refId })).sort((a, b) => (oldest ? -1 : 1) * b.updatedAt.localeCompare(a.updatedAt));
  return rows.filter((d) => d.workspaceId === ctx.workspaceId && (refId === undefined || d.refId === refId)).slice(0, limit);
}

export async function outcomes(repos: RepositorySet, ctx: AppContext, id: string) {
  const count = 150;
  const rows = await recent<Outcome>(repos, ctx, OUTCOME_KIND, count + 1, id);
  return { rows: rows.slice(0, count).map((r) => r.data), more: rows.length > count };
}
