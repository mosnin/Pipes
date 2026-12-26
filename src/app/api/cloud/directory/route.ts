import { parse } from "@/domain/cloud/plan";
import { directory, projectId } from "@/domain/cloud/sharing";
import { boundedJson } from "@/lib/api/body";
import { HttpError } from "@/lib/api/errors";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

export async function GET(request: Request) {
  try {
    const { repositories, ctx } = await getWorkflowApp();
    const id = parse(projectId, new URL(request.url).searchParams.get("project"));
    return ok(await directory(repositories, ctx, id));
  } catch (error) { return workflowError(error); }
}

export async function PUT(request: Request) {
  try {
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      throw new HttpError(415, "json_required", "Use a JSON request.");
    }
    const { repositories, ctx } = await getWorkflowApp();
    const id = parse(projectId, new URL(request.url).searchParams.get("project"));
    const rate = await repositories.rateLimits.consume({ bucket: "directory:" + ctx.workspaceId + ":" + ctx.actorId,
      limit: 12, windowSeconds: 60, now: new Date().toISOString() });
    if (!rate.allowed) throw new HttpError(429, "rate_limited", "Try again shortly.", { retryAfterSeconds: rate.retryAfterSeconds });
    return ok(await directory(repositories, ctx, id, await boundedJson(request, 1024)));
  } catch (error) { return workflowError(error); }
}
