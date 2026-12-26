import { z } from "zod";
import { assemble, control, type Assembly } from "./assemble";
import { addResponse, applySettings } from "./composition";
import { evaluate, type Result, type Settings } from "./evaluate";
import { address, BOUNDS, fail, type Book } from "./format";

const values = z.array(z.number()).min(1).max(64);
const scenario = z.record(address, z.number()).refine((v) => Object.keys(v).length <= 16);
export const studySchema = z.strictObject({
  axes: z.array(z.strictObject({ path: address, values })).max(6).default([]),
  response: z.strictObject({ link: address, times: values, initial: z.number().default(0) }).optional(),
  design: z.array(scenario).min(1).max(32).default([{}]),
  validation: z.array(scenario).max(32).default([]),
  objective: z.strictObject({ reading: z.number().int().min(0), direction: z.enum(["min", "max"]) }).optional(),
  finer: z.boolean().default(true),
  maxDrift: z.number().min(0).max(2).default(.01)
});
export type StudyInput = z.input<typeof studySchema>;
export type StudySpec = z.output<typeof studySchema>;
export type Candidate = {
  id: number; settings: Settings; response?: { link: string; time: number; initial: number };
};
export type Trial = {
  candidate: number; phase: "design" | "validation" | "finer"; scenario: number;
  passed: number; tested: number; unsafe: number; budgets: number; missing: number; samples: number;
  observations: number[]; breaches: number[]; negatives: string[]; cost: number; complete: boolean;
  reserves: { peak: number; limit: number; declared: number; native: boolean }[];
  error?: string;
};
type Score = { failed: number; breaches: number; worst: number; loss: number; objective: number };
export type Study = {
  spec: StudySpec; candidates: Candidate[]; trials: Trial[]; selected: number;
  safe: boolean; improved: boolean; confirmed: boolean; largestDrift?: number;
};

export function materialize(a: Assembly, candidate: Candidate): Book {
  const { response, settings } = candidate;
  if (response) {
    const link = a.wires.find((w) => w.id === response.link) ?? fail("Choose a valid link.");
    const edited = addResponse(a, link, response.time, response.initial);
    a = assemble(edited.book);
  }
  return applySettings(a, settings);
}

function candidates(a: Assembly, spec: StudySpec) {
  const axes = new Map<string, number[]>();
  let rows: Settings[] = [{}];
  for (const { path, values } of spec.axes) {
    if (axes.has(path)) fail("Choose different parameters for each axis.");
    if (!a.controls.has(path)) fail(path + " must be an adjustable parameter.");
    const all = [...new Set(values)];
    axes.set(path, all);
    if (rows.length * all.length > BOUNDS.cases) fail("Reduce the grid to fit " + BOUNDS.cases + " runs.");
    rows = rows.flatMap((row) => all.map((v) => ({ ...row, [path]: v })));
  }
  const seen = new Set<string>();
  for (const one of [...spec.design, ...spec.validation]) {
    control(a, one);
    for (const name of Object.keys(one)) if (axes.has(name)) fail(name + " is both a design choice and an operating condition.");
    const key = JSON.stringify(Object.entries(one).filter(([k, v]) => a.controls.get(k) !== v).sort(([x], [y]) => x < y ? -1 : 1));
    if (seen.has(key)) fail("Each case must be distinct. Keep validation conditions separate from design conditions.");
    seen.add(key);
  }
  const options: Candidate[] = [{ id: 0, settings: {} }];
  const response = spec.response;
  if (response) {
    const wire = a.wires.find((w) => w.id === response.link);
    if (!wire || wire.implicit || wire.kind === "material" || !wire.to.includes("."))
      fail("Choose an explicit signal into a subsystem.");
    if (response.times.some((v) => v <= 0)) fail("Response times must be positive.");
  }
  const alternatives = new Set(response?.times ?? []);
  if (rows.length * (alternatives.size + 1) > BOUNDS.cases) fail("Use fewer settings or response times.");
  for (const settings of rows) {
    if (Object.entries(settings).some(([k, v]) => a.controls.get(k) !== v))
      options.push({ id: options.length, settings });
    if (response) for (const time of alternatives) options.push({
      id: options.length, settings, response: { link: response.link, time, initial: response.initial }
    });
  }
  if (spec.objective && !a.goals[spec.objective.reading]) fail("The objective must refer to an existing measurement.");
  return options;
}

function summarize(r: Result): Omit<Trial, "phase" | "candidate" | "scenario"> {
  const breaches: number[] = [];
  let cost = 0;
  r.readings.forEach(({ pass, min, max, value }, i) => {
    if (pass !== false) return;
    breaches.push(i);
    const bound = min !== undefined && value < min ? min : max!;
    cost += Math.min(1e12, Math.abs(value - bound) / (Math.abs(bound) || 1));
  });
  const reserves = r.demands.map(({ peak, limit, declared, engine }) => ({ peak, limit, declared, native: engine === "pion-wasm" }));
  const missing = r.demands.filter((x) => x.declared < x.shares.length).length;
  const budgets = r.demands.filter((x) => !x.fits);
  for (const item of budgets) cost += (item.peak - item.limit) / (item.limit || 1);
  const negatives = r.negatives.map((x) => x.path);
  return {
    passed: r.passed, tested: r.tested, unsafe: negatives.length, budgets: budgets.length, missing,
    observations: r.readings.map((m) => m.value), cost, reserves, negatives, samples: r.run.times.length,
    breaches, complete: r.passed === r.tested && !budgets.length && !negatives.length && !missing
  };
}
export function trial(result: Result): Trial {
  return { candidate: 0, scenario: 0, phase: "design", ...summarize(result) };
}

function score(trials: Trial[], objective?: StudySpec["objective"]): Score {
  const invalid = trials.filter((t) => !!t.error);
  const issues = trials.map((t) => t.breaches.length + t.unsafe + t.budgets + t.missing);
  const direction = objective?.direction === "max" ? -1 : 1;
  return {
    failed: invalid.length, worst: Math.max(...issues), breaches: issues.reduce((sum, x) => sum + x, 0),
    loss: trials.reduce((sum, t) => sum + t.cost, 0),
    objective: objective && !invalid.length ? Math.max(...trials.map((t) => t.observations[objective.reading] * direction)) : 0
  };
}
function compare(a: Score, b: Score) {
  return a.failed - b.failed || a.worst - b.worst || a.breaches - b.breaches || a.loss - b.loss || a.objective - b.objective;
}
export type Progress = { index: number; total: number; phase: Trial["phase"] };

/** Freeze the choice using only design conditions. Then compare that choice
 * and the unchanged system on the same unseen conditions. A disagreement is
 * retained as evidence. It never triggers a search over validation results. */
export function* experiment(a: Assembly, input: unknown): Generator<Progress, Study> {
  const checked = studySchema.safeParse(input);
  if (!checked.success) fail("Invalid study · " + checked.error.issues.slice(0, 3).map((i) => i.path.join(".") + " " + i.message).join(", "));
  const spec = checked.data;
  const choices = candidates(a, spec);
  const count = choices.length * spec.design.length + Math.min(choices.length, 2) * spec.validation.length;
  const extra = spec.finer ? spec.design.length + spec.validation.length : 0;
  // A filter changes the number of states. Charge the largest topology
  // before a trial starts, including the higher resolution replay.
  const edited = choices.find((c) => c.response);
  const base = edited ? assemble(materialize(a, { ...edited, settings: {} })) : a;
  if (count + extra > BOUNDS.cases || (count + 2 * extra) * base.work > BOUNDS.studyWork)
    fail("Reduce the grid, scenarios or time span. Study limit is " + BOUNDS.cases + " runs and " + BOUNDS.studyWork.toLocaleString("en-US") + " sampled values.");
  if (extra && 2 * base.work > BOUNDS.samples) fail("Use a shorter run or turn off the half-step check.");
  const trials: Trial[] = [];
  let total = count + extra;
  function* assess(c: Candidate, phase: Trial["phase"], cases: Settings[]): Generator<Progress, Trial[]> {
    const rows: Trial[] = [];
    let model: Assembly | undefined;
    for (const [scenario, controls] of cases.entries()) {
      yield { index: trials.length, total, phase };
      const ref = { candidate: c.id, phase, scenario };
      let data: Trial;
      try {
        model ??= c.id === 0 ? a : assemble(materialize(a, c));
        data = { ...ref, ...summarize(evaluate(model, controls, phase === "finer")) };
      } catch (e) {
        data = {
          ...ref, passed: 0, tested: 0, unsafe: 0, missing: 0, budgets: 0, cost: 0, samples: 0, negatives: [],
          observations: [], reserves: [], breaches: [], complete: false, error: e instanceof Error ? e.message : "Trial failed."
        };
      }
      trials.push(data);
      rows.push(data);
    }
    return rows;
  }

  // A tie does not justify a bigger intervention. Normalize the distance
  // by each baseline parameter so changing units cannot flip the ranking.
  const distance = (c: Candidate) => Object.entries(c.settings).reduce((sum, [key, x]) => {
    const initial = a.controls.get(key)!;
    const scale = Math.max(Math.abs(initial), Math.abs(x));
    return sum + (scale ? Math.abs(initial / scale - x / scale) : 0);
  }, c.response ? 1 : 0);
  let selected = 0;
  const design: Trial[][] = [];
  for (const c of choices) {
    const rows = yield* assess(c, "design", spec.design);
    design.push(rows);
    const rank = compare(score(rows, spec.objective), score(design[selected], spec.objective));
    if (rank < 0 || (rank === 0 && distance(c) < distance(choices[selected]))) selected = c.id;
  }
  if (!selected && choices.length > 1) total -= spec.validation.length;
  const original = yield* assess(choices[0], "validation", spec.validation);
  const confirm = selected ? yield* assess(choices[selected], "validation", spec.validation) : original;
  const regular = [...design[selected], ...confirm];
  const refined = spec.finer ? yield* assess(choices[selected], "finer", [...spec.design, ...spec.validation]) : [];
  let largestDrift: number | undefined;
  refined.forEach((row, i) => {
    row.observations.forEach((v, j) => {
      const coarse = regular[i].observations[j];
      if (coarse === undefined) return;
      const scale = Math.max(1e-12, Math.abs(coarse), Math.abs(v));
      largestDrift = Math.max(largestDrift ?? 0, Math.abs(v / scale - coarse / scale));
    });
  });
  const safe = [...regular, ...refined].every((r) => r.complete && (r.tested > 0 || r.reserves.length > 0));
  const improved = selected !== 0;
  const confirmed = !!(safe && improved && confirm.length && spec.finer && (largestDrift ?? 0) <= spec.maxDrift
    && original.every((r, i) => !r.error && compare(score([confirm[i]], spec.objective), score([r], spec.objective)) <= 0));
  return { spec, candidates: choices, trials, selected, safe, improved, confirmed, largestDrift };
}

export function study(a: Assembly, input: StudyInput) {
  const run = experiment(a, input);
  let next = run.next();
  while (!next.done) next = run.next();
  return next.value;
}
