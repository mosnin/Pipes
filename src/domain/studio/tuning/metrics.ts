import type {Tuning} from "./search";
import {worst} from "./bounds";

/** Numerical, opt-in evidence for local audit. Omit names, paths,
 * text, receipts, inputs, source and proposed designs. */
export function metrics(r:Tuning){
  return {format:"fabric1.tuning-metrics.v1" as const,status:"hold" as const,external_action_authorized:false,
    limit:r.budget,selection:r.used,reserved:r.reserved,axes:r.axes.length,goals:r.checks.length,
    design:r.request.design.length+1,held_out:r.request.reserved.length,proposals:r.attempts.length,
    original:worst(r.initial).score,final:worst(r.final).score,eligible:!!r.draft,
    rounds:r.history.map(h=>[h.before,h.after,h.attempts,h.slopes,h.radius,h.predicted??null,
      h.proof?.upper??null,h.proof?.lower??null,Number(h.selected!==undefined),h.proof?Number(h.proof.settled):null]),
    cases:r.validation.cases.map(c=>[c.kind,Number(c.fine),c.before??null,c.passed??null,c.lost??null,c.met??null,
      c.score??null,Number(!!c.issue)])};
}
