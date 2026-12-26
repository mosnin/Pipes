import { overview } from "@/domain/cloud/overview";
import { authorize } from "@/domain/cloud/catalog";
import { workGraph } from "@/domain/cloud/topology";
import { graphConfig, graphNeighbors, syncProjection } from "@/lib/cloud/aura";
import { HttpError } from "@/lib/api/errors";
import { getServerApp } from "@/lib/composition/server";
import { ok, workflowError } from "@/lib/api/workflow";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const { repositories, ctx } = await getServerApp();
    authorize(ctx);
    const config = graphConfig();
    const focus = new URL(request.url).searchParams.get("focus");
    if (!config || !focus) return ok({ enabled: !!config });
    const graph = workGraph(await overview(repositories, ctx));
    const result = await graphNeighbors(config, graph, ctx.workspaceId, focus);
    return ok({ enabled: true, result });
  } catch (e) {
    return workflowError(e);
  }
}

/** An authenticated admin requests a snapshot, never an arbitrary query. */
export async function POST(request: Request) {
  try {
    const { repositories, ctx } = await getServerApp();
    authorize(ctx, "rails.manage");
    if (ctx.actorType !== "user" || request.headers.get("x-fabric-workspace") !== ctx.workspaceId) {
      throw new HttpError(403, "forbidden", "An administrator must confirm the workspace.");
    }
    const config = graphConfig();
    if (!config) throw new HttpError(503, "not_configured", "Neo4j is not configured.");
    const at = Date.now();
    const limit = await repositories.rateLimits.consume({ bucket: "graph:" + ctx.workspaceId, limit: 4, windowSeconds: 60, now: new Date(at).toISOString() });
    if (!limit.allowed) throw new HttpError(429, "rate_limited", "Wait a minute before refreshing the projection.");
    const graph = workGraph(await overview(repositories, ctx));
    const result = await syncProjection(config, graph, ctx.workspaceId, at);
    await repositories.audits.add({ actorType: ctx.actorType, actorId: ctx.actorId, workspaceId: ctx.workspaceId,
      action: "cloud.graph_synced", targetType: "workspace", targetId: ctx.workspaceId, outcome: "success", metadata: JSON.stringify(result) });
    return ok(result);
  } catch (e) {
    return workflowError(e);
  }
}
