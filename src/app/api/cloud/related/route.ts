import { overview } from "@/domain/cloud/overview";
import { absent } from "@/domain/cloud/catalog";
import { related } from "@/domain/cloud/connected";
import { workGraph } from "@/domain/cloud/topology";
import { HttpError } from "@/lib/api/errors";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

export async function GET(request: Request) {
  try {
    const { repositories, ctx } = await getWorkflowApp();
    const params = new URL(request.url).searchParams;
    const focus = params.get("focus");
    if (!focus || focus.length > 160) throw absent();
    const quota = await repositories.rateLimits.consume({ bucket: "references:" + ctx.workspaceId + ":" + ctx.actorId,
      limit: 60, windowSeconds: 60, now: new Date().toISOString() });
    if (!quota.allowed) throw new HttpError(429, "rate_limited", "Try again shortly.", { retryAfterSeconds: quota.retryAfterSeconds });
    const record = workGraph(await overview(repositories, ctx)).nodes.find((node) => node.key === focus);
    if (!record) throw absent();
    return ok(await related(ctx, record, params.get("depth") === "1" ? 1 : 2, 30));
  } catch (error) { return workflowError(error); }
}
