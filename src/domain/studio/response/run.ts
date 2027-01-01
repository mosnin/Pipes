import { type Assembly } from "../assemble";
import { evaluate, type Result } from "../evaluate";
import { fail } from "../format";
import { at, magnitude, product, scan, type Responses } from "./linear";
import { planResponse, type ResponsePlan } from "./spec";

export type Curve = { peak: number; time: number; last: number; over: boolean; firstOver?: number;
  recovery: "inside" | "outside" | "short" | "returned"; settled?: number };
export function characterize(times: number[], norm: number[], spec: ResponsePlan["spec"]): Curve {
  let top = 0, lastOutside = -1;
  for (let j = 0; j < times.length; j++) {
    if (norm[j] > norm[top]) top = j;
    if (norm[j] > spec.band) lastOutside = j;
  }
  const i = norm.findIndex(n => n > spec.limit);
  const back = times[lastOutside + 1];
  const recovery = lastOutside < 0 ? "inside" : back === undefined ? "outside"
    : times.at(-1)! - back + (times[1] - times[0]) * 1e-7 < spec.dwell ? "short" : "returned";
  return { peak: norm[top], time: times[top], last: norm.at(-1)!, over: i >= 0, recovery,
    ...(i >= 0 ? {firstOver: times[i]} : {}), ...(recovery === "returned" ? {settled: back} : {}) };
}

function outcome(name: string, result: Result) {
  const failed = result.readings.filter(m => m.pass === false);
  const issues = result.demands.filter(row => !row.fits || row.declared !== row.shares.length);
  return { name, dt: result.run.dt, tested: result.tested, passed: result.passed,
    failed: failed.slice(0, 6).map(m => ({ path: m.variable, name: m.name, value: m.value, min: m.min, max: m.max })),
    invalid: result.negatives[0], shortages: issues.length,
    ...(result.events ? {events: {attempts: result.events.attempts.length, ok: result.events.ok}} : {}) };
}
type Trial = ReturnType<typeof outcome>;
type Events = Result["events"];
function eventChange(a: Events, b: Events) {
  if (!a || !b) return;
  for (let i = 0; i < Math.max(a.attempts.length, b.attempts.length); i++) {
    const x = a.attempts[i], y = b.attempts[i];
    if (!x || !y || x.event !== y.event || x.command !== y.command || x.result !== y.result ||
      Math.abs(x.time - y.time) > 1e-10) return { index: i, before: x, after: y };
  }
}
function checked(value: number) {
  if (!Number.isFinite(value) || Math.abs(value) > 1e100) fail("Rescale the problem. A response is outside the numerical range.");
  return value;
}
function max(values: number[]) { return values.reduce((a, b) => Math.max(a, b), 0); }

type ObserveJoint=(label:string,fine:boolean,result:Result,first:number)=>void;
function campaign(a: Assembly, plan: ResponsePlan, observe?:ObserveJoint) {
  const { spec, tick } = plan;
  const { inputs, outputs, settings, exercise } = spec;
  const trials: Trial[] = [];
  const changes: { name:string; dt:number; index:number; before?: NonNullable<Events>["attempts"][number];
    after?: NonNullable<Events>["attempts"][number] }[] = [];
  const flags = new Set<string>();
  let cancellation = 0;

  function run(fine: boolean, name: string, deltas?: number[]) {
    const impulse = deltas && { step: tick * (fine ? 2 : 1),
      changes: Object.fromEntries(inputs.map((c, i) => [c.path, checked(c.scale * deltas[i])])) };
    const result = evaluate(a, settings, fine, false, exercise, impulse);
    if (name==="Joint +" || name==="Joint −") observe?.(name,fine,result,tick*(fine?2:1));
    const log = outcome(name, result);
    trials.push(log);
    if (log.invalid) flags.add("negative");
    if (log.events && !log.events.ok) flags.add("protocol");
    if (log.shortages) flags.add("resources");
    return result;
  }
  function compare(name: string, dt: number, from: Events, to: Events) {
    const difference = eventChange(from, to);
    if (difference) {
      flags.add("events");
      changes.push({ name, dt, ...difference });
    }
  }
  function group(fine: boolean) {
    const baseline = run(fine, "Baseline");
    const first = tick * (fine ? 2 : 1);
    const { dt, series } = baseline.run;
    const times = baseline.run.times.slice(first);
    const originals = outputs.map(x => series[x.path].slice(first));
    type Observation = { values: number[][]; events: Events };
    const joint = new Map<number, Observation>();
    function replay(name: string, direction: number[], fraction: number): Observation {
      const direct = inputs.length === 1 && spec.probe === 1 && Math.abs(fraction) === 1;
      if (direct) {
        if (joint.has(fraction)) return joint.get(fraction)!;
        name = fraction > 0 ? "Joint +" : "Joint −";
      }
      const result = run(fine, name, direction.map(v => v * fraction));
      compare(name, dt, baseline.events, result.events);
      // A very small shock can disappear when added to a large stock,
      // including when the chosen output is nominally zero. Watch the
      // precision of both ends of the experiment in their own units.
      inputs.forEach(({path,scale},i)=>{
        if(!direction[i]) return;
        const v = series[path][first], y = result.run.series[path][first];
        cancellation = Math.max(cancellation, checked((Math.abs(y)*Number.EPSILON + Math.abs(v)*Number.EPSILON) /
          (scale * Math.abs(fraction))));
      });
      const values = outputs.map(({path, scale}, j) => {
        const row = result.run.series[path];
        return originals[j].map((v, k) => {
          const y = row[first + k];
          cancellation = Math.max(cancellation, checked((Math.abs(y)*Number.EPSILON + Math.abs(v)*Number.EPSILON) /
            (scale * Math.abs(fraction))));
          return checked((y - v) / scale);
        });
      });
      const record = { values, events: result.events };
      if (direct) joint.set(fraction, record);
      return record;
    }
    function* sweep(fraction: number, label: string) {
      let asymmetry = 0;
      const columns: Responses = [];
      for (let i = 0; i < inputs.length; i++) {
        yield trials.length;
        const e = inputs.map((_, j) => Number(i === j));
        const plus = replay(label + " +" + (i + 1), e, fraction).values;
        yield trials.length;
        const minus = replay(label + " −" + (i + 1), e, -fraction).values;
        columns.push(plus.map((row, j) => row.map((v, k) => {
          const y = minus[j][k];
          asymmetry = Math.max(asymmetry, Math.abs(v + y) / (2 * fraction));
          return checked((v - y) / (2 * fraction));
        })));
      }
      return { columns, asymmetry };
    }
    function challenge(direction: number[], sign: 1 | -1) {
      const label = sign === 1 ? "Joint +" : "Joint −";
      const {values, events} = replay(label, direction, sign);
      const norm = times.map((_, k) => magnitude(values.map(row => row[k])));
      return {sign, label, values, events, norm, ...characterize(times, norm, spec)};
    }
    return {dt, times, baseline, originals, sweep, challenge};
  }
  return { group, compare, trials, flags, changes, cancellation: () => cancellation };
}

// Relative to the larger response, with an absolute floor of one declared
// output scale. Always compare aligned physical times, never equal indices.
function difference(x: Responses, y: Responses, stride: 1 | 2) {
  let size = 1, largest = 0;
  for (let i = 0; i < x.length; i++) for (let j = 0; j < x[i].length; j++) {
    const u = x[i][j], v = y[i][j];
    for (let k = 0; k < u.length; k++) {
      const a = u[k], b = v[k * stride];
      size = Math.max(size, Math.abs(a), Math.abs(b));
      largest = Math.max(largest, Math.abs(a - b));
    }
  }
  return largest / size;
}

export const warnings: Record<string, string> = {
  negative: "A protected stock went below zero. Review the physical range of the shock.",
  protocol: "A controller obligation failed in at least one run.",
  events: "A controller event changed. Linear estimates may cross a switching boundary.",
  resources: "At least one resource constraint was unresolved.",
  resolution: "Halving the clock step changed the response beyond tolerance.",
  probe: "The estimate changed with probe size or sign.",
  joint: "The full shock departed from the local prediction.",
  precision: "A source or signal scale is too small to distinguish the response reliably.",
  threshold: "The two time steps disagree on the limit or the recovery window."
};

export function* responseSteps(a: Assembly, input: unknown, observe?:ObserveJoint) {
  const plan = planResponse(a, input);
  const {spec, matched} = plan;
  const {probe, outputs, tolerance} = spec;
  const task = campaign(a, plan, observe);
  const {flags} = task;
  yield 0;
  const coarse = task.group(false);
  yield task.trials.length;
  const fine = task.group(true);
  task.compare("Baseline", fine.dt, coarse.baseline.events, fine.baseline.events);
  const original = yield* coarse.sweep(probe, "Probe");
  const repeated = yield* fine.sweep(probe, "Probe");
  const small = yield* fine.sweep(probe / 2, "Half");
  yield task.trials.length;
  const coarseScan = scan(original.columns);
  const result = scan(small.columns);
  const {peakGain, peak, envelope, singles} = result;
  const mix = spec.mix;
  // Probing the axes of y = a*b at the origin observes only zeros.
  // Even an all-zero local map merits a multi-source replay. No single
  // direction can rule out all higher order interactions.
  const direction = mix === "least-visible" ? mix : mix ? "custom" :
    peakGain === 0 && spec.inputs.length > 1 ? "equal" : "local-peak";
  const weights = spec.inputs.map(c => typeof mix === "object" ? mix[c.path] : 1);
  const length = magnitude(weights);
  const pattern = direction === "local-peak" ? result.pattern :
    direction === "least-visible" ? result.window.at(-1)!.vector : weights.map(x => x / length);
  const prediction = pattern === result.pattern ? result.prediction :
    envelope.map((_, k) => product(at(small.columns, k), pattern));
  const bound = Math.max(peakGain, 1);
  const probeChange = difference(repeated.columns, small.columns, 1);
  const asymmetry = Math.max(small.asymmetry, repeated.asymmetry, original.asymmetry) / bound;
  const stepChange = difference(original.columns, repeated.columns, 2);
  const peakChange = Math.abs(coarseScan.peakGain - peakGain) / Math.max(bound, coarseScan.peakGain);
  let baselineChange = 0;
  outputs.forEach(({scale}, j) => {
    coarse.originals[j].forEach((x, k) => {
      baselineChange = Math.max(baselineChange, checked(Math.abs(x - fine.originals[j][2*k]) / scale));
    });
  });
  // Both replays use a single fixed direction. The local envelope above
  // can pick a different direction for every sample.
  const replays = [];
  for (const sign of [1, -1] as const) {
    yield task.trials.length;
    const base = coarse.challenge(pattern, sign);
    yield task.trials.length;
    const trial = fine.challenge(pattern, sign);
    task.compare(trial.label, fine.dt, base.events, trial.events);
    if (base.over !== trial.over || base.recovery !== trial.recovery) flags.add("threshold");
    const step = Math.max(difference([base.values], [trial.values], 2),
      Math.abs(base.peak - trial.peak) / Math.max(1, base.peak, trial.peak));
    const residual = magnitudeError(trial.values, prediction, sign) /
      Math.max(1, trial.peak, max(prediction.map(row => magnitude(row))));
    const effects = outputs.map((c, j) => {
      const row = trial.values[j];
      const at = row.reduce((p, v, i) => Math.abs(v) > Math.abs(row[p]) ? i : p, 0);
      const first = row.findIndex(v => Math.abs(v) > spec.band);
      return { path: c.path, signal: checked(c.scale * row[at]), time: fine.times[at], scaled: row[at],
        end: checked(c.scale * row.at(-1)!), ...(first >= 0 ? {first: fine.times[first]} : {}) };
    });
    replays.push({ ...trial, effects, step, residual,
      coarse: { peak: base.peak, time: base.time, last: base.last, over: base.over, recovery: base.recovery, settled: base.settled } });
  }
  const selected = replays[1].peak > replays[0].peak * (1 + 1e-12) ? 1 : 0;
  const precision = task.cancellation();
  const drift = Math.max(peakChange, stepChange, baselineChange, ...replays.map(r => r.step));
  const joint = max(replays.map(r => r.residual));
  if (drift > tolerance) flags.add("resolution");
  if (Math.max(probeChange, asymmetry) > tolerance) flags.add("probe");
  if (joint > tolerance) flags.add("joint");
  if (precision > tolerance) flags.add("precision");
  if (task.trials.length !== plan.runs) fail("A required response trial is missing.");
  const over = replays.some(r => r.over);
  const advisory = [...flags];
  const summary = {
    matched, over, direction, review: advisory.length > 0, advisory, selected,
    estimated: peakGain, time: fine.times[peak], isolated: max(singles),
    coarse: coarseScan.peakGain, rank: result.rank, distinct: result.gap > 1e-6,
    drift, probeChange, asymmetry, joint, precision, baselineChange, stepChange,
    missed: task.trials.filter(t => t.passed < t.tested).length,
    steps: [coarse.dt, fine.dt]
  };
  const predicted = prediction.map(row => magnitude(row));
  return { plan, summary, peak, pattern, strongest: result.pattern, envelope, singles, predicted, prediction,
    matrix: result.mean, spectrum: result.window, floor: result.floor, columns: small.columns,
    times: fine.times, originals: fine.originals, trials: task.trials, changes: task.changes, replays };
}

function magnitudeError(values: number[][], prediction: number[][], sign: number) {
  let worst = 0;
  for (let k = 0; k < prediction.length; k++)
    worst = Math.max(worst, magnitude(prediction[k].map((v, j) => values[j][k] - sign * v)));
  return worst;
}
export function runResponse(a: Assembly, input: unknown) {
  const steps = responseSteps(a, input);
  let state = steps.next();
  while (!state.done) state = steps.next();
  return state.value;
}
export type ResponseReport = ReturnType<typeof runResponse>;
