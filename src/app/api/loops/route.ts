import { z } from "zod";
import { checkSharedText } from "@/domain/cloud/catalog";
import { parse } from "@/domain/cloud/plan";
import { boundedJson } from "@/lib/api/body";
import { HttpError } from "@/lib/api/errors";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

// The version service validates measures, triggers, skill names and workflow ownership.
const input = z.strictObject({
  systemId: z.string().min(1).max(160), name: z.string().trim().min(1).max(120),
  version: z.record(z.string(), z.unknown())
});

export async function POST(request: Request) {
  try {
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new HttpError(415, "json_required", "Use a JSON request.");
    const { ctx, workflow } = await getWorkflowApp();
    const spec = parse(input, await boundedJson(request, 30_000));
    checkSharedText(spec);
    return ok(await workflow.loops.create(ctx, spec));
  } catch (error) {
    return workflowError(error);
  }
}
