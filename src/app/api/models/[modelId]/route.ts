import { createModelService } from "@/domain/dynamics/service";
import { checkReport } from "@/domain/dynamics/report";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

type Params = { params: Promise<{ modelId: string }> };

/** A model with its problems and loops. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const { modelId } = await params;
    const { ctx, repositories } = await getWorkflowApp();
    const model = await createModelService(repositories).get(ctx, modelId);
    return ok({ model, check: checkReport(model.graph) });
  } catch (error) {
    return workflowError(error);
  }
}

/** Replace the graph, name or description. Send the rev you read. */
export async function PUT(request: Request, { params }: Params) {
  try {
    const { modelId } = await params;
    const { ctx, repositories } = await getWorkflowApp();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const model = await createModelService(repositories).update(ctx, modelId, body);
    return ok({ model, check: checkReport(model.graph) });
  } catch (error) {
    return workflowError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { modelId } = await params;
    const { ctx, repositories } = await getWorkflowApp();
    await createModelService(repositories).remove(ctx, modelId);
    return ok({ deleted: modelId });
  } catch (error) {
    return workflowError(error);
  }
}
