import { createModelService } from "@/domain/dynamics/service";
import { checkReport } from "@/domain/dynamics/report";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

/** The workspace's system models (ADR 0004). */
export async function GET() {
  try {
    const { ctx, repositories } = await getWorkflowApp();
    return ok({ models: await createModelService(repositories).list(ctx) });
  } catch (error) {
    return workflowError(error);
  }
}

/** A new model from a template, a graph, or blank. */
export async function POST(request: Request) {
  try {
    const { ctx, repositories } = await getWorkflowApp();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const model = await createModelService(repositories).create(ctx, body);
    return ok({ model, check: checkReport(model.graph) }, 201);
  } catch (error) {
    return workflowError(error);
  }
}
