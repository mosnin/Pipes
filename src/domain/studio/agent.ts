import { z } from "zod";
import { assemble, type Assembly } from "./assemble";
import { address, fail, parentOf, within } from "./format";
import { here, occurrences } from "./composition";
import { analyze, evaluate, unitOf, type Report, type Result, type Settings } from "./evaluate";
import { balance, extremes } from "./analysis";
import { inspectFailure } from "./failure/agent";
import { impact } from "./impact";
import { stockInfo } from "./sharing/inspect";
import { diagram } from "./exchange";
import { classifyBehaviour } from "@/domain/dynamics/modes";

export function page<T>(rows: T[], offset = 0, limit = 12) {
  const end = Math.min(offset + limit, rows.length);
  return { total: rows.length, items: rows.slice(offset, end), next: rows.length > end ? end : undefined };
}
export const views = ["summary", "parts", "links", "ports", "instances", "controls", "checks", "book", "definition", "protocol", "scenarios", "mermaid", "impact", "reliability","architecture","signals","placement","contracts","sharing","levels","structure"] as const;
export const windowArgs = {
  offset: z.number().int().min(0).max(100000).optional(), limit: z.number().int().min(1).max(40).optional()
};
export const inspectArgs = z.strictObject({
  path: z.string().max(2200).optional(), view: z.enum(views).default("summary"), ...windowArgs,
  structure:z.record(z.string(),z.unknown()).optional().describe("{ports:{focus,fromPort?,toPort?,rules?}} | {focus?,to?,causes?,protection?} | {merge:{left,right}}. See merge-systems."),
  levels:z.record(z.string(),z.unknown()).optional().describe("{section?,settings?,expected?,point?,bundle?}. See inspect-levels."),
  placement: z.record(z.string(), z.unknown()).optional().describe("{view?,spec?,expected?,system?,choice?}. See place-channels."),
  risk:z.record(z.string(),z.unknown()).optional().describe("{section?,failed?,working?,mitigated?,budget?}. See analyze-reliability."),
  target: address.optional(), reverse: z.boolean().optional(), shared: z.boolean().optional()
});

export function inspect(a: Assembly, options: z.output<typeof inspectArgs>) {
  const { path = "", view, limit, offset, target, reverse, shared } = options;
  const take = <T>(items: T[]) => page(items, offset, limit);
  if (options.structure || view === "structure") fail("Use the structure inspection.");
  if (options.levels || view === "levels") fail("Use the map inspection.");
  if (options.placement || view === "placement") fail("Use the placement inspection.");
  if(view==="reliability") return inspectFailure(a,path,options.risk,offset,limit);
  if(options.risk) fail("Use view reliability for risk inputs.");
  if(view==="architecture") {
    const f=a.book.family;
    if(!a.scopes.has(path)) fail("Unknown scope.");
    const slots=f?.slots.filter(s=>!path || s.path===path || s.path.startsWith(path+"."))??[];
    return {path,variants:f?.variants.map(v=>({id:v.id,cost:v.cost,
      name:v.model.definitions.find(d=>d.id===v.model.root)!.name}))??[],
      combinations:String(slots.reduce((n,s)=>n*BigInt(1+s.options.length),1n)),...take(slots)};
  }
  if (view === "impact") {
    const reach = impact(a, path, reverse, shared);
    if (target && !a.variables.has(target)) fail("Choose a variable as the target.");
    return { start: path, systems: reach.systems.size, checks: reach.targets.length,
      ...(target ? { reachable: reach.result.has(target), route: take(reach.route(target).map((w) =>
        [w.source, w.target, w.kind, w.polarity ?? "?", w.delay?.time ?? 0])) } :
        take([...reach.result].map(([k, v]) => [k, v.distance]))) };
  }
  const s = here(a, path), d = s.definition;
  switch (view) {
    case "sharing": {
      if(reverse!==undefined||shared!==undefined||target&&path)fail("Inspect one path or one shared stock target.");
      const {rows,...meta}=stockInfo(a,s,target);
      return {...meta,...take<unknown>(rows)};
    }
    case "book": return a.book;
    case "definition": return d;
    case "scenarios": return take(a.book.scenarios ?? []);
    case "protocol": return { path, protocol:d.protocol ?? null, exported:a.network?.exports.get(path) ?? [] };
    case "parts": return take(d.parts);
    case "links": return take(s.wires.map(({ id, from, to, kind, implicit, polarity, delay, label, source, target }, i) => ({
      id, from, to, kind, polarity, delay, label, ...(implicit ? { implicit } : { index: i }),
      ...(from.includes(".") || to.includes(".") ? { resolved: [source, target] } : {})
    })));
    case "ports": return take(s.ports);
    case "instances": return take(occurrences(a, d.id).map((p) => p.path));
    case "controls": return take([...a.controls].filter(([k]) => within(k, path)).map(([k,v]) => [k,v,unitOf(a, k)]));
    case "contracts": return take((a.timing ?? []).filter(p=>within(p.scope,path)).map(({path,scope,contract,horizon,inputs})=>({
      path,scope,name:contract.name,rows:contract.rows.length,signals:inputs.length,horizon,unit:"ticks"
    })));
    case "signals": return {time:a.book.time,...take([...a.variables.values()]
      .filter(v=>within(v.path,path) && v.part.kind!=="constant" && v.part.kind!=="cloud")
      .map(v=>[v.path,v.part.kind,unitOf(a,v.path)]))};
    case "checks": return take(a.goals.map(({ variable, name, reading, min, max, from, until }, index) =>
      ({ index, variable, name, reading, min, max, from, until })).filter((m) => within(m.variable, path)));
    case "mermaid": return { diagram: diagram(a, path, 1) };
    case "summary": return {
      path, name: s.name, definition: d.id, instances: occurrences(a, d.id).length, parts: d.parts.length,
      ...(a.timing ? {timing:a.timing.filter(p=>within(p.scope,path)).length} : {}),
      ...(a.sharing?{sharedStocks:d.sharedStocks?.length??0,physicalOwners:a.sharing.byOwner.size}:{}),
      links: s.wires.length, ports: s.ports.length, checks: d.measures.length, pools: a.book.pools?.length ?? 0,
      ...(a.network ? { machines:a.network.regions.length, rules:a.network.rules.length, scenarios:(a.book.scenarios ?? []).map((v) => v.id) } : {}),
      ...(path ? {} : { time: a.book.time, method:a.book.method, ...(a.book.sampledForcing ? {sampledForcing:true} : {}), systems: a.scopes.size, variables: a.variables.size, allLinks: a.wires.length, allChecks: a.goals.length }),
      children: take([...s.children.values()].map(({ path, definition, name }) => [path, definition.id, name]))
    };
  }
}

export function readings(a: Assembly, report: Result) {
  return report.readings.map(({ variable, name, value, unit, pass, at }, index) =>
    ({ index, variable, name, value, unit, pass, at, owner: parentOf(variable), criterion: a.goals[index].reading }));
}

export function simulateSummary(a: Assembly, args: {
  settings?: Settings; exercise?:string; events?:boolean; path?: string; loop?: boolean; offset?: number; limit?: number; samples?: number;
}) {
  const { settings, path = "", offset, limit, loop, samples, exercise, events } = args;
  if (events && !exercise) fail("Choose a scenario with exercise to inspect events.");
  if (!a.variables.has(path) && !a.scopes.has(path)) fail("Choose a system or variable path.");
  const result = loop ? analyze(a, settings, exercise) : evaluate(a, settings, false, !!path, exercise);
  const { run } = result;
  const take = <T>(rows: T[]) => page(rows, offset, limit);
  const checks = readings(a, result).filter((m) => within(m.variable, path));
  const misses = checks.filter((m) => m.pass === false);
  const shortages = result.demands.filter((d) => !d.fits || d.declared !== d.shares.length);
  const values = path ? run.series[path] : undefined;
  const feedback = loop ? (result as Report).feedback : undefined;
  if (samples && !values) fail("Sample a numeric variable by its path.");
  // Preserve extrema independently of the series returned. Intermediate
  // observations are evenly spaced representatives, never a new integration.
  const { minimum, maximum } = extremes(values ?? []);
  const n = samples ? Math.min(samples, run.times.length) : 0;
  return {
    ...(result.timing ? { timing:{ count:result.timing.length, passed:result.timing.filter((v)=>v.status==="pass").length,
      first:result.timing.find((v)=>v.status!=="pass")?.path } } : {}),
    ...(result.events ? { exercise:{
      id:result.events.id,period:a.book.scenarios?.find(s=>s.id===exercise)?.period ?? run.dt,ok:result.events.ok,fired:result.events.fired,blocked:result.events.blocked,
      missed:result.events.missed,violations:result.events.violations.length,firstViolation:result.events.violations[0],
      ...(events ? take(result.events.attempts) : {})
    }} : {}),
    ...(a.book.sampledForcing ? {sampledForcing:true} : {}),
    steps: run.times.length - 1, tested: result.tested, passed: result.passed,
    negativeStocks: result.negatives.length, shortages: shortages.length, warnings: run.problems.length,
    ...(result.negatives.length ? { firstNegative: result.negatives[0] } : {}),
    ...(run.problems.length ? { firstWarning: run.problems[0].message } : {}),
    capacity: result.demands.map((v) => ({ pool: v.id, peak: v.peak, limit: v.limit, missing: v.shares.length-v.declared, engine: v.engine })),
    ...(values ? { series: { variable: path, unit: unitOf(a, path), mode: classifyBehaviour(values),
      minimum: [run.times[minimum], values[minimum]], maximum: [run.times[maximum], values[maximum]], end: values.at(-1),
      ...(n ? { samples: Array.from({ length: n }, (_, i) => {
        const ix = Math.round((run.times.length-1)*i/(n-1));
        return [run.times[ix], values[ix]];
      }) } : {}),
      ...(a.variables.get(path)?.part.kind === "stock" ? { balance: balance(a, result, path).residual } : {}) } } : {}),
    checks: take([...misses, ...checks.filter((m) => m.pass !== false)]),
    ...(feedback ? { loops: { truncated: feedback.truncated,
      ...take(feedback.loops.filter((l) => l.nodes.some((k) => within(k, path))).map((l) => [l.polarity, l.nodes])) } } : {})
  };
}
