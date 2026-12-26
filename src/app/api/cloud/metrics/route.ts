import { boundedJson } from "@/lib/api/body";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";
import { HttpError } from "@/lib/api/errors";
import { serviceMetrics } from "@/lib/cloud/monitoring";

export async function GET() {
  try {
    const { repositories, ctx } = await getWorkflowApp();
    return ok(await serviceMetrics(repositories.documents, ctx));
  } catch (error) { return workflowError(error); }
}

export async function PUT(request: Request) {
  try {
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      throw new HttpError(415, "json_required", "Use a JSON request.");
    }
    const { repositories, ctx } = await getWorkflowApp();
    return ok(await serviceMetrics(repositories.documents, ctx, await boundedJson(request, 1024)));
  } catch (error) { return workflowError(error); }
}
