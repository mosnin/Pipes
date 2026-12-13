import type { ReleaseQuestion } from "@/domain/loops/service";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

type Params = { params: Promise<{ loopId: string }> };

/** A loop and every version. */
export async function GET(_request: Request, { params }: Params) {
  try {
    const { loopId } = await params;
    const { ctx, workflow } = await getWorkflowApp();
    const loop = await workflow.loops.get(ctx, loopId);
    return ok({ loop, versions: await workflow.loops.history(ctx, loop.id) });
  } catch (error) {
    return workflowError(error);
  }
}

/**
 * Activate a version, pause or archive. The service refuses anyone but a person with loops.manage,
 * so a token never gets further than this route's session check does.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { loopId } = await params;
    const { ctx, workflow } = await getWorkflowApp();
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; versionId?: unknown; requireReplay?: unknown };
    // Opt-in release gate (docs/observed.md): only with requireReplay does a replay decide.
    const gate = body.requireReplay === true ? (systemId: string, question: ReleaseQuestion) => workflow.observed.gate(ctx, systemId, question) : undefined;
    const loop =
      body.action === "activate"
        ? await workflow.loops.activate(ctx, loopId, typeof body.versionId === "string" ? body.versionId : undefined, { gate })
        : body.action === "pause"
          ? await workflow.loops.pause(ctx, loopId)
          : body.action === "archive"
            ? await workflow.loops.archive(ctx, loopId)
            : null;
    if (!loop) return workflowError(new Error("action must be activate, pause or archive."));
    return ok({ loop });
  } catch (error) {
    return workflowError(error);
  }
}
