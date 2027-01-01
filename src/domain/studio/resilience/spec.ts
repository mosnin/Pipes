import { z } from "zod";
import { canonicalJson } from "@/domain/runs/version";
import type { Assembly } from "../assemble";
import { unitOf, type Settings } from "../evaluate";
import { address, BOUNDS, fail } from "../format";
import { scenario } from "../scenario";
import { planResponse, type ResponseSpec } from "../response/spec";
import type { StudySpec } from "../study";

const scale = z.number().min(1e-12).max(1e15);
const amount = z.number().min(-1e15).max(1e15);
const channel = z.strictObject({ path: address, unit: z.string().max(80), scale });
const matrix = z.array(z.array(amount).min(1).max(8)).max(32);

/** Changes are in physical units. Each row goes with exactly one set of
 * operating conditions. Targets are fixed across all designs and cases. */
export const resilienceSchema = z.strictObject({
  timeUnit: z.string().max(80), at: z.number(), recoverBy: z.number(), dwell: z.number().positive(),
  sources: z.array(channel).min(1).max(8),
  outputs: z.array(channel.extend({target:amount})).min(1).max(16),
  limit: scale, band: scale,
  design: matrix.min(1), validation: matrix.default([]),
  priority: z.enum(["change","peak","tail"]).default("change"),
  challenge: z.strictObject({
    condition: z.number().int().min(0).max(31).default(0),
    rounds: z.number().int().min(1).max(6).default(2),
    probe: z.number().min(.0001).max(1).default(.05),
    tolerance: z.number().min(.000001).max(.25).default(.02)
  }).optional()
});
export type Resilience = z.output<typeof resilienceSchema>;

export function challengeSpec(s:Resilience, settings:Settings, exercise?:string): ResponseSpec {
  const check = s.challenge ?? fail("Choose a challenge to test.");
  return { timeUnit:s.timeUnit, at:s.at, inputs:s.sources,
    outputs:s.outputs.map(({path,unit,scale})=>({path,unit,scale})),
    limit:s.limit, band:s.band, dwell:s.dwell, probe:check.probe,
    tolerance:check.tolerance, settings, ...(exercise?{exercise}:{}) };
}

/** A sign flip, a rescaling or a different ordering of the same physical
 * displacement cannot be presented as a fresh validation direction. */
export function displacement(s:Resilience, delta:number[], family=false) {
  const rows = s.sources.map(({path},i)=>[path,delta[i]] as const)
    .filter(([,v])=>v!==0).sort(([a],[b])=>a<b?-1:1);
  if (!family || !rows.length) return rows;
  let largest = 0;
  for (const [,x] of rows) if (Math.abs(x)>Math.abs(largest)) largest=x;
  return rows.map(([p,x])=>[p,Math.round(x/largest*1e9)] as const).filter(([,v])=>v!==0);
}

export function pointKey(a:Assembly, conditions:Settings, s:Resilience, values:number[], family:boolean) {
  const settings=Object.fromEntries(Object.entries(conditions).filter(([k,n])=>a.controls.get(k)!==n));
  return canonicalJson([settings,displacement(s,values,family)]);
}

/** Check complete probes before running any. Only operating settings and
 * physical vectors enter identity. Limits and targets cannot create novelty. */
export function probeDirections(s:Resilience, tested:number[][]) {
  return [s.sources.map(()=>0),...s.sources.map((_,i)=>s.sources.map((c,j)=>i===j?c.scale:0)),...tested];
}

export function distinctDirections(a:Assembly, spec:StudySpec, tested:number[][]=[]) {
  const s=spec.resilience!;
  const exact=new Set<string>(), learned=new Set<string>();
  if (s.challenge && spec.design[s.challenge.condition]) {
    const settings=spec.design[s.challenge.condition];
    for (const delta of probeDirections(s,tested)) learned.add(pointKey(a,settings,s,delta,true));
  }
  for (const phase of ["design","validation"] as const) {
    if (spec[phase].length!==s[phase].length) fail("Supply a disturbance for every "+phase+" condition.");
    s[phase].forEach((values,i)=>{
      if (values.length!==s.sources.length) fail("Set one change in physical units for every source.");
      const row=spec[phase][i];
      const id=pointKey(a,row,s,values,false);
      if (exact.has(id)) fail("Repeated operating condition and disturbance. Use distinct cases.");
      exact.add(id);
      const family=pointKey(a,row,s,values,true);
      if (phase==="design") learned.add(family);
      else if (learned.has(family)) fail("Reserve a different disturbance direction or operating condition. Sign and scale changes repeat a design case or search probe.");
    });
  }
}

export function checkResilience(a:Assembly,spec:StudySpec,count:number) {
  const s=spec.resilience!;
  if (!spec.paired || !spec.finer) fail("Use paired comparisons at two time steps.");
  if (spec.calibration || spec.synthesis || spec.response || spec.objective)
    fail("Use a parameter grid and a resilience priority for these trials.");
  if (a.goals.length+2>BOUNDS.measures) fail("Reserve two measurements for resilience.");
  const clock=a.book.time;
  if (s.timeUnit!==clock.unit) fail("Check the clock unit.");
  for (const t of [s.at,s.recoverBy]) {
    const tick=(t-clock.start)/clock.dt;
    if (tick<0 || !Number.isSafeInteger(Math.round(tick)) || Math.abs(tick-Math.round(tick))>1e-7)
      fail("Choose a shock time and recovery deadline on model samples.");
  }
  if (s.at>=s.recoverBy || s.recoverBy+s.dwell>clock.stop+clock.dt*1e-7 || s.recoverBy>=clock.stop)
    fail("Place recovery after the shock and leave enough time to observe the dwell.");
  if (s.band>=s.limit) fail("Use a recovery band below the peak limit.");
  for (const channels of [s.sources,s.outputs]) {
    if (new Set(channels.map(c=>c.path)).size!==channels.length) fail("Select each path only once per list.");
    for (const c of channels) {
      const v=a.variables.get(c.path)?.part;
      if (!v || v.kind==="cloud" || v.kind==="constant" || (channels===s.sources && v.kind!=="stock"))
        fail("Choose visible stocks as sources and computed signals as outputs.");
      if (unitOf(a,c.path)!==c.unit) fail("Check the physical unit for "+c.path+".");
    }
  }
  for (const {part} of a.variables.values()) {
    const expression = "equation" in part ? part.equation : "rule" in part ? part.rule : "";
    if (/\brandom\s*\(/i.test(expression)) fail("Replace random forcing with fixed simulation data.");
  }
  distinctDirections(a,spec);
  const challenge=s.challenge;
  const initial=s.design.length;
  if (challenge && challenge.condition>=initial) fail("Only a design condition can seed the challenge.");
  const rounds=challenge?.rounds??0;
  const bound=initial+2*Math.max(0,rounds-1);
  if (bound>32) fail("Reserve two design rows per refinement.");
  const check=challenge?planResponse(a,challengeSpec(s,spec.design[challenge.condition],spec.exercise)):undefined;
  const pairs=bound*count+Math.min(2,count)*s.validation.length;
  const runs=2*pairs+rounds*(check?.runs??0);
  const ticks=1+Math.round((clock.stop-clock.start)/clock.dt);
  const script=spec.exercise?scenario(a,spec.exercise):undefined;
  const load=script?ticks*(1+script.commands.length+script.couplings.length):0;
  const work=3*pairs*Math.max(a.work+ticks*s.outputs.length,load)+rounds*(check?.work??0);
  if (runs>BOUNDS.cases || work>BOUNDS.studyWork || 2*a.work>BOUNDS.samples || 2*(ticks-1)>20000)
    fail("Reduce grid, rounds, cases or simulation time. The plan needs up to "+runs+" runs and "+
      work.toLocaleString("en-US")+" sampled values. Limits are 128 and 6,000,000.");
  return {runs,work,initial,validation:s.validation.length,rounds,perRound:check?.runs??0,pairs};
}
export type ResiliencePlan=ReturnType<typeof checkResilience>;
