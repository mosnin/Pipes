import { stepMismatch } from "./calibration/observations";
import type { Study, StudySpec, Trial } from "./study";

export type Comparison = {
  ok: boolean;
  reasons: ("criteria" | "calculation" | "drift" | "sequence" | "timing")[];
  drift?: number;
  signal?: {drift:number;index:number};
  shift?: number;
  /** First mismatch in command or outcome. A different length mismatches
   * at the end of the common prefix. */
  step?: number;
  /** Maximum relative discrepancy, indexed in the immutable measurement list. */
  reading?: number;
};

/** Only compare two integrations of the same candidate and condition.
 * Measurement drift uses a symmetric denominator. Time shifts are meaningful
 * only if the sequence of commands and their outcomes also match. */
export function compareSteps(left: Trial, right: Trial, spec: StudySpec, tolerance: number): Comparison {
  const reasons: Comparison["reasons"] = [];
  const result: Comparison = { ok:false, reasons };
  if (left.error || right.error || left.observations.length !== right.observations.length) {
    reasons.push("calculation");
    return result;
  }
  if (!left.complete || !right.complete) reasons.push("criteria");
  left.observations.forEach((v,i) => {
    const x=right.observations[i], scale=Math.max(1e-12,Math.abs(v),Math.abs(x));
    const delta=Math.abs(v/scale-x/scale);
    if (result.drift === undefined || delta > result.drift) {
      result.drift=delta;
      result.reading=i;
    }
  });
  if (spec.calibration) {
    if(!left.fit || !right.fit || left.fit.predicted.length!==right.fit.predicted.length) reasons.push("calculation");
    else result.signal=stepMismatch(left.fit,right.fit,spec.calibration);
  }
  if (Math.max(result.drift??0,result.signal?.drift??0)>spec.maxDrift) reasons.push("drift");
  if (spec.exercise) {
    const a=left.events?.steps, b=right.events?.steps;
    let shift=0;
    if (!a || !b) reasons.push("calculation");
    else {
      for (let i=0; i<Math.max(a.length,b.length); i++) {
        if (!a[i] || !b[i] || a[i][0]!==b[i][0] || a[i][1]!==b[i][1]) {
          result.step=i;
          reasons.push("sequence");
          break;
        }
        shift=Math.max(shift,Math.abs(a[i][2]-b[i][2]));
      }
      if (result.step === undefined) {
        result.shift=shift;
        if (shift>tolerance+1e-10) reasons.push("timing");
      }
    }
  }
  result.ok=!reasons.length;
  return result;
}

/** Keep the design ranking and held-out cases in separate projections.
 * Never include validation outcomes in a candidate score. */
export function screening(study:Study) {
  if (!study.spec.paired) return undefined;
  return study.candidates.map(c=>{
    const rows=study.trials.filter(t=>t.candidate===c.id && t.phase==="finer");
    const cases=rows.filter(r=>r.scenario<study.spec.design.length);
    const failures=cases.filter(t=>!t.pair?.ok);
    return {
      id:c.id, pass:cases.length-failures.length, total:cases.length,
      drift:Math.max(0,...cases.map(t=>Math.max(t.pair?.drift??0,t.pair?.signal?.drift??0))),
      ...(study.spec.exercise ? { shift:Math.max(0,...cases.map(t=>t.pair?.shift ?? 0)),
        changed:cases.filter(t=>t.pair?.reasons.includes("sequence")).length } : {}),
      ...(failures.length ? { first:study.trials.indexOf(failures[0]), reason:failures[0].pair?.reasons[0] } : {})
    };
  });
}
