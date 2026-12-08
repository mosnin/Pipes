import { createModelService } from "@/domain/dynamics/service";
import { runReport } from "@/domain/dynamics/report";
import { readRunOptions } from "@/lib/api/dynamics";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

type Params = { params: Promise<{ modelId: string }> };

/** Simulate a stored model. Nothing is saved, so a viewer may run it. */
export async function POST(request: Request, { params }: Params) {
  try {
    const { modelId } = await params;
    const { ctx, repositories } = await getWorkflowApp();
    const model = await createModelService(repositories).get(ctx, modelId);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return ok(runReport(model.graph, readRunOptions(body), typeof body.points === "number" ? body.points : 200));
  } catch (error) {
    return workflowError(error);
  }
}
