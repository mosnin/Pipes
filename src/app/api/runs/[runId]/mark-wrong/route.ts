import { ensureCan, getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

type Params = { params: Promise<{ runId: string }> };

/** A person says a completed run got it wrong (src/domain/runs/correction.ts). */
export async function POST(_request: Request, { params }: Params) {
  try {
    const { runId } = await params;
    const { ctx, workflow } = await getWorkflowApp();
    ensureCan(ctx, "runs.operate");
    const run = await workflow.runs.markWrong(ctx, runId);
    return ok({ markedWrong: run.markedWrong });
  } catch (error) {
    return workflowError(error);
  }
}
