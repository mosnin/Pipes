import { z } from "zod";
import { checkSharedText } from "@/domain/cloud/catalog";
import { parse } from "@/domain/cloud/plan";
import { MAX_SAMPLE, MIN_SAMPLE } from "@/domain/loops/follow-up";
import type { ReleaseQuestion } from "@/domain/loops/service";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { boundedJson } from "@/lib/api/body";
import { HttpError } from "@/lib/api/errors";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

type Params = { params: Promise<{ loopId: string }> };
const id = z.string().trim().min(1).max(160);
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("activate"), versionId: id.optional(), expectedRev: z.number().int().positive().optional(), sample: z.number().int().min(MIN_SAMPLE).max(MAX_SAMPLE).optional(), requireReplay: z.boolean().optional(), rehearsalId: z.string().trim().min(1).max(250).optional(), schedules: z.boolean().optional() }),
  z.strictObject({ action: z.literal("propose"), version: z.record(z.string(), z.unknown()) }),
  z.strictObject({ action: z.literal("start"), versionId: id, activationId: id.optional(), key: id, input: z.string().max(16_384).optional() }),
  z.strictObject({ action: z.literal("pause") }),
  z.strictObject({ action: z.literal("archive") })
]);

export async function GET(request: Request, { params }: Params) {
  try {
    const { loopId } = await params;
    const { ctx, workflow } = await getWorkflowApp();
    const query = new URL(request.url).searchParams;
    if (query.has("followUp")) {
      const requested = parse(id.optional(), query.get("activation") ?? undefined);
      return ok({ followUp: await workflow.loops.followUp(ctx, loopId, requested) });
    }
    if (query.has("measure")) {
      return ok(await workflow.loops.measure(ctx, loopId, parse(id.optional(), query.get("version") ?? undefined)));
    }
    const loop = await workflow.loops.get(ctx, loopId);
    return ok({ loop, versions: await workflow.loops.history(ctx, loop.id) });
  } catch (error) {
    return workflowError(error);
  }
}

export async function POST(request: Request, { params }: Params) {
  try {
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") throw new HttpError(415, "json_required", "Use a JSON request.");
    const { loopId } = await params;
    const { ctx, workflow } = await getWorkflowApp();
    const body = parse(command, await boundedJson(request, 32_768));
    if (body.action === "propose") {
      checkSharedText(body.version);
      return ok(await workflow.loops.publishVersion(ctx, loopId, body.version));
    }
    if (body.action === "start") {
      checkSharedText(body.input ?? "");
      const digest = await sha256Hex(canonicalJson([ctx.workspaceId, ctx.actorId, loopId, body.key]));
      const run = await workflow.loops.startRun(ctx, loopId, {
        trigger: "manual", expectedVersion: body.versionId, expectedActivationId: body.activationId, input: body.input, idempotencyKey: "loop:" + digest
      });
      return ok({ runId: run.id, versionId: run.loopVersionId, activationId: run.loopActivationId });
    }
    if (body.action === "activate") {
      const proof = body.rehearsalId;
      if (proof && (!body.versionId || !body.expectedRev)) throw new HttpError(400, "bad_request", "Include the reviewed version and head revision.");
      const gate = proof ? (systemId: string, question: ReleaseQuestion) => workflow.observed.practiceGate(ctx, systemId, question, proof)
        : body.requireReplay ? (systemId: string, question: ReleaseQuestion) => workflow.observed.gate(ctx, systemId, question) : undefined;
      return ok({ loop: await workflow.loops.activate(ctx, loopId, body.versionId, { gate, paired: Boolean(proof), schedules: body.schedules, expectedRev: body.expectedRev, sample: body.sample }) });
    }
    return ok({ loop: body.action === "pause" ? await workflow.loops.pause(ctx, loopId) : await workflow.loops.archive(ctx, loopId) });
  } catch (error) {
    return workflowError(error);
  }
}
