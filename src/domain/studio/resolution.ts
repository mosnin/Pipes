import { assemble, type Assembly } from "./assemble";
import { runStress } from "./resilience/run";
import { evaluate } from "./evaluate";
import { generateSchedules } from "./schedules/family";
import { evaluateOrder } from "./schedules/run";
import { fail } from "./format";
import { matchTrace } from "./calibration/observations";
import { riskReading } from "./architecture/analysis";
import { missedTiming } from "./temporal/summary";
import { compareSteps } from "./pairs";
import { materialize, trial, type Study, type Trial } from "./study";

/** Coarse validation ordinals are local, fine ordinals include all design
 * cases first. Keep the lookup shared between Studio and the agent tools. */
export function lookupPair(data: Study, row: Trial) {
  const split=data.spec.design.length;
  const fineIndex=row.scenario+(row.phase==="validation" ? split : 0);
  const phase=fineIndex<split ? "design" : "validation";
  const index=fineIndex-(phase==="validation" ? split : 0);
  const base=data.trials.find(t=>t.candidate===row.candidate && t.phase===phase && t.scenario===index);
  const fine=data.trials.find(t=>t.candidate===row.candidate && t.phase==="finer" && t.scenario===fineIndex);
  return {base,fine,phase,index} as const;
}

/** One additional independent integration on the frozen version. This can
 * explain a disagreement, but never replaces evidence or affects ranking. */
export function diagnose(a: Assembly, data: Study, caseIndex:number) {
  const row=data.trials[caseIndex] ?? fail("Choose a recorded case index.");
  const {base,fine,index,phase}=lookupPair(data,row);
  if (!base || !fine || base.error || fine.error) fail("Choose a case with two completed simulations.");
  const settings=data.spec[phase][index];
  if (!settings) fail("Missing recorded operating condition.");
  const candidate=data.candidates[row.candidate] ?? fail("Unknown design.");
  const book=materialize(a,candidate);
  const dt=a.book.time.dt;
  const model=assemble({...book,time:{...book.time,dt:dt/3}});
  const s=data.spec.resilience;
  const order=data.spec.schedules ? generateSchedules(a,data.spec.schedules).orders[index]?.exercise : undefined;
  if(data.spec.schedules && !order) fail("Missing generated schedule.");
  const result=order?evaluateOrder(model,order):s?runStress(model,s,settings,s[phase][index],false,data.spec.exercise).result:
    evaluate(model,settings,false,false,data.spec.exercise);
  const extra=riskReading(trial(result),candidate.architecture,a.root.definition.faults?.limit);
  if(data.spec.calibration) matchTrace(extra,result,data.spec.calibration,fine.scenario);
  const period=order?order.period:book.scenarios?.find(s=>s.id===data.spec.exercise)?.period;
  const tolerance=data.spec.maxEventShift ?? dt;
  function describe(x:Trial,y:Trial) {
    const delta=compareSteps(x,y,order?{...data.spec,exercise:order.id}:data.spec,tolerance);
    const k=delta.reading;
    const left=x.events?.steps, right=y.events?.steps;
    let difference;
    if (left && right) {
      for(let i=0;i<Math.max(left.length,right.length);i++) {
        const u=left[i], v=right[i];
        if(!u || !v || u[0]!==v[0] || u[1]!==v[1] || Math.abs(u[2]-v[2])>1e-10) {
          difference={index:i,from:u ?? null,to:v ?? null};
          break;
        }
      }
    }
    return {...delta,...(k!==undefined ? {values:[x.observations[k],y.observations[k]]} : {}),
      ...(difference ? {firstEvent:difference} : {})};
  }
  return {
    candidate:row.candidate, phase, condition:index, steps:[dt,dt/2,dt/3], samples:extra.samples,
    ...(data.spec.exercise || order ? {fixedSampling:period!==undefined, ...(period!==undefined ? {period} : {})} : {}),
    original:describe(base,fine), refined:describe(fine,extra), breaches:extra.breaches.slice(0,8),
    totalBreaches:extra.breaches.length, negativeStocks:extra.unsafe, overBudget:extra.budgets,
    ...(extra.timing ? { timing:{missed:missedTiming(extra),total:extra.timing.length,
      verdicts:extra.timing.map(([state])=>state)} } : {}),
    eventMisses:extra.events?.misses.length ?? 0, violations:extra.events?.violations ?? 0,
    recordedConfirmation:data.confirmed
  };
}
export type Resolution = ReturnType<typeof diagnose>;
