import { z } from "zod";
import { canonicalJson } from "@/domain/runs/version";
import { objectUrn } from "@/lib/admetos/events-contract";
import type { AppContext } from "@/lib/repositories/contracts";
import { authorize, checkSharedText, conflict, read, record, uniqueId, type Runtime, type Version } from "./catalog";
import { BENCHMARK_KIND, BENCHMARK_SUMMARY, RELEASE_KIND, TRIAL_KIND } from "./kinds";
import { recent } from "./overview";
import { invalid, parse } from "./plan";
import { projects } from "./projects";
import { assignment, benchmarkResult, prepareBenchmark, validateBenchmark,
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
      const { id: _id, createdAt: _at, source: _source, cases: _count, trials: _trials, method: _method, maxCostMicros: _cost, ...design } = suite.info;
      if (canonicalJson(spec) !== canonicalJson({ ...design, cases: suite.cases })) throw conflict("This registration key belongs to a different test.");
      return suite.info;
    }
    const prior = await repos.documents.get<Benchmark>(BENCHMARK_KIND, id);
    if (prior?.workspaceId === ctx.workspaceId) return replay(prior.data);
    const suite = prepareBenchmark(spec, { id, createdAt: now(), source: ctx.actorType },
      await version(ctx, spec.version), spec.baseline ? await version(ctx, spec.baseline) : undefined);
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
      const p = await jobs.start(ctx, version, suite.cases[index].input, benchmark + "." + slot, { benchmark, slot });
      items.push({ slot, project: p.id, state: p.state });
    }
    return { benchmark, items };
  }

  async function result(ctx: AppContext, id: string) {
    authorize(ctx, "workflows.view", "runs:read");
    authorize(ctx);
    const info = await read<BenchmarkInfo>(repos, ctx, BENCHMARK_SUMMARY, id);
    const rows = await recent<Observation>(repos, ctx, TRIAL_KIND, info.trials, id);
    return benchmarkResult(info, rows.map((r) => r.data));
  }
  async function list(ctx: AppContext, limit = 60) {
    authorize(ctx);
    authorize(ctx, "workflows.view", "runs:read");
    return (await recent<BenchmarkInfo>(repos, ctx, BENCHMARK_SUMMARY, limit)).map((r) => r.data);
  }
  return { register, launch, result, list };
}
