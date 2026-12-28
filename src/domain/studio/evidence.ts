import { assemble, type Assembly } from "./assemble";
import { jointAxes } from "./architecture/joint";
import { scheduleEvidence } from "./schedules/evidence";
import { kernel } from "./capacity";
import { fail, join, parentOf, READINGS } from "./format";
import { releaseId } from "./release";
import { materialize, trial, type Candidate, type Study, type Trial } from "./study";
import type { Stress } from "./resilience/run";
import { warnings } from "./response/run";
import type { Result } from "./evaluate";

export const SCHEDULE_EVIDENCE = "fabric1.evidence.v8";
export const TIMING_EVIDENCE = "fabric1.evidence.v7";
export const EVIDENCE = "fabric1.evidence.v1";
export const EVENT_EVIDENCE = "fabric1.evidence.v2";
export const PAIRED_EVIDENCE = "fabric1.evidence.v3";
export const SEARCH_EVIDENCE = "fabric1.evidence.v4";
export const JOINT_EVIDENCE = "fabric1.evidence.v9";
export const RESILIENCE_EVIDENCE = "fabric1.evidence.v6";
export const FIT_EVIDENCE = "fabric1.evidence.v5";
const MAX_EXPORT = 2_000_000;
export const optOut = "Excludes names, equations, notes, workflow IDs and connection data. Numeric measurements, limits, inputs, event timing, version fingerprints and the shape of the system can still be sensitive.";

export function legend(a: Assembly) {
  return {
    signals:[...a.variables.keys()], systems: [...a.scopes.keys()], variables: [...a.controls.keys()], links: a.wires.map((w) => w.id),
    scenarios: a.book.scenarios?.map((s) => ({scenario:s.id,commands:s.commands.map((c) => c.event)})),
    ...(a.timing ? { timing:a.timing.map((p)=>p.path+" · "+p.contract.name) } : {}),
    criteria: a.goals.map((g) => g.variable + " · " + g.name), pools: a.book.pools?.map((p) => p.name) ?? []
  };
}

function stressReport({peak,peakAt,tail,tailAt,last,signal,change,returned,inside,within}: Stress) {
  return {peak,peakAt,tail,tailAt,last,signal,change,returned,inside,within};
}
function disturbanceEvidence(a:Assembly, study:Study, signals:string[]) {
  const test=study.spec.resilience!;
  const review=study.resilience??fail("Recover the original challenge record.");
  const {initial,simulations,perRound,status}=review;
  const {at,recoverBy,dwell,limit,band,priority,challenge}=test;
  return {
    start:a.book.time.start,stop:a.book.time.stop,at,recoverBy,dwell,limit,band,priority,
    sources:test.sources.map(x=>[signals.indexOf(x.path),x.scale]),
    outputs:test.outputs.map(x=>[signals.indexOf(x.path),x.scale,x.target]),
    vectors:[...test.design,...test.validation], initial,simulations,perRound,status,
    ...(challenge?{challenge:{condition:challenge.condition,rounds:challenge.rounds,
      probe:challenge.probe,tolerance:challenge.tolerance}}:{}),
    history:review.history.map(({candidate,peak,delta,estimated,warnings:alerts,added,counterexample,replays})=>({
      candidate,peak,delta,estimated,added,counterexample,
      warnings:alerts.map(code=>{if(!Object.hasOwn(warnings,code)) fail("Unrecognized challenge code.");return code;}),
      replays:replays.map(({sign,stress,coarse,pair,criteria})=>({
        sign,stress:stressReport(stress),coarse:stressReport(coarse),criteria,
        drift:pair.drift,reading:pair.reading,shift:pair.shift,step:pair.step,ok:pair.ok
      }))
    }))
  };
}

/** Export an allowlist, never an input object with a few keys removed. The
 * local ordinal legend intentionally remains in the caller's workspace. */
export async function evidence(a: Assembly, report: Result, study?: Study) {
  const names = legend(a);
  const variants = study?.candidates ?? [{ id: 0, settings: {} }];
  const trials = study?.trials ?? [trial(report)];
  const schedules=study?.schedules?scheduleEvidence(a,study):undefined;
  const conditions = study ? [...(schedules?[]:study.spec.design), ...study.spec.validation] : [{}];
  const settings = (v: Record<string, number>) =>
    Object.entries(v).map(([k, x]) => {
      const i = names.variables.indexOf(k);
      if (i < 0 || !Number.isFinite(x)) fail("Unknown study input.");
      return [i, x];
    });
  const models = [];
  let scopes = 0;
  for (const c of variants as Candidate[]) {
    let model: Assembly;
    try { model = c.id || c.schedule ? assemble(materialize(a, c)) : a; }
    catch {
      if (trials.some((t) => t.candidate === c.id && !t.error)) fail("Results belong to another revision.");
      models.push({ revision: null, parameters: settings(c.settings), response: null, scopes: [] });
      continue;
    }
    scopes += model.scopes.size;
    if (scopes > 12000) fail("Choose a smaller study to export.");
    const ids = new Map([...model.scopes.keys()].map((path, i) => [path, i]));
    models.push({
      revision: await releaseId(model.book), parameters: settings(c.settings),
      response: c.response ? [names.links.indexOf(c.response.link), c.response.time, c.response.initial] : null,
      // Parent index (-1 for root), local elements, instance ports, local connections and the original scope ordinal.
      scopes: [...model.scopes.values()].map((s) =>
        [s.path ? ids.get(parentOf(s.path))! : -1, s.definition.parts.length - s.children.size, s.ports.length, s.wires.length, names.systems.indexOf(s.path)])
    });
  }
  const checks = a.goals.map((g) => ({
    scope: names.systems.indexOf(parentOf(join(g.scope, g.path))),
    reading: READINGS.indexOf(g.reading), min: g.min ?? null, max: g.max ?? null,
    start: g.from ?? a.book.time.start, stop: g.until ?? a.book.time.stop
  }));
  const family=study?.search && a.book.family;
  if(study?.search && !family) fail("Recover the design library for the original version.");
  const riskIndex=family && a.root.definition.faults ? checks.length : null;
  if(riskIndex!==null) checks.push({scope:0,reading:0,min:null,max:a.root.definition.faults?.limit??null,
    start:a.book.time.start,stop:a.book.time.stop});
  const axes=study?.search && study.spec.axes.length
    ? jointAxes(a,study.spec.axes,[]).map(x=>[names.variables.indexOf(x.path),x.values] as [number,number[]]) : undefined;
  const architecture=study?.search && study.spec.synthesis && family ? {
    total:study.search.total, affordable:study.search.affordable, complete:study.search.complete, budget:study.search.budget,
    trials:study.spec.synthesis.trials, seed:study.spec.synthesis.seed, priority:study.spec.synthesis.priority,
    ...(axes?{axes}:{}),
    prices:family.variants.map(v=>v.cost),
    slots:family.slots.map(s=>({scope:names.systems.indexOf(s.path),
      options:s.options.map(id=>family.variants.findIndex(v=>v.id===id))})),
    designs:study.candidates.map(c=>{
      const {choices,cost,rank,method,parents,indices}=c.architecture??fail("Missing design data.");
      return {choices:indices?[...choices,...indices]:choices,cost,rank,method,parents};
    }),riskIndex,frontier:study.search.frontier
  } : undefined;
  const resilience=study?.spec.resilience?disturbanceEvidence(a,study,names.signals):undefined;
  if(resilience) {
    const {limit,band,at,recoverBy,stop}=resilience;
    checks.push({scope:0,reading:2,min:null,max:limit,start:at,stop},
      {scope:0,reading:2,min:null,max:band,start:recoverBy,stop});
  }
  const fit=study?.spec.calibration;
  const calibration=fit?{
    start:a.book.time.start,stop:a.book.time.stop,traces:fit.traces,
    channels:fit.channels.map(c=>[names.signals.indexOf(c.path),c.tolerance])
  }:undefined;
  const exercise=study ? study.spec.exercise : report.events?.id;
  const spec=exercise ? a.book.scenarios?.find((s) => s.id===exercise) : undefined;
  if (exercise && !spec) fail("The scenario does not belong to this version.");
  const cases = trials.map((r: Trial) => ({
    model: r.candidate, phase: r.phase,
    condition: r.scenario + (study?.spec.design.length??0)*(schedules?(r.phase==="finer"?-1:0):r.phase==="validation"?1:0),
    ok: r.complete, error: !!r.error, negativeStocks: r.unsafe, samples: r.samples,
    ...(r.timing ? { timing:r.timing } : {}),
    ...(r.fit?{predicted:r.fit.predicted}:{}),
    ...(r.stress?{stress:stressReport(r.stress)}:{}),
    values: r.observations, breaches: r.breaches, incomplete: r.missing,
    ...(r.events ? { events:{ steps:r.events.steps,misses:r.events.misses,violations:r.events.violations } } : {}),
    capacity: r.reserves.map((p) => [p.peak, p.limit, p.declared, Number(p.native)])
  }));
  const base = schedules ? SCHEDULE_EVIDENCE : resilience ? RESILIENCE_EVIDENCE : calibration ? FIT_EVIDENCE : axes ? JOINT_EVIDENCE : architecture ? SEARCH_EVIDENCE : study?.comparison ? PAIRED_EVIDENCE : spec ? EVENT_EVIDENCE : EVIDENCE;
  const packet = {
    ...(a.timing ? { timing: {base, rules:a.timing.map(({scope,contract})=>[
      names.systems.indexOf(scope),contract.rows.length,contract.rows.filter((x)=>x.op==="implies").length
    ])} } : {}),
    ...(schedules?{schedules}:{}),
    ...(architecture?{architecture}:{}),
    ...(calibration?{calibration}:{}),
    ...(resilience?{resilience}:{}),
    format: a.timing ? TIMING_EVIDENCE : base, source: "simulation", method: a.book.method, dt: study ? a.book.time.dt : report.run.dt, seed: a.book.seed,
    kernel: a.book.pools?.length ? kernel.wasm : null,
    ...(a.book.sampledForcing ? {sampledForcing:true} : {}),
    selected: study?.selected ?? 0, confirmed: study?.confirmed ?? false, largestDrift: study?.largestDrift ?? null,
    ...(study?.comparison ? { paired:{
      driftLimit:study.spec.maxDrift, eventLimit:study.comparison.tolerance,
      regressions:study.comparison.regressions, uncertain:study.comparison.uncertain,
      baseline:settings(Object.fromEntries(study.spec.axes.map(axis=>[axis.path,a.controls.get(axis.path)!]))),
      objective:study.spec.objective ? [study.spec.objective.reading,study.spec.objective.direction==="max" ? -1 : 1] : null
    } } : {}),
    ...(spec ? { protocol:{
      scenario:a.book.scenarios!.indexOf(spec),start:a.book.time.start,stop:a.book.time.stop,
      ...(spec.period===undefined ? {} : {period:spec.period}),
      expected:spec.commands.map((c) => c.expect==="fire" ? 1 : c.expect==="block" ? 0 : -1),
      verification:study?.verification ?? null
    } } : {}),
    models, conditions: conditions.map(values=>settings(study?.comparison ?
      Object.fromEntries(Object.entries(values).filter(([k,v])=>a.controls.get(k)!==v)) : values)), checks, cases
  };
  if (new TextEncoder().encode(JSON.stringify(packet)).length > MAX_EXPORT)
    fail("Export exceeds 2 MB. Reduce the number of candidates.");
  return packet;
}
export type Packet = Awaited<ReturnType<typeof evidence>>;
