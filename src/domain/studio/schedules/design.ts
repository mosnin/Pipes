import { assemble, type Assembly } from "../assemble";
import { fail } from "../format";
import { progressBounds, proposeProgress } from "../progress-review";
import { serviceBounds, trackCycle, trackEvent, tracker } from "../service-cycle";
import { explore, type Exploration } from "../states";
import type { SchedulePolicy } from "./family";

export type PolicyRequest={policy:SchedulePolicy;required?:string[]};
export type FixedDesign={
  model:Assembly;
  summary:{verified:boolean;complete:boolean;states:number;rules:number;passed:number;deadlocks:number;
    first?:number;returnWithin?:number;longestGap?:number;guards?:number;required?:number}
};
function summary(g:Exploration) {
  return {verified:g.ok,complete:g.complete,states:g.nodes.length,rules:g.findings.length,
    passed:g.findings.filter(f=>f.verdict==="pass").length,deadlocks:g.deadlocks.length};
}

/** The compiler receives the original system and the named requirements.
 * No generated schedule or score is available during design. */
export function freezeDesign(source:Assembly,spec?:PolicyRequest):FixedDesign {
  if(!spec) return {model:source,summary:summary(explore(source))};
  const {policy:p,required}=spec;
  const cycle=p.cycle ? trackCycle(source,p.cycle) : undefined;
  const ordered=cycle?.a??source;
  const a=p.counter ? trackEvent(ordered,p.counter) : ordered;
  const rule=cycle?.id??p.rule??fail("Choose a positive service rule.");
  const g=explore(a);
  const {review,contract}=proposeProgress(a,g,rule,p.preference,a!==source ? source : undefined,required);
  if((review.status!=="ready" && review.status!=="satisfied") || (required && !contract?.ok))
    fail(review.reason??"The design failed a required replay.");
  const model=review.status==="ready" && review.book ? assemble(review.book) : a;
  const b=progressBounds(review)!;
  const r=tracker(g,rule),goals=r && serviceBounds(g,review,r);
  const longestGap=goals?.every(t=>t.complete && t.returnWithin!==undefined) ?
    Math.max(...goals.map(t=>t.returnWithin!)):undefined;
  return {model,summary:{...summary(review.next),first:b.first,returnWithin:b.returnWithin,
    guards:b.guards,longestGap,required:contract?.attempts}};
}
