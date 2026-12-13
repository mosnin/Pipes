import { ensureSystemInWorkspace, getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

type Params = { params: Promise<{ systemId: string }> };

/** Replays of this workflow, newest first. */
export async function GET(_: Request, { params }: Params) {
  try {
    const { systemId } = await params;
    const { ctx, repositories, workflow } = await getWorkflowApp();
    await ensureSystemInWorkspace(repositories, ctx, systemId);
    return ok(await workflow.observed.listReplays(ctx, systemId));
  } catch (error) {
    return workflowError(error);
  }
}

/**
 * Replay the finished runs through a candidate version and the version running now. Body:
 * `{ loopVersionId? }` or `{ versionId? }`; neither replays the design as it stands.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { systemId } = await params;
    const { ctx, repositories, workflow } = await getWorkflowApp();
    await ensureSystemInWorkspace(repositories, ctx, systemId);
    const body = (await request.json().catch(() => ({}))) as { loopVersionId?: unknown; versionId?: unknown };
    const { replay, created } = await workflow.observed.replay(ctx, systemId, {
      loopVersionId: typeof body.loopVersionId === "string" ? body.loopVersionId : undefined,
      versionId: typeof body.versionId === "string" ? body.versionId : undefined
    });
    return ok({ replay, created }, created ? 201 : 200);
  } catch (error) {
    return workflowError(error);
  }
}
