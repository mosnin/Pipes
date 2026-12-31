import type {Tuning} from "./search";
import {worst} from "./bounds";

/** Numerical, opt-in evidence for local audit. Omit names, paths,
 * text, receipts, inputs, source and proposed designs. */
export function metrics(r:Tuning){
  const stability=r.stability?{
    required:r.stability.mode==="required",initial_issue:!!r.unstable,
    checked:r.stability.checked,blocks:r.stability.blocks,
    work:r.stability.work,terms:r.stability.polynomial,
    counts:r.stability.cases.map(c=>[c.before,c.after].map(v=>
      v.counts?[v.counts.growing,v.counts.axis,v.counts.decaying]:null))
  }:undefined;
  const e=r.exchange;
  const refinement=e?{
    grid:e.points.length,retries:r.request.challenge!.refinements,
    passes:e.passes.map(p=>[p.used,p.slopes,p.rounds,p.proposals,p.start,p.finish,
      p.response.decision,p.response.promote??null,
      p.response.rows.map(x=>[x.slot,x.misses??null,x.score??null,
        x.goal===undefined?null:r.checks.findIndex(c=>c.goal===x.goal),Number(!!x.issue)])])
  }:undefined;
  return {format:e||stability?"fabric1.tuning-metrics.v2" as const:"fabric1.tuning-metrics.v1" as const,
    status:"hold" as const,external_action_authorized:false,refinement,stability,
    limit:r.budget,selection:r.used,reserved:r.reserved,axes:r.axes.length,goals:r.checks.length,
    design:r.request.design.length+1+(e?.added.length??0),held_out:r.request.reserved.length,proposals:r.attempts.length,
    original:worst(r.initial).score,final:worst(r.final).score,eligible:!!r.draft,
    rounds:r.history.map(h=>[h.before,h.after,h.attempts,h.slopes,h.radius,h.predicted??null,
      h.proof?.upper??null,h.proof?.lower??null,Number(h.selected!==undefined),h.proof?Number(h.proof.settled):null]),
    cases:r.validation.cases.map(c=>[c.kind,Number(c.fine),c.before??null,c.passed??null,c.lost??null,c.met??null,
      c.score??null,Number(!!c.issue)])};
}
