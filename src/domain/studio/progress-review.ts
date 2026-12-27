import { assemble, type Assembly } from "./assemble";
import { evaluate, health } from "./evaluate";
import { fail, type Book } from "./format";
import { obstructs, retains, type Progress, type ProgressGame } from "./progress";
import { serviceBounds, tracker } from "./service-cycle";
import type { Exploration, Step } from "./states";

export type SolvedProgress=Exclude<Progress,{status:"unknown"}>;

export function progressBounds(p:SolvedProgress) {
  if(!("projection" in p)) return;
  const {reachable,checkpoints,kept,cuts,external,returns,maxWait}=p.projection;
  return {first:p.game.rank[0],returnWithin:returns || undefined,fromAny:maxWait,checkpoints,
    reachable:reachable.size,events:kept,external,cuts,guards:p.blocks.length};
}

export function decision(g:Exploration,p:ProgressGame,e:Step) {
  if(p.rank[e.from]>=0) {
    if(g.network.actions[e.action].external) return "external";
    if(retains(p,e)) return "allow";
    return p.rank[e.to]<0 ? "exclude" : "nondecreasing";
  }
  if(p.hazard[e.from]) return "violation";
  if(obstructs(p,e) && (g.network.actions[e.action].external || !p.external[e.from])) return "obstruction";
  return "other";
}

export function progressExercise(book:Book,id:string) {
  const a=assemble(book);
  const result=evaluate(a,{},false,false,id);
  const events=result.events ?? fail("The scenario could not run.");
  const spec=a.book.scenarios!.find(s=>s.id===id)!;
  const {active,blocked,fired,missed,violations}=events;
  const checks=health(result);
  const deficit=result.demands.find(d=>!d.fits);
  const pool=deficit ?? (result.demands.length===1 ? result.demands[0] : undefined);
  const timing=checks.timing.find(t=>t.status!=="pass");
  const issue=deficit ? "Insufficient capacity in "+deficit.id :
    checks.negatives.length ? "Negative stock at "+checks.negatives[0].path :
    checks.misses.length ? "Outside limits at "+checks.misses[0].variable :
    timing ? "Timing "+timing.status+" at "+timing.path : undefined;
  // Keep environment-specific engine metadata out of a portable receipt.
  return {id,ok:events.ok && checks.ok && !deficit,active,blocked,fired,missed:missed.length,violations:violations.length,
    issue,pool:pool ? {id:pool.id,peak:pool.peak,limit:pool.limit,unit:pool.unit} : undefined,
    firstMiss:missed.length ? spec.commands[missed[0]].event : undefined,
    firstViolation:violations[0]?.rule};
}

export function progressTrial(a:Assembly,p:Progress,exercise:string) {
  const before=progressExercise(a.book,exercise);
  const after=p.status==="satisfied" ? before :
    p.status==="ready" && p.book ? progressExercise(p.book,exercise) : undefined;
  return {before,after};
}

export function progressDraft(p:Progress,exercise?:string) {
  if(p.status!=="ready" || !p.book) fail(p.reason || "No new progress controls or rule to apply.");
  if(exercise && !progressExercise(p.book,exercise).ok)
    fail("The selected scenario has missed expectations or an unresolved check. Inspect the proposed design.");
  return p.book;
}

/** A portable game certificate, with no computed safety claims about a
 * real controller. State numbers follow the source's BFS enumeration.
 * Include the candidate only after an exact projection and full recheck. */
export function certificate(a:Assembly,g:Exploration,p:SolvedProgress,exercise?:string,source?:Assembly) {
  if(g.network!==a.network) fail("Export from the same search.");
  const trial=exercise ? progressTrial(source ?? a,p,exercise) : undefined;
  const r=tracker(g,p.game.rule.id);
  const cycle=source ? a.root.definition.protocol?.rotation?.goals : undefined;
  if(source && (!r || !cycle || r.owner!=="")) fail("Export the proposed root cycle.");
  return {
    format:r ? "fabric1.progress.v2" : "fabric1.progress.v1",
    ...(cycle ? {cycle} : {}),
    ...(r && "projection" in p ? {services:serviceBounds(g,p,r)} : {}),
    ...(trial ? {trial} : {}),
    source:(source ?? a).book,
    rule:p.game.rule.id,
    preference:p.game.preference,
    rank:Array.from(p.game.rank),
    removed:Array.from(p.game.removed),
    ...(p.status==="ready" && p.book && (!trial || trial.after?.ok) ? {candidate:p.book,checkpoint:p.checkpoint} : {}),
  };
}
