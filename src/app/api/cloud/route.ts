import { decisionOf } from "@/domain/cloud/providers/guard-metrics";
import { classify, replayed, timeOperation, traceResponse } from "@/lib/cloud/monitoring";
import { z } from "zod";
import { claimSchema } from "@/domain/cloud/stress/schema";
import { benchmarks } from "@/domain/cloud/benchmarks";
import { saveChangeSchema } from "@/domain/cloud/upgrade";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
import { overview, evidence, activity, reviews, queue, compareDecision } from "@/domain/cloud/overview";
import { parse } from "@/domain/cloud/plan";
import { boundedJson } from "@/lib/api/body";
import { HttpError } from "@/lib/api/errors";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

const identifier = z.string().regex(/^[a-z]+_[0-9a-f]{32}$/);
const key = z.string().trim().min(1).max(160);
const write = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("register"), spec: z.unknown(), key }),
  z.strictObject({ action: z.literal("trials"), batch: z.unknown() }),
  z.strictObject({ action: z.literal("placement"), request: z.unknown(), policy: z.unknown().optional() }),
  z.strictObject({action:z.literal("coordinate"),request:z.unknown()}),
  z.strictObject({action:z.literal("reserve"),request:z.unknown()}),
  z.strictObject({action:z.literal("timed"),request:z.unknown(),policy:z.unknown().optional()}),
  z.strictObject({action:z.literal("signals"),request:z.unknown(),policy:z.unknown().optional()}),
  z.strictObject({action:z.literal("turns"),request:z.unknown(),policy:z.unknown().optional()}),
  z.strictObject({action:z.literal("measurements"),request:z.unknown(),policy:z.unknown().optional()}),
  z.strictObject({ action: z.literal("commission"), experiment:z.string().regex(/^sx_[a-f0-9]{32}$/), policy:z.unknown().optional() }),
  z.strictObject({ action: z.literal("upgrade"), change: saveChangeSchema }),
  z.strictObject({ action: z.literal("feedback"), spec:z.unknown(), parent:identifier.optional() }),
  z.strictObject({ action: z.literal("combine"), spec:z.unknown(), parent:identifier.optional() }),
  z.strictObject({ action: z.literal("design"), intent: z.unknown() }),
  z.strictObject({ action: z.literal("draft"), plan: z.unknown().optional(), brief: z.unknown().optional(), parent: identifier.optional() }),
  z.strictObject({ action: z.literal("evaluate"), version: identifier, options: z.unknown().optional() }),
  z.strictObject({ action: z.literal("reprioritize"), version: identifier, snapshot: z.string().regex(/^[0-9a-f]{64}$/) }),
  z.strictObject({ action: z.enum(["voteDraft", "decisionDraft"]), benchmark: identifier }),
  z.strictObject({ action: z.literal("refine"), report: identifier, stress:claimSchema.optional() }),
  z.strictObject({ action: z.literal("review"), version: identifier, decision: z.enum(["publish", "retire", "test"]), report: identifier.optional(),
    testing: z.strictObject({ revision: z.number().int().nonnegative(), projects: z.number().int().min(1).max(120) }).optional() }),
  z.strictObject({ action: z.literal("launch"), version: identifier, input: z.string().default(""), key }),
  z.strictObject({ action: z.literal("command"), project: identifier, command: z.unknown(), key })
]);

async function cloud() {
  const { ctx, workflow, repositories } = await getWorkflowApp();
  const runtime = { repos: repositories, runs: workflow.runs, now: Date.now };
  return { ctx, repositories, versions: catalog(runtime), jobs: projects(runtime), tests: benchmarks(runtime) };
}

export async function GET(request: Request) {
  return traceResponse(request, await read(request));
}

async function read(request: Request) {
  try {
    const { ctx, repositories, versions, jobs, tests } = await cloud();
    const params = new URL(request.url).searchParams;
    if (params.has("connections")) {
      const {inspectionSnapshot}=await import("@/lib/admetos/inspection");
      if (params.has("version")===params.has("project")) throw new HttpError(400,"bad_request","Select a version or a project.");
      let result;
      if(params.has("project")){
        const detail=await jobs.detail(ctx,parse(identifier,params.get("project")));
        result=await inspectionSnapshot(ctx,repositories,{...detail,version:detail.project.version});
      }else{
        const v=await versions.version(ctx,parse(identifier,params.get("version")));
        result=await inspectionSnapshot(ctx,repositories,{plan:v.plan,version:v.id});
      }
      const res=ok(result);
      res.headers.set("cache-control","private, no-store");
      return res;
    }
    if (params.has("benchmarks")) return ok(await tests.list(ctx));
    if (params.has("benchmark")) return ok(await tests.result(ctx, parse(identifier, params.get("benchmark"))));
    if (params.has("usages")) return ok(await versions.usages(ctx, parse(identifier, params.get("usages"))));
    if (params.has("impact")) {
      const rate = await repositories.rateLimits.consume({ bucket: `impact:${ctx.workspaceId}:${ctx.actorId}`,
        limit: 40, windowSeconds: 60, now: new Date().toISOString() });
      if (!rate.allowed) throw new HttpError(429, "rate_limited", "Try again shortly.", { retryAfterSeconds: rate.retryAfterSeconds });
      return ok(await versions.impact(ctx, { root: params.get("impact"), path: params.get("path"), replacement: params.get("replacement") },
        parse(z.coerce.number().int().min(0).max(8192), params.get("offset") ?? 0), 12));
    }
    if (params.has("version")) return ok(await versions.version(ctx, parse(identifier, params.get("version"))));
    if (params.has("report")) return ok(await versions.report(ctx, parse(identifier, params.get("report"))));
    if (params.has("shadow")) return ok(await compareDecision(repositories, ctx, parse(identifier, params.get("shadow"))));
    if (params.has("learning")) return ok(await versions.learning(ctx, parse(identifier, params.get("learning"))));
    if (params.has("evidence")) return ok(await evidence(repositories, ctx, parse(identifier, params.get("evidence"))));
    if (params.has("project")) return ok(await jobs.detail(ctx, parse(identifier, params.get("project")), true));
    if (params.has("queue")) return ok(await queue(repositories, ctx, Date.now(), undefined, 10, params.get("queue")==="timed", params.get("queue")==="measurements", params.get("cursor")?.slice(0,4096), params.get("queue")==="turns",undefined,params.get("queue")==="signals",params.get("queue")==="timed"));
    if (params.has("reviews")) return ok(await reviews(repositories, ctx));
    if (params.has("activity")) return ok(await activity(repositories, ctx));
    return ok(await overview(repositories, ctx));
  } catch (error) {
    return workflowError(error);
  }
}

export async function POST(request: Request) {
  return traceResponse(request, await writeOperation(request));
}

async function writeOperation(request: Request) {
  let finish: ReturnType<typeof timeOperation> | undefined;
  try {
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      throw new HttpError(415, "json_required", "Use a JSON request.");
    }
    const { ctx, repositories, versions, jobs, tests } = await cloud();
    finish = timeOperation(repositories.documents, ctx.workspaceId, "workspace");
    const body = parse(write, await boundedJson(request));
    const heavy = body.action === "timed" || body.action === "draft" || body.action === "coordinate" || body.action === "reserve" || body.action === "placement" || body.action === "upgrade" || body.action === "signals" || body.action === "turns" || body.action === "measurements" || body.action === "commission" || body.action === "decisionDraft" || body.action === "voteDraft" || body.action === "trials" || body.action === "register" || body.action === "design" || body.action === "evaluate" || body.action === "refine" || body.action === "reprioritize";
    const rate = await repositories.rateLimits.consume({ bucket: `cloud:${ctx.workspaceId}:${ctx.actorId}:${heavy ? "simulation" : "write"}`,
      limit: heavy ? 12 : 120, windowSeconds: 60, now: new Date().toISOString() });
    if (!rate.allowed) throw new HttpError(429, "rate_limited", "Try again shortly.", { retryAfterSeconds: rate.retryAfterSeconds });
    const done = (value: unknown) => {
      finish?.("ok", replayed(value), decisionOf(value));
      return ok(value);
    };
    switch (body.action) {
      case "register": return done(await tests.register(ctx, body.spec, body.key));
      case "trials": return done(await tests.launch(ctx, body.batch));
      case "placement": return done(await versions.placement(ctx, body.request, body.policy));
      case "coordinate": return done(await versions.coordinate(ctx,body.request));
      case "reserve": return done(await versions.reserve(ctx,body.request));
      case "timed": return done(await versions.timed(ctx,body.request,body.policy));
      case "signals": return done(await versions.signals(ctx,body.request,body.policy));
      case "turns": return done(await versions.turns(ctx,body.request,body.policy));
      case "measurements": return done(await versions.measurements(ctx,body.request,body.policy));
      case "commission": return done(await versions.commission(ctx, body.experiment, body.policy));
      case "upgrade": return done(await versions.upgrade(ctx, body.change));
      case "feedback": return done(await versions.feedback(ctx,body.spec,body.parent));
      case "combine": return done(await versions.combine(ctx,body.spec,body.parent));
      case "design": return done(await versions.design(ctx, body.intent));
      case "draft": return done(await versions.draft(ctx, body));
      case "evaluate": return done(await versions.evaluateVersion(ctx, body.version, body.options));
      case "reprioritize": return done(await versions.reprioritize(ctx, body.version, body.snapshot));
      case "decisionDraft":
      case "voteDraft": return done(await tests.proposeDecision(ctx, body.benchmark));
      case "refine": return done(await versions.refine(ctx, body.report, body.stress));
      case "review": return done(await versions.review(ctx, body.version, body.decision, body.report, body.testing));
      case "launch": return done(await jobs.start(ctx, body.version, body.input, body.key));
      case "command": return done(await jobs.execute(ctx, body.project, body.command, body.key));
    }
  } catch (error) {
    finish?.(classify(error));
    return workflowError(error);
  }
}
