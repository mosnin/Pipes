import { z } from "zod";
import { revisedHierarchy } from "./hierarchy";
import { canonicalJson } from "@/domain/runs/version";
import { objectUrn } from "@/lib/admetos/events-contract";
import type { AppContext } from "@/lib/repositories/contracts";
import { RunError } from "@/domain/runs/engine";
import { thresholdPlan } from "./threshold-study";
import { panelPlan } from "./vote-study";
import { authorize, catalog, reportInfo, versionInfo, checkSharedText, conflict, read, record, uniqueId, type Runtime, type Version } from "./catalog";
import { BENCHMARK_KIND, BENCHMARK_SUMMARY, RELEASE_KIND, TRIAL_KIND } from "./kinds";
import { recent } from "./overview";
import { invalid, parse } from "./plan";
import { projects } from "./projects";
import { assignment, benchmarkResult, prepareBenchmark, retestSource, trialOf, validateBenchmark,
  type Benchmark, type BenchmarkInfo, type Observation } from "./benchmark";

const keySchema = z.string().trim().min(1).max(160);
export const batchSchema = z.strictObject({
  benchmark: z.string().regex(/^bench_[0-9a-f]{32}$/), start: z.number().int().min(0).max(119),
  count: z.number().int().min(1).max(4), maxCostMicros: z.number().int().nonnegative().max(120_000_000_000_000)
});

/** Expected answers live in the private record only. No public handler returns the suite. */
export function benchmarks(runtime: Runtime) {
  const { repos, now } = runtime;
  const jobs = projects(runtime);
  const version = (ctx: AppContext, id: string) => read<Version>(repos, ctx, RELEASE_KIND, id);

  async function register(ctx: AppContext, input: unknown, key: string) {
    authorize(ctx, "workflows.edit", "systems:write");
    const spec = validateBenchmark(input);
    checkSharedText(spec);
    const id = await uniqueId("bench", [ctx.workspaceId, ctx.actorType, ctx.actorId, parse(keySchema, key)]);
    async function replay(suite: Benchmark) {
      const { id: _id, createdAt: _at, source: _source, cases: _count, trials: _trials, method: _method, maxCostMicros: _cost, normalizedDuplicates: _duplicates, testing: _approval, ...design } = suite.info;
      if (canonicalJson(spec) !== canonicalJson({ ...design, cases: suite.cases })) throw conflict("This registration key belongs to a different test.");
      return suite.info;
    }
    const prior = await repos.documents.get<Benchmark>(BENCHMARK_KIND, id);
    if (prior?.workspaceId === ctx.workspaceId) return replay(prior.data);
    const candidate = await version(ctx, spec.version);
    const source = retestSource(spec, candidate);
    const suite = prepareBenchmark(spec, { id, createdAt: now(), source: ctx.actorType },
      candidate, spec.baseline ? await version(ctx, spec.baseline) : undefined,
      source ? await read<Benchmark>(repos, ctx, BENCHMARK_KIND, source) : undefined);
    const { info } = suite;
    const base = { id, workspaceId: ctx.workspaceId, refId: spec.version };
    const saved = await repos.documents.commit({
      put: { ...base, kind: BENCHMARK_KIND, data: suite, expectedRev: -1 },
      inserts: [{ ...base, kind: BENCHMARK_SUMMARY, data: info }],
      events: [{ change: "benchmark.registered", kind: "benchmark", id, at: info.createdAt,
        card: { is: "document", title: "Answer test" },
        links: [info.version, ...(info.baseline ? [info.baseline] : [])].map((v) => ({ rel: "about", urn: objectUrn("blueprint", v) })),
        data: { method: info.method, cases: info.cases, trials: info.trials, maxCostMicros: info.maxCostMicros } }]
    });
    if (!saved.ok) return replay(await read<Benchmark>(repos, ctx, BENCHMARK_KIND, id));
    await record(repos, ctx, "benchmark", id, "benchmark.registered");
    return info;
  }

  /** Retrying a partially launched range is safe even after losing the response. */
  async function launch(ctx: AppContext, input: unknown) {
    authorize(ctx, "runs.operate", "runs:write");
    authorize(ctx);
    const { benchmark, start, count, maxCostMicros } = parse(batchSchema, input);
    const suite = await read<Benchmark>(repos, ctx, BENCHMARK_KIND, benchmark);
    if (suite.info.maxCostMicros > maxCostMicros) invalid("The registered test exceeds the approved cost.");
    if (start + count > suite.info.trials) invalid("Choose a range within the registered test.");
    const items = [];
    for (let slot = start; slot < start + count; slot++) {
      const { index, version } = assignment(suite.info, slot);
      const p = await jobs.start(ctx, version, suite.cases[index].input, benchmark + "." + slot, trialOf(suite.info, slot));
      items.push({ slot, project: p.id, state: p.state });
    }
    return { benchmark, items };
  }

  async function result(ctx: AppContext, id: string) {
    authorize(ctx, "workflows.view", "runs:read");
    authorize(ctx);
    const info = await read<BenchmarkInfo>(repos, ctx, BENCHMARK_SUMMARY, id);
    const [rows, suite] = await Promise.all([
      recent<Observation>(repos, ctx, TRIAL_KIND, info.trials, id),
      info.grader === "route" && (info.baseline || info.thresholds) ? read<Benchmark>(repos, ctx, BENCHMARK_KIND, id) : undefined
    ]);
    return benchmarkResult(info, rows.map((r) => r.data), suite?.retest, suite);
  }
  async function list(ctx: AppContext, limit = 60) {
    authorize(ctx);
    authorize(ctx, "workflows.view", "runs:read");
    return (await recent<BenchmarkInfo>(repos, ctx, BENCHMARK_SUMMARY, limit)).map((r) => r.data);
  }
  /** The server rederives the recommendation from completed observations.
   * The caller supplies no weights, labels, role changes or approval. */
  async function proposeDecision(ctx: AppContext, id: string) {
    authorize(ctx, "workflows.edit", "systems:write");
    if (ctx.actorType === "agent" && (!ctx.capabilities?.includes("runs:read") || !ctx.capabilities.includes("systems:read"))) {
      throw new RunError("not_allowed", "Route replay needs explicit runs:read and systems:read grants.");
    }
    const report = await result(ctx, id);
    const origin = report.voting?.origin ?? report.threshold?.origin;
    if (!origin) throw conflict("This test does not support a decision draft.");
    const source = await version(ctx, report.info.version);
    if (source.state !== "published" && source.state !== "testing") throw conflict("The source version has no active release.");
    const library = catalog(runtime);
    const change = origin.method === "field-threshold.v1"
      ? { plan: thresholdPlan(source.plan, origin), provenance: { threshold: origin } }
      : { plan: panelPlan(source.plan, origin), provenance: { voting: origin } };
    const next = await library.draft(ctx, { plan: change.plan, parent: source.id },
      { pins: source.pins, sources: source.sources, hierarchy:revisedHierarchy(source,change.plan), ...change.provenance });
    const check = await library.evaluateVersion(ctx, next.id, { trials: 256, seed: parseInt(id.slice(-8), 16), rounds: 1 });
    return { version: versionInfo(next), evaluation: reportInfo(check) };
  }
  return { register, launch, result, list, proposeDecision, proposePanel: proposeDecision };
}
