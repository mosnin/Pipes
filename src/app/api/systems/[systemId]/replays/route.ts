import { z } from "zod";
import { boundedJson } from "@/lib/api/body";
import { parse } from "@/domain/cloud/plan";
import { summarizeReplay } from "@/domain/observed/service";
import { ensureSystemInWorkspace, getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

const id = z.string().trim().min(1).max(160);
const rehearsal = z.object({ loopVersionId: id.optional(), versionId: id.optional(), scope: z.literal("activation").optional() });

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
    const body = request.body ? parse(rehearsal, await boundedJson(request, 8_192)) : {};
    const { replay, created } = await workflow.observed.replay(ctx, systemId, body);
    return ok({ replay: replay.practice ? summarizeReplay(replay) : replay, created }, created ? 201 : 200);
  } catch (error) {
    return workflowError(error);
  }
}
