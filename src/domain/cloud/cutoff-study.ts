import type { BenchmarkInfo, BenchmarkSpec, Observation } from "./benchmark";
import type { FeedbackGrades } from "./feedback-log";
import { feedbackExit, roundKeys, type Feedback } from "./feedback";
import { invalid, planOf } from "./plan";
import type { Version } from "./records";
import { compare } from "./rule";

type Direction = "gte" | "gt" | "lt" | "lte";
export type CutoffContract = {
  field: string;
  op: Direction;
  value: number;
  rounds: number;
  ceiling: number;
};

export type CutoffOrigin = {
  method: "review-cutoff.v1";
  benchmark: string;
  parent: string;
  output: string;
  field: string;
  op: Direction;
  from: number;
  value: number;
  cases: number;
  gains: number;
  losses: number;
  savedMicros: number;
  grader: BenchmarkSpec["grader"];
  tolerance?: number;
};

export function reviewSignal(recipe?: Feedback) {
  const rule = recipe?.accept;
  if (!recipe || !rule || typeof rule.value !== "number" || !["gte","gt","lte","lt"].includes(rule.op)) return;
  return { field: rule.field ?? "", op: rule.op as Direction, value: rule.value, rounds: recipe.rounds };
}

export function freezeCutoffs(spec: BenchmarkSpec, candidate: Version, ceiling: number): CutoffContract | undefined {
  if (!spec.cutoffs) return;
  const f = candidate.hierarchy?.feedback;
  const rule = reviewSignal(f);
  if (!f || !rule || spec.output !== feedbackExit(f) || spec.grader === "route" || spec.thresholds)
    invalid("Choose a feedback system with an ordered whole-number rule and grade its released answer.");
  if (new Set(spec.cutoffs).size !== spec.cutoffs.length || spec.cutoffs.includes(rule.value))
    invalid("Use distinct alternatives. The current cutoff is included automatically.");
  return { ...rule, ceiling };
}

type Trial = { spent: number; round: number; outcome: "right" | "wrong" | "withheld" | "unknown" };
function qualifies(rule: CutoffContract, value: number, score: number) {
  const decision = compare({ op: rule.op, value }, score);
  return "matches" in decision && decision.matches;
}

/** Replay a fixed receipt prefix. Never carry an accepted answer into a
 * revision that was not actually run. An unvisited prefix has no grade. */
export function replayCutoff(rule: CutoffContract, value: number, steps: FeedbackGrades): Trial {
  let spent = 0;
  for (let i = 0; i < rule.rounds; i++) {
    const s = steps[i], round = i + 1;
    if (!s || !["accepted","revise","exhausted"].includes(s.state) || !Number.isSafeInteger(s.score) ||
        typeof s.correct !== "boolean" || !Number.isSafeInteger(s.costMicros) || s.costMicros < 0) break;
    spent += s.costMicros;
    if (qualifies(rule, value, s.score!)) return { outcome: s.correct ? "right" : "wrong", round, spent };
    if (round === rule.rounds) return { outcome: "withheld", round, spent };
    if (s.state !== "revise") return { outcome: "unknown", round, spent };
  }
  return { outcome: "unknown", round: 0, spent };
}

function observed(rule: CutoffContract, o: Observation) {
  const steps = o.feedback;
  if (!steps || steps.length !== rule.rounds || !o.closed || o.reserved !== 0 || !o.project ||
      o.costMicros > rule.ceiling || !Number.isSafeInteger(o.costMicros)) return;
  let finished = false;
  for (const [i,s] of steps.entries()) {
    if (finished) {
      if (s.state !== "skipped" || s.costMicros !== 0 || s.attempts !== 0 || s.correct !== undefined || s.score !== undefined) return;
      continue;
    }
    if (!Number.isSafeInteger(s.score) || typeof s.correct !== "boolean" || !Number.isSafeInteger(s.costMicros) ||
        s.costMicros < 0 || !Number.isSafeInteger(s.attempts) || s.attempts < 2) return;
    const expected = qualifies(rule, rule.value, s.score!) ? "accepted" : i + 1 === steps.length ? "exhausted" : "revise";
    if (expected !== s.state) return;
    finished = expected !== "revise";
  }
  const actual = replayCutoff(rule, rule.value, steps);
  if (actual.outcome === "unknown" || actual.spent !== o.costMicros || (actual.outcome === "right") !== o.pass ||
      (actual.outcome === "withheld" ? o.state !== "failed" : o.state !== "completed")) return;
  return { steps, actual };
}

export type CutoffPoint = {
  value: number;
  correct: number;
  possible: number;
  gains: number;
  losses: number;
  unknown: number;
  wrong: number;
  withheld: number;
  released: number;
  changed: number;
  differences: [slot: number, round: number, result: Trial["outcome"]][];
  rounds: number;
  costMicros: number;
  upperMicros: number;
};

type Row = NonNullable<ReturnType<typeof observed>> & { index: number; slot: number };
function summarize(info: BenchmarkInfo, rows: Row[], rule: CutoffContract, value: number): CutoffPoint {
  const cases = Array.from({length:info.cases}, () => ({ before:true, certain:true, possible:true }));
  let unknown=0, wrong=0, withheld=0, changed=0, costMicros=0, upperMicros=0, rounds=0;
  const differences: CutoffPoint["differences"] = [];
  for (const { steps, actual, index, slot } of rows) {
    const r = replayCutoff(rule, value, steps);
    const group = cases[index];
    group.before &&= actual.outcome === "right";
    group.certain &&= r.outcome === "right";
    group.possible &&= r.outcome === "right" || r.outcome === "unknown";
    costMicros += r.spent;
    upperMicros += r.outcome === "unknown" ? rule.ceiling : r.spent;
    rounds += r.round;
    if (r.outcome === "unknown") unknown++;
    if (r.outcome === "wrong") wrong++;
    if (r.outcome === "withheld") withheld++;
    if (r.round !== actual.round || r.outcome !== actual.outcome) {
      if (r.outcome !== "unknown") changed++;
      differences.push([slot, r.round, r.outcome]);
    }
  }
  return { value, unknown, wrong, withheld, changed, differences, rounds, costMicros, upperMicros,
    released:rows.length - unknown - withheld,
    correct:cases.filter(r => r.certain).length, possible:cases.filter(r => r.possible).length,
    gains:cases.filter(r => !r.before && r.certain).length, losses:cases.filter(r => r.before && !r.possible).length };
}

export type CutoffStudy = {
  state: "incomplete" | "descriptive" | "keep" | "trial";
  reason: string;
  rule: CutoffContract;
  attempts: number;
  points: CutoffPoint[];
  origin?: CutoffOrigin;
};

export function cutoffStudy(info: BenchmarkInfo, rule: CutoffContract | undefined,
  cells: { index: number; observation?: Observation }[]): CutoffStudy | undefined {
  if (!info.cutoffs || !rule) return;
  const total = info.cases * info.repetitions;
  const figures = { rule, attempts: total };
  const rows: Row[] = [];
  const projects = new Set<string>();
  const slots = new Set<number>();
  const counts = Array<number>(info.cases).fill(0);
  for (const { index, observation: o } of cells) {
    if (!o || projects.has(o.project) || !Number.isInteger(index) || index < 0 || index >= info.cases ||
        !Number.isInteger(o.slot) || o.slot < 0 || o.slot >= info.trials || slots.has(o.slot)) continue;
    const r = observed(rule, o);
    if (!r) continue;
    projects.add(o.project);
    counts[index]++;
    slots.add(o.slot);
    rows.push({ ...r, index, slot: o.slot });
  }
  if (cells.length !== total || rows.length !== total || counts.some(c => c !== info.repetitions))
    return { ...figures, points:[], state:"incomplete",
      reason:"Each trial needs a consistent review trace. Check failed, canceled or incomplete projects." };
  const current = summarize(info, rows, rule, rule.value);
  const choices = info.cutoffs.map(v => summarize(info, rows, rule, v));
  const all = { ...figures, points:[current, ...choices].sort((a,b)=>a.value-b.value) };
  if (info.cases < 8 || info.normalizedDuplicates) return { ...all, state:"descriptive",
    reason:"Use at least eight distinct inputs without normalized duplicates to suggest a new test." };
  const best = choices.filter(r => !r.unknown && r.correct > current.correct && r.costMicros <= current.costMicros &&
    r.wrong <= current.wrong && r.withheld <= current.withheld)
    .sort((a,b) => b.correct-a.correct || a.losses-b.losses || a.wrong-b.wrong || a.costMicros-b.costMicros ||
      Math.abs(a.value-rule.value)-Math.abs(b.value-rule.value) || a.value-b.value)[0];
  if (!best) return { ...all, state:"keep",
    reason:"No fully observed change improved consistent correctness without increasing cost, wrong releases or withheld answers." };
  return { ...all, state:"trial",
    reason:"This cutoff improved the recorded cases. Check losses, then compare both versions on new inputs.",
    origin:{ method:"review-cutoff.v1", benchmark:info.id, parent:info.version, output:info.output,
      field:rule.field, op:rule.op, from:rule.value, value:best.value, cases:info.cases, gains:best.gains,
      losses:best.losses, savedMicros:current.costMicros-best.costMicros, grader:info.grader,
      ...(info.tolerance === undefined ? {} : { tolerance:info.tolerance }) } };
}

/** Edit only the enclosing gate and its recipe. Nested cutoffs remain
 * fixed, as do pinned source IDs, team duties, policy and task instructions. */
export function reviseCutoff(source: Version, origin: CutoffOrigin) {
  const h = source.hierarchy, f = h?.feedback;
  const r = reviewSignal(f);
  if (!f || !r || source.id !== origin.parent || feedbackExit(f) !== origin.output ||
      r.field !== origin.field || r.op !== origin.op || r.value !== origin.from ||
      !Number.isSafeInteger(origin.value) || origin.value === origin.from)
    invalid("This release no longer matches its registered feedback rule.");
  const gateIds = new Map(Array.from({length:f.rounds},(_,i)=>{
    const k=roundKeys(f,i+1);
    return i+1===f.rounds ? [k.result,"guard" as const] as const : [k.check,"rule" as const] as const;
  }));
  let changed=0;
  const tasks=source.plan.tasks.map(t=>{
    const key=gateIds.get(t.id);
    if (!key) return t;
    const gate=t[key];
    if (!gate || (gate.field??"")!==origin.field || gate.value!==origin.from || gate.op!==origin.op)
      invalid("A recorded gate disagrees with the feedback contract.");
    changed++;
    return {...t,[key]:{...gate,value:origin.value}};
  });
  if(changed!==f.rounds) invalid("A recorded feedback gate is missing.");
  return { plan:planOf({...source.plan,tasks}),
    hierarchy:{...h,feedback:{...f,accept:{...f.accept,value:origin.value}}}, cutoff:origin };
}
