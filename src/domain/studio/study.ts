import { z } from "zod";
import { scheduleSchema } from "./schedules/family";
import { freezeDesign, type PolicyRequest } from "./schedules/design";
import { runSchedules, type ScheduleReport } from "./schedules/run";
import { timingRecord, missedTiming, reducedExposure, type TimingRecord } from "./temporal/summary";
import { assemble, control, type Assembly } from "./assemble";
import { addResponse, applySettings } from "./composition";
import { designTrials, evaluate, type Result, type Settings } from "./evaluate";
import { address, BOUNDS, fail, identifier, type Book } from "./format";
import { explore } from "./states";
import { scenario } from "./scenario";
import { jointAxes, splitProposal, tune } from "./architecture/joint";
import { discovery, synthesisSchema, type Architecture } from "./architecture/space";
import { compareRank, designRank, frontier, riskReading } from "./architecture/analysis";
import { checkConditions, configured, observeArchitecture, prepareSearch } from "./architecture/model";
import { profile, type FitProfile } from "./calibration/profile";
import { calibrationSchema, checkObservations, matchTrace, repeatedValidation, type Fit } from "./calibration/observations";
import { compareSteps, type Comparison } from "./pairs";
import { checkSizing } from "./sizing/inspect";
import { sizingSchema } from "./sizing/policy";
import { checkResilience, distinctDirections, resilienceSchema } from "./resilience/spec";
import { additions, challenge, runStress, type Stress, type ChallengeReport } from "./resilience/run";

const values = z.array(z.number()).min(1).max(64);
const condition = z.record(address, z.number()).refine((v) => Object.keys(v).length <= 16);
export const studySchema = z.strictObject({
  sizing:sizingSchema.optional(),
  schedules:scheduleSchema.optional(),synthesis:synthesisSchema.optional(),calibration:calibrationSchema.optional(),resilience:resilienceSchema.optional(),
  exercise:identifier.optional(), maxEventShift:z.number().nonnegative().optional(),
  axes: z.array(z.strictObject({ path: address, values })).max(6).default([]),
  response: z.strictObject({ link: address, times: values, initial: z.number().default(0) }).optional(),
  design: z.array(condition).min(1).max(32).default([{}]),
  validation: z.array(condition).max(32).default([]),
  objective: z.strictObject({ reading: z.number().int().min(0), direction: z.enum(["min", "max"]) }).optional(),
  paired: z.boolean().optional(),
  finer: z.boolean().optional(),
  maxDrift: z.number().min(0).max(2).default(.01)
}).transform(({finer,...v})=>({...v,finer:finer??!v.schedules})).transform(v=>(v.synthesis || v.calibration || v.resilience) && v.paired===undefined ? {...v,paired:true} : v);
export type StudyInput = z.input<typeof studySchema>;
export type StudySpec = z.output<typeof studySchema>;
export type Candidate = {
  schedule?:PolicyRequest;
  architecture?:Architecture;
  id: number; settings: Settings; response?: { link: string; time: number; initial: number };
};
export type Trial = {
  timing?: TimingRecord[];
  candidate: number; phase: "design" | "validation" | "finer"; scenario: number;
  passed: number; tested: number; unsafe: number; budgets: number; missing: number; samples: number;
  observations: number[]; breaches: number[]; negatives: string[]; cost: number; complete: boolean;
  reserves: { peak: number; limit: number; declared: number; native: boolean }[];
  events?: { active:number; misses:number[]; violations:number; fired:number; blocked:number; steps:[number,number,number][] };
  pair?: Comparison;
  fit?: Fit;
  stress?: Stress;
  error?: string;
};
type Score = { failed: number; breaches: number; worst: number; loss: number; objective: number };
export type Study = {
  schedules?:ScheduleReport;
  reducedTiming?: ReturnType<typeof reducedExposure>;
  fit?:FitProfile;
  /** Requested spec precedes any generated design cases. The effective spec
   * below describes the actual trial table, including those new cases. */
  request?:StudySpec;
  resilience?:ChallengeReport;
  search?:ReturnType<ReturnType<typeof discovery>["summary"]> & {frontier:number[]; rejected:number};
  spec: StudySpec; candidates: Candidate[]; trials: Trial[]; selected: number;
  safe: boolean; improved: boolean; confirmed: boolean; largestDrift?: number;
  comparison?: { tolerance: number; regressions: number[]; uncertain: number[]; repeatedTraces?:number[] };
  verification?: { ok:boolean; complete:boolean; states:number; rules:number; passed:number; deadlocks:number;
    sameSequence?:boolean; maxShift?:number; tolerance:number };
};

export const requested = (study:Study) => study.request ?? study.spec;

export function materialize(a: Assembly, candidate: Candidate): Book {
  if(candidate.schedule) return freezeDesign(a,candidate.schedule).model.book;
  if(candidate.architecture) return tune(configured(a,candidate.architecture),candidate.settings);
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
    if(spec.synthesis)continue;
    if (rows.length * all.length > BOUNDS.cases) fail("Reduce the grid to fit " + BOUNDS.cases + " runs.");
    rows = rows.flatMap((row) => all.map((v) => ({ ...row, [path]: v })));
  }
  const seen = new Set<string>();
  for (const one of [...spec.design, ...spec.validation]) {
    control(a, one);
    for (const name of Object.keys(one)) if (axes.has(name)) fail(name + " is both a design choice and an operating condition.");
    const key = JSON.stringify(Object.entries(one).filter(([k, v]) => a.controls.get(k) !== v).sort(([x], [y]) => x < y ? -1 : 1));
    if (!spec.resilience && seen.has(key)) fail("Each case must be distinct. Keep validation conditions separate from design conditions.");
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

export function resiliencePlan(a: Assembly, input:unknown) {
  const parsed=studySchema.safeParse(input);
  if (!parsed.success || !parsed.data.resilience) fail("Choose a resilience study with typed signals and disturbance cases.");
  const spec=parsed.data;
  const designs=candidates(a,spec).length;
  return {designs,...checkResilience(a,spec,designs)};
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
  for (const check of r.timing ?? []) {
    if (check.status !== "pass") cost += check.status === "fail" ?
      Math.min(1e12, Math.abs(check.result.high ?? 0)) : 1;
  }
  const events = r.events;
  const steps:[number,number,number][] = events?.attempts.map((s) =>
    [s.command,s.result==="fired" ? 1 : s.result==="blocked" ? 0 : -1,s.time]) ?? [];
  return {
    ...(events ? { events:{active:events.active,misses:events.missed,violations:events.violations.length,
      fired:events.fired,blocked:events.blocked,steps} } : {}),
    ...(r.timing ? { timing:r.timing.map(timingRecord) } : {}),
    passed: r.passed, tested: r.tested, unsafe: negatives.length, budgets: budgets.length, missing,
    observations: r.readings.map((m) => m.value), cost, reserves, negatives, samples: r.run.times.length,
    breaches, complete: r.passed === r.tested && !budgets.length && !negatives.length && !missing && (!events || events.ok)
  };
}
export function trial(result: Result): Trial {
  return { candidate: 0, scenario: 0, phase: "design", ...summarize(result) };
}

export function score(trials: Trial[], objective?: StudySpec["objective"]): Score {
  const invalid = trials.filter((t) => !!t.error);
  const issues = trials.map((t) => Number(!!t.fit?.missed) + t.breaches.length + missedTiming(t) + t.unsafe + t.budgets + t.missing + (t.events?.misses.length ?? 0) + (t.events?.violations ?? 0));
  const direction = objective?.direction === "max" ? -1 : 1;
  return {
    failed: invalid.length, worst: Math.max(...issues), breaches: issues.reduce((sum, x) => sum + x, 0),
    loss: trials.reduce((sum, t) => sum + t.cost, 0),
    objective: invalid.length ? 0 : objective ? Math.max(...trials.map((t) => t.observations[objective.reading] * direction))
      : Math.max(0,...trials.map(t=>t.fit?.rmse??0))
  };
}
function compare(a: Score, b: Score) {
  return a.failed - b.failed || a.worst - b.worst || a.breaches - b.breaches || a.loss - b.loss || a.objective - b.objective;
}
export type Progress = { index: number; total: number; phase: Trial["phase"] };

type Series = { search?:ReturnType<typeof prepareSearch> };

function replacements(a:Assembly,spec:StudySpec,series?:Series) {
  if(!spec.synthesis) return;
  const loads=[...spec.design,...spec.validation];
  if(series?.search) {
    checkConditions(series.search.family,loads);
    return series.search;
  }
  const prepared=prepareSearch(a,loads);
  if(series) series.search=prepared;
  return prepared;
}

/** Only an isolated copy of a book can share the implementation checks
 * between requests. Bounds, loads, proposals, controllers and measurements
 * are checked or constructed anew on every call. */
export function studySeries(source:Book) {
  const a=assemble(source), series:Series={};
  const start=(input:StudyInput)=>runStudy(a,input,series);
  return {start,study:(input:StudyInput)=>complete(start(input))};
}

export function experiment(a:Assembly,input:unknown) {
  return runStudy(a,input);
}

/** Freeze the choice using only design conditions. Then compare that choice
 * and the unchanged system on the same unseen conditions. A disagreement is
 * retained as evidence. It never triggers a search over validation results. */
function* runStudy(a: Assembly, input: unknown, series?:Series): Generator<Progress, Study> {
  const checked = studySchema.safeParse(input);
  if (!checked.success) fail("Invalid study · " + checked.error.issues.slice(0, 3).map((i) => i.path.join(".") + " " + i.message).join(", "));
  const request = checked.data;
  checkSizing(a,request);
  if(request.schedules) return yield* runSchedules(a,request,trial);
  // Never mutate the request or feed computed rows back into its identity.
  const spec = request.resilience ? structuredClone(request) : request;
  const exercise = spec.exercise ? scenario(a,spec.exercise) : undefined;
  if (spec.maxEventShift !== undefined && !exercise) fail("Select a scenario to compare event timing.");
  if (exercise && !exercise.commands.length) fail("Add at least one event before running a scenario study.");
  const policy=spec.synthesis;
  if(policy) {
    if(spec.response) fail("Tune signal filters separately from implementation choices.");
    if(!spec.finer || spec.paired===false) fail("Architecture comparisons require a paired replay.");
    if(policy.priority==="risk" && !a.root.definition.faults) fail("Define a failure outcome before minimizing failure probability.");
    if(policy.priority==="performance" && !spec.objective) fail("Choose a measurement to optimize for performance.");
    if(a.root.definition.faults && a.goals.length>=BOUNDS.measures) fail("Reserve one measurement for the failure probability.");
  }
  const tuning=policy?jointAxes(a,spec.axes,[...spec.design,...spec.validation]):[];
  const choices = candidates(a, spec);
  const resilience=spec.resilience;
  const review:ChallengeReport|undefined=resilience ? {
    ...checkResilience(a,spec,choices.length), status:"fixed", history:[], simulations:0
  } : undefined;
  if (resilience && resilience.priority!=="change")
    spec.objective={reading:a.goals.length+Number(resilience.priority==="tail"),direction:"min"};
  checkObservations(a,spec,choices.length);
  const setup=replacements(a,spec,series);
  const search=policy && setup ? discovery(setup.family,policy,tuning) : undefined;
  if(search && search.count<2) fail("No replacement fits this budget.");
  const size=search?.count??choices.length;
  const count = size * spec.design.length + Math.min(size, 2) * spec.validation.length;
  if (spec.paired && !spec.finer) fail("Paired comparisons require a half-step replay.");
  const extra = spec.paired ? count : spec.finer ? spec.design.length + spec.validation.length : 0;
  const tolerance=spec.maxEventShift ?? a.book.time.dt;
  // A filter changes the number of states. Charge the largest topology
  // before a trial starts, including the higher resolution replay.
  const edited = choices.find((c) => c.response);
  const base = edited ? assemble(materialize(a, { ...edited, settings: {} })) : a;
  const work=setup?.work??base.work;
  if (exercise) {
    const steps = Math.round((a.book.time.stop-a.book.time.start)/a.book.time.dt)+1;
    if ((count+2*extra)*steps*(1+exercise.commands.length+exercise.couplings.length)>BOUNDS.studyWork)
      fail("Reduce the scenario or number of trials.");
  }
  if (count + extra > BOUNDS.cases || (count + 2 * extra) * work > BOUNDS.studyWork)
    fail("Reduce the grid, scenarios or time span. Study limit is " + BOUNDS.cases + " runs and " + BOUNDS.studyWork.toLocaleString("en-US") + " sampled values.");
  if (extra && 2 * work > BOUNDS.samples) fail("Use a shorter run or turn off the half-step check.");
  let prepared:{id:number;model?:Assembly;error?:string}|undefined;
  const trials: Trial[] = [];
  let total = review?.runs ?? count + extra, eventCount=0, probes=0;
  // Keep only the design currently being assessed. The validation pass
  // can revisit a design without retaining the entire search in memory.
  let last:{model:Assembly;measure:ReturnType<typeof designTrials>}|undefined;
  function measure(model:Assembly,controls:Settings,fine:boolean) {
    if(!spec.paired && spec.design.length<2 && spec.validation.length<2)
      return evaluate(model,controls,fine,false,spec.exercise);
    if(last?.model!==model) last={model,measure:designTrials(model)};
    return last.measure(controls,fine,spec.exercise);
  }
  function* assess(c: Candidate, phase: Trial["phase"], cases: Settings[], paired?:Trial[], offset=0): Generator<Progress, Trial[]> {
    const rows: Trial[] = [];
    let model: Assembly | undefined;
    for (const [scenario, controls] of cases.entries()) {
      yield { index: trials.length+probes, total, phase };
      const ref = { candidate: c.id, phase, scenario:scenario+offset };
      let data: Trial;
      try {
        if(prepared?.id===c.id && prepared.error) throw Error(prepared.error);
        model ??= c.id === 0 ? a : prepared?.id===c.id && prepared.model ? prepared.model : assemble(materialize(a, c));
        const k=ref.scenario+(phase==="validation"?spec.design.length:0);
        const active=resilience && runStress(model,resilience,controls,
          k<spec.design.length ? resilience.design[k] : resilience.validation[k-spec.design.length],
          phase==="finer",spec.exercise);
        const result=active?.result??measure(model,controls,phase==="finer");
        data = { ...ref, ...summarize(result), ...(active?{stress:active.stress}:{}) };
        if(spec.calibration) matchTrace(data,result,spec.calibration,ref.scenario+(phase==="validation"?spec.design.length:0));
        riskReading(data,c.architecture,a.root.definition.faults?.limit);
      } catch (e) {
        data = {
          ...ref, passed: 0, tested: 0, unsafe: 0, missing: 0, budgets: 0, cost: 0, samples: 0, negatives: [],
          observations: [], reserves: [], breaches: [], complete: false, error: e instanceof Error ? e.message : "Trial failed."
        };
      }
      if (paired) data.pair=compareSteps(paired[scenario], data, spec, tolerance);
      eventCount+=data.events?.steps.length ?? 0;
      if (eventCount>12000) fail("Too many events to retain in a study. Reduce the time span or number of cases.");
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
  const card=(rows:Trial[],fine:Trial[])=>({
    failed:fine.filter(r=>!r.pair?.ok).length,score:score([...rows,...fine],spec.objective)
  });
  const prefer=(challenger:ReturnType<typeof card>,i:number,incumbent:ReturnType<typeof card>,j:number)=>
    (challenger.failed-incumbent.failed || compare(challenger.score,incumbent.score) || distance(choices[i])-distance(choices[j]))<0;
  let selected = 0;
  const design: Trial[][] = [], finerDesign: Trial[][] = [];
  const ranks: { failed:number; score:Score }[] = [];
  const ranking:number[][]=[];
  for(let i=0;i<size;i++) {
    if(search && setup) {
      const {architecture:proposal,settings}=splitProposal(search.propose(),tuning,setup.family.slots.length);
      const choice:Candidate={id:i,settings:i?settings:{},architecture:proposal};
      try {
        const installed=setup.compile(proposal.choices);
        const tuned=tune(installed,choice.settings);
        const model=tuned===installed.book?installed:assemble(tuned);
        if(model.work>work) fail("The replacement exceeds its estimated work.");
        choice.architecture=observeArchitecture(model,proposal);
        prepared={id:i,model};
      } catch(e) {
        if(!i) throw e;
        prepared={id:i,error:e instanceof Error?e.message:"Invalid implementation."};
      }
      choices[i]=choice;
    }
    const c=choices[i];
    const rows = yield* assess(c, "design", spec.design);
    design.push(rows);
    const fine = spec.paired ? yield* assess(c,"finer",spec.design,rows) : [];
    finerDesign.push(fine);
    const next=card(rows,fine);
    ranks.push(next);
    if(search && policy && c.architecture) {
      const vector=designRank(policy,c.architecture,next);
      ranking.push(vector);
      search.observe(i,vector);
      if(compareRank(vector,ranking[selected])<0) selected=i;
      continue;
    }
    if(prefer(next,i,ranks[selected],selected)) selected=i;
  }
  if (resilience && review && resilience.challenge) {
    const {condition,rounds}=resilience.challenge;
    const operating=spec.design[condition];
    for (let k=0;k<rounds;k++) {
      // A failed design pair is already a concrete issue. Stop instead of
      // spending the rest of the budget trying to disprove that result.
      if (ranks[selected].failed) { review.status="infeasible"; break; }
      const model=selected ? assemble(materialize(a,choices[selected])) : a;
      const test=challenge(model,spec,selected,operating,trial,tolerance);
      let step=test.next();
      while (!step.done) {
        yield {index:trials.length+probes+step.value,total,phase:"design"};
        step=test.next();
      }
      const round=step.value;
      review.history.push(round);
      probes+=review.perRound;
      if (!round.counterexample) { review.status=round.warnings.length?"review":"clear"; break; }
      if (k+1===rounds) { review.status="exhausted"; break; }
      const newRows=additions(a,resilience,spec.design,round);
      if (!newRows.length) { review.status="repeated"; break; }
      const offset=spec.design.length;
      const controls=newRows.map(()=>({...operating}));
      round.added=newRows.map((_,i)=>i+offset);
      spec.design.push(...controls);
      resilience.design.push(...newRows);
      // Existing rows are retained. Every design sees the same additional
      // challenges at both clocks before the ranking changes.
      for (const c of choices) {
        const rows=yield* assess(c,"design",controls,undefined,offset);
        const fine=yield* assess(c,"finer",controls,rows,offset);
        design[c.id].push(...rows);
        finerDesign[c.id].push(...fine);
        ranks[c.id]=card(design[c.id],finerDesign[c.id]);
      }
      selected=0;
      for (const c of choices)
        if (prefer(ranks[c.id],c.id,ranks[selected],selected)) selected=c.id;
    }
    // Generated conditions cannot turn into retrospective validation.
    distinctDirections(a,spec,review.history.map(r=>r.delta));
    total=trials.length+probes+Math.min(size,2)*spec.validation.length*2;
  }
  const fit=spec.calibration && profile(a,spec,choices,design,finerDesign,excluded=>{
    const scores=design.map((rows,i)=>card(rows.filter((_,k)=>k!==excluded),finerDesign[i].filter((_,k)=>k!==excluded)));
    return scores.reduce((best,next,i)=>prefer(next,i,scores[best],best)?i:best,0);
  });
  // Only the frozen selection and baseline may see validation conditions.
  const discoveryReport=search && { ...search.summary(),frontier:frontier(choices.map(c=>c.architecture!),ranks),
    rejected:ranks.filter(x=>x.score.failed>0).length };
  if (!selected && choices.length > 1) total -= spec.validation.length * (spec.paired ? 2 : 1);
  const original = yield* assess(choices[0], "validation", spec.validation);
  const confirm = selected ? yield* assess(choices[selected], "validation", spec.validation) : original;
  const regular = [...design[selected], ...confirm];
  const refined:Trial[] = [];
  let comparison:Study["comparison"];
  if (spec.paired) {
    // The choice is frozen. Never retry the search with a validation result.
    const split=spec.design.length;
    const baseline=yield* assess(choices[0],"finer",spec.validation,original,split);
    const fine=selected ? yield* assess(choices[selected],"finer",spec.validation,confirm,split) : baseline;
    refined.push(...finerDesign[selected],...fine);
    const regressions:number[]=[], uncertain:number[]=[];
    for (const [i,row] of baseline.entries()) {
      // Missing or numerically unstable baseline data weakens a comparison.
      // A repeatable criterion failure is still a valid comparator.
      if (!row.pair || row.pair.reasons.some(reason=>reason!=="criteria")) uncertain.push(i);
      const worseFit = (a:Trial,b:Trial) => a.fit && b.fit && a.fit.rmse>b.fit.rmse;
      if (worseFit(confirm[i],original[i]) || worseFit(fine[i],row) ||
          compare(score([confirm[i]], spec.objective),score([original[i]], spec.objective))>0 ||
          compare(score([fine[i]], spec.objective),score([row], spec.objective))>0) regressions.push(i);
    }
    comparison={tolerance, regressions, uncertain, ...(spec.calibration?
      {repeatedTraces:repeatedValidation(spec.calibration,a.book.time,spec.design.length)}:{})};
  } else if (spec.finer) {
    const rows=yield* assess(choices[selected],"finer",[...spec.design,...spec.validation]);
    refined.push(...rows);
  }
  let largestDrift: number | undefined;
  refined.forEach((row, i) => {
    row.observations.forEach((v, j) => {
      const coarse = regular[i].observations[j];
      if (coarse === undefined) return;
      const scale = Math.max(1e-12, Math.abs(coarse), Math.abs(v));
      largestDrift = Math.max(largestDrift ?? 0, Math.abs(v / scale - coarse / scale));
    });
  });
  let verification:Study["verification"];
  if (exercise || ((policy || spec.calibration || resilience) && a.network)) {
    // A replacement must retain the protocol. Check the compiled selection.
    const graph=explore(assemble(materialize(a,choices[selected])));
    verification={
      ok:graph.ok,complete:graph.complete,states:graph.nodes.length,rules:graph.findings.length,
      passed:graph.findings.filter((f) => f.verdict==="pass").length,deadlocks:graph.deadlocks.length,tolerance
    };
    if (refined.length && exercise) {
      let sameSequence=true, shift=0;
      for (const [i,row] of refined.entries()) {
        const x=regular[i].events?.steps, y=row.events?.steps;
        if (!x || !y || x.length!==y.length) { sameSequence=false; continue; }
        for (const [j,[command,outcome,time]] of x.entries()) {
          if (y[j][0]!==command || y[j][1]!==outcome) sameSequence=false;
          shift=Math.max(shift,Math.abs(time-y[j][2]));
        }
      }
      verification.sameSequence=sameSequence;
      if (sameSequence) verification.maxShift=shift;
    }
  }
  if (review) {
    review.simulations=trials.length+probes;
    if (review.simulations>review.runs) fail("Resilience study exceeded its preflight bound.");
  }
  const clear = !review || review.status==="fixed" || review.status==="clear";
  const safe = clear && [...regular, ...refined].every((r) => r.complete && (r.tested > 0 || r.reserves.length > 0 || !!r.events?.active)) &&
    (!verification || verification.ok);
  const stable=!verification || !exercise || verification.sameSequence && (verification.maxShift ?? Infinity)<=verification.tolerance+1e-10;
  const improved = selected !== 0;
  const reducedTiming = a.timing ? reducedExposure(trials, selected) : [];
  const confirmed = !!(!reducedTiming.length && safe && stable && improved && confirm.length && spec.finer && (largestDrift ?? 0) <= spec.maxDrift
    && (!comparison || (!comparison.uncertain.length && !comparison.regressions.length && !comparison.repeatedTraces?.length && refined.every(r=>r.pair?.ok)))
    && original.every((r, i) => !r.error && compare(score([confirm[i]], spec.objective), score([r], spec.objective)) <= 0));
  return { spec, ...(reducedTiming.length ? {reducedTiming} : {}), ...(review?{request,resilience:review}:{}), candidates: choices, trials, selected, safe, improved, confirmed, largestDrift, ...(fit?{fit}:{}), ...(discoveryReport?{search:discoveryReport}:{}), ...(comparison ? {comparison} : {}), ...(verification ? {verification} : {}) };
}

export function study(a: Assembly, input: StudyInput) {
  return complete(experiment(a,input));
}

function complete(run:Generator<Progress,Study>) {
  let next = run.next();
  while (!next.done) next = run.next();
  return next.value;
}
