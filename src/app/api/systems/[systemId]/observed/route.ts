import { ensureSystemInWorkspace, getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

type Params = { params: Promise<{ systemId: string }> };

/** The workflow's design beside what its runs did, and what other apps link to it (docs/observed.md). */
export async function GET(_: Request, { params }: Params) {
  try {
    const { systemId } = await params;
    const { ctx, repositories, workflow } = await getWorkflowApp();
    await ensureSystemInWorkspace(repositories, ctx, systemId);
    return ok(await workflow.observed.map(ctx, systemId));
  } catch (error) {
    return workflowError(error);
  }
}
