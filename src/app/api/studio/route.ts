import { z } from "zod";
import {saveMerge} from "@/domain/studio/merge/contract";
import { parse } from "@/domain/cloud/plan";
import { studioId, studioService, studyId } from "@/domain/studio/service";
import { boundedJson } from "@/lib/api/body";
import { HttpError } from "@/lib/api/errors";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";
import { classify, replayed, timeOperation, traceResponse } from "@/lib/cloud/monitoring";

const operation = z.union([
  z.strictObject({ merge:saveMerge }),
  z.strictObject({ book: z.unknown(), parent: studioId.optional() }),
  z.strictObject({ release: studioId, spec: z.unknown() }),
  z.strictObject({ recheck:studyId })
]);

function respond(request: Request, response: Response) {
  response.headers.set("Cache-Control", "private, no-store");
  return traceResponse(request, response);
}

export async function GET(request: Request) {
  try {
    const { ctx, repositories } = await getWorkflowApp();
    const service = studioService(repositories);
    const query = new URL(request.url).searchParams;
    const data = query.has("study") ? await service.result(ctx, query.get("study")!) :
      query.has("history") ? await service.history(ctx, query.get("history") || undefined) :
      query.has("id") ? await service.version(ctx, query.get("id")!) : await service.list(ctx);
    return respond(request, ok(data));
  } catch (error) { return respond(request, workflowError(error)); }
}

export async function POST(request: Request) {
  let finish: ReturnType<typeof timeOperation> | undefined;
  try {
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
      throw new HttpError(415, "json_required", "Use a JSON request.");
    const { ctx, repositories } = await getWorkflowApp();
    finish = timeOperation(repositories.documents, ctx.workspaceId, "workspace");
    const input = parse(operation, await boundedJson(request));
    const heavy = "merge" in input || "spec" in input || "recheck" in input;
    const rate = await repositories.rateLimits.consume({
      bucket: `cloud:${ctx.workspaceId}:${ctx.actorId}:${heavy ? "simulation" : "write"}`,
      limit: heavy ? 12 : 120, windowSeconds: 60, now: new Date().toISOString()
    });
    if (!rate.allowed) throw new HttpError(429, "rate_limited", "Try again shortly.", { retryAfterSeconds: rate.retryAfterSeconds });
    const service = studioService(repositories);
    const result = "merge" in input ? await service.merge(ctx,input.merge) : "recheck" in input ? await service.replay(ctx,input.recheck) : "spec" in input ?
      await service.run(ctx, input.release, input.spec) : await service.save(ctx, input.book, input.parent);
    finish("ok", replayed(result));
    return respond(request, ok(result));
  } catch (error) {
    finish?.(classify(error));
    return respond(request, workflowError(error));
  }
}
