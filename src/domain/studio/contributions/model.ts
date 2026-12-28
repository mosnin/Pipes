import { z } from "zod";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { control, type Assembly, type Goal } from "../assemble";
import { BOUNDS, address, fail, identifier, READINGS } from "../format";
import { evaluate, measure, unitOf, type Result } from "../evaluate";
import { scenario } from "../scenario";
import { limits, members, orderPlan, type Plan } from "./orders";
import { allocation, type Allocation } from "./values";

export const changeSpec = z.strictObject({
  target: address,
  reading: z.enum(READINGS).default("end"),
  changes: z.record(address,z.number().finite()),
  hierarchy: z.enum(["nested","flat"]).default("nested"),
  exercise: identifier.optional(),
  tolerance: z.number().finite().min(0).max(.05).default(.005)
});
export type Spec = z.output<typeof changeSpec>;
export type Request = z.input<typeof changeSpec>;
export const version = "fabric1.contributions.v1";
export type Change = { path:string; from:number; to:number; unit:string };
export type Quote = {
  spec:Spec; changes:Change[]; cases:number; calls:number; orders:string; terms:number;
  groups:number; pairs:number; work:number; limit:number; runnable:boolean;
};
type Design = { plan:Plan; quote:Quote; goal:Goal };
export type Flags = { criteria:number; capacity:number; negative:number; missed:number };
export type Case = {
  mask:string; value:number; coarse:number; drift:number; flags:Flags; time?:number; sequence:boolean;
};
export type History = {
  times:number[]; baseline:number[]; changed:number[]; traces:number[][]; unit:string;
};
export type Held = {
  status:"held"; reason:"calculation"|"drift"|"sequence"|"negative"|"capacity"|"precision"|"limit";
  active?:string[]; case?:Case; message:string; count:number; quote:Quote;
};
export type Explained = {
  status:"complete"; quote:Quote; result:Allocation; cases:Case[]; unit:string; history:History;
  stability:{ maxDrift:number; maxShareDrift:number; maxPairDrift:number; case:number };
  missed:number;
};
export type Answer = Held | Explained;
export type Packet = {
  format:typeof version; source:string; request:string; report:Answer;
  external_action_authorized:false; digest:string;
};

export function prepare(a:Assembly, request:unknown):Design {
  const parsed = changeSpec.safeParse(request);
  if (!parsed.success) fail("Choose a target, a statistic, a hierarchy and finite settings. Use a tolerance between 0 and 0.05.");
  const spec = parsed.data;
  const variable = a.variables.get(spec.target);
  if (!variable || variable.part.kind === "cloud") return fail("Choose a measured part in this system.");
  if (spec.exercise) scenario(a,spec.exercise);
  control(a,spec.changes);
  const plan = orderPlan(Object.keys(spec.changes),spec.hierarchy);
  const changes = plan.factors.map(path => {
    const from = a.controls.get(path)!, to = spec.changes[path];
    if (from === to) fail("Remove unchanged setting " + path + ".");
    return { path, from, to, unit:unitOf(a,path) };
  });
  const goal:Goal = { name:variable.part.name, path:variable.path, variable:variable.path, scope:variable.owner, reading:spec.reading };
  const cases = plan.masks.length;
  const calls = 2*cases, steps = Math.round((a.book.time.stop-a.book.time.start)/a.book.time.dt)+1;
  const coupling = spec.exercise ? steps*(scenario(a,spec.exercise).commands.length+1) : 0;
  // Include a floor for per-run compilation. Each row requires a full
  // clock and a half-step replay with the same seed and exercise.
  const work = 3*cases*Math.max(256, a.work + a.goals.length * steps + coupling);
  const limit = BOUNDS.studyWork;
  const quote:Quote = { spec,changes,cases,calls,orders:plan.orders,terms:plan.terms,groups:plan.rows.length,
    pairs:plan.pairs.length,work,limit,runnable:work <= limit && 2*a.work <= BOUNDS.samples };
  return { plan, quote, goal };
}

export function sourceId(a:Assembly) {
  return sha256Hex(canonicalJson(a.book)).then(id => "fcs_"+id);
}
export async function requestId(source:string,spec:Spec) {
  return "fcq_"+await sha256Hex(canonicalJson({version,source,spec}));
}
export async function packet(a:Assembly,report:Answer):Promise<Packet> {
  const source = await sourceId(a), request = await requestId(source,report.quote.spec);
  const digest = "fcr_"+await sha256Hex(canonicalJson({version,source,request,report}));
  return { format:version,source,request,report,digest,external_action_authorized:false };
}

// Only compare a transfer against an independently recomputed packet.
export function matches(expected:Packet, saved:unknown) {
  try { return canonicalJson(expected) === canonicalJson(saved); }
  catch { return false; }
}

export function drift(x:number,y:number) {
  const scale = Math.max(1e-12,Math.abs(x),Math.abs(y));
  return Math.abs(x/scale - y/scale);
}

export function flags(coarse:Result, fine:Result):Flags {
  const failures = (r:Result) => r.tested-r.passed;
  const missing = (r:Result) => r.demands.filter(d => !d.fits || d.declared < d.shares.length).length;
  const missed = (r:Result) => r.events ? r.events.missed.length + r.events.violations.length : 0;
  return {
    criteria:Math.max(failures(coarse),failures(fine)),
    negative:Math.max(coarse.negatives.length,fine.negatives.length),
    capacity:Math.max(missing(coarse),missing(fine)),
    missed:Math.max(missed(coarse),missed(fine))
  };
}
export function sameSequence(left:Result, right:Result) {
  if (!left.events && !right.events) return true;
  const a = left.events?.attempts, b = right.events?.attempts;
  return !!a && !!b && a.length === b.length && a.every((v,i) => v.command === b[i].command &&
    v.event === b[i].event && v.result === b[i].result &&
    Math.abs(v.time-b[i].time) <= 1e-9*Math.max(1, Math.abs(v.time)));
}

export function compare(a:Assembly,design:Design,index:number) {
  const { goal,plan,quote:{spec} } = design;
  const inputs = Object.fromEntries(members(plan,index).map(key => [key,spec.changes[key]]));
  const left = evaluate(a,inputs,false,false,spec.exercise);
  const right = evaluate(a,inputs,true,false,spec.exercise);
  const coarse = measure(a,left.run,goal), fine = measure(a,right.run,goal);
  const x = left.run.series[goal.variable], y = right.run.series[goal.variable];
  if ((x.length-1)*2 !== y.length-1) fail("These two simulations do not share the same clock.");
  let difference = drift(coarse.value,fine.value);
  for (let k=0;k<x.length;k++) difference = Math.max(difference,drift(x[k],y[2*k]));
  const row:Case = {
    mask:plan.masks[index].toString(16), value:fine.value, coarse:coarse.value, drift:difference,
    flags:flags(left,right), sequence:sameSequence(left,right), ...(fine.at === undefined ? {} : {time:fine.at})
  };
  const size = Math.min(x.length,limits.samples);
  const steps = Array.from({length:size},(_,i) => Math.round(i*(x.length-1)/Math.max(1,size-1)));
  return { row, unit:fine.unit, times:steps.map(k => left.run.times[k]), samples:steps.map(k => y[2*k]) };
}

export function* explain(a:Assembly,request:unknown):Generator<number,Answer> {
  const design = prepare(a,request);
  const {quote,plan} = design;
  if (!quote.runnable) return {status:"held",reason:"limit",message:"Shorten the clock or compare fewer settings to fit the simulation budget.",count:0,quote};
  const cases:Case[] = [], values:number[][] = [];
  let times:number[] = [], unit = "", missed = 0, worst = 0;
  const hold = (reason:Held["reason"],message:string,index?:number):Held => ({
    status:"held",quote,reason,count:cases.length,message,
    ...(index === undefined ? {} : {active:members(plan,index),...(cases[index] && {case:cases[index]})})
  });
  for (let i=0; i<quote.cases; i++) {
    try {
      const sample = compare(a,design,i);
      const {row} = sample;
      unit = sample.unit;
      times = sample.times;
      values.push(sample.samples);
      cases.push(row);
      if (row.flags.negative) return hold("negative","A nonnegative stock became negative.",i);
      if (row.flags.capacity) return hold("capacity","A resource limit was exceeded or reservations were missing.",i);
      if (!row.sequence) return hold("sequence","Changing the integration step changed an event, its result or its time.",i);
      if (row.drift > quote.spec.tolerance) return hold("drift","Halving the step changed a measurement or a shared clock reading beyond tolerance.",i);
      if (cases[worst].drift < row.drift) worst = i;
      if (row.flags.criteria || row.flags.missed) missed++;
      yield cases.length;
    } catch {
      return hold("calculation","One combination could not be simulated. Review the changes at this step.",i);
    }
  }
  try {
    const result = allocation(plan,cases.map(c => c.value));
    const coarse = allocation(plan,cases.map(c => c.coarse));
    // Scale by the size of the observed change when a near-zero share
    // would otherwise make a small absolute discrepancy look unbounded.
    const gap = (x:number,y:number) => {
      const scale = Math.max(1e-12,Math.abs(x),Math.abs(y),Math.abs(result.delta),Math.abs(coarse.delta));
      return Math.abs(x/scale-y/scale);
    };
    const maxShareDrift = Math.max(...result.rows.flatMap((r,i) => [
      gap(r.contribution,coarse.rows[i].contribution),gap(r.alone,coarse.rows[i].alone)]));
    const maxPairDrift = Math.max(0,...result.pairs.map((p,i) => gap(p.value,coarse.pairs[i].value)));
    if (Math.max(maxShareDrift,maxPairDrift,gap(result.delta,coarse.delta)) > quote.spec.tolerance)
      return hold("precision","The split changes too much when the step is halved. Try a shorter step.");
    const traces = plan.rows.map(() => [] as number[]);
    for (let t=0;t<times.length;t++) {
      const frame = allocation(plan,values.map(v=>v[t]));
      frame.rows.forEach((row,i) => traces[i].push(row.contribution));
    }
    const history = { times, baseline:values[0],changed:values[1],traces,unit:unitOf(a,quote.spec.target) };
    return { status:"complete", quote, cases, result, history, unit, missed,
      stability:{maxDrift:cases[worst].drift,maxShareDrift,maxPairDrift,case:worst} };
  } catch {
    return hold("precision","The contributions could not be reconciled at the current numeric scale.");
  }
}

export function runComparison(a:Assembly,request:unknown):Answer {
  const work = explain(a,request);
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}
