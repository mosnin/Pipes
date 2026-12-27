import { assemble, type Assembly } from "./assemble";
import { addedCounters, changesToCounter } from "./counter";
import { memoryPlan, memoryWitness } from "./memory-plan";
import { evaluate, health } from "./evaluate";
import { fail, type Book } from "./format";
import { obstructs, required, retains, type Preference, type Progress, type ProgressGame } from "./progress";
import { collectRequests, type Requests, type RequestChoice } from "./requirements";
import { assess, serviceBounds, tracker } from "./service-cycle";
import type { Exploration, Step } from "./states";

export type SolvedProgress=Exclude<Progress,{status:"unknown"}>;

export function progressBounds(p:SolvedProgress) {
  if(!("projection" in p)) return;
  const {reachable,checkpoints,kept,cuts,external,returns,maxWait}=p.projection;
  return {first:p.game.rank[0],returnWithin:returns || undefined,fromAny:maxWait,checkpoints,
    reachable:reachable.size,events:kept,external,cuts,guards:p.blocks.length};
}

export function decision(g:Exploration,p:ProgressGame,e:Step) {
  if(p.obligations?.cut.has(e)) return "blocked";
  if(p.rank[e.from]>=0) {
    if(g.network.actions[e.action].external) return "external";
    if(p.obligations?.keep.has(e)) return "required";
    if(retains(p,e)) return "allow";
    return p.rank[e.to]<0 ? "exclude" : "nondecreasing";
  }
  if(p.hazard[e.from]) return "violation";
  if(obstructs(p,e) && (required(g,e,p.obligations) || !p.mandatory[e.from])) return "obstruction";
  return "other";
}

function runScenario(book:Book,id:string,expected?:RequestChoice[]) {
  const a=assemble(book);
  const result=evaluate(a,{},false,false,id);
  const events=result.events ?? fail("The scenario could not run.");
  const spec=a.book.scenarios!.find(s=>s.id===id)!;
  const {active,blocked,fired,missed,violations}=events;
  const checks=health(result);
  const deficit=result.demands.find(d=>!d.fits);
  const pool=deficit ?? (result.demands.length===1 ? result.demands[0] : undefined);
  const timing=checks.timing.find(t=>t.status!=="pass");
  const diverged=expected && (events.attempts.length!==expected.length || events.attempts.some((entry,i)=>{
    const want=expected[i];
    const status=want.decision==="external" || want.decision==="keep" ? "fired" :
      want.decision==="unavailable" ? "unavailable" : "blocked";
    return entry.time!==want.time || entry.command!==want.command || entry.event!==want.event || entry.result!==status;
  }));
  const issue=diverged ? "The replay diverged from the requested commands." : deficit ? "Insufficient capacity in "+deficit.id :
    checks.negatives.length ? "Negative stock at "+checks.negatives[0].path :
    checks.misses.length ? "Outside limits at "+checks.misses[0].variable :
    timing ? "Timing "+timing.status+" at "+timing.path : undefined;
  // Keep environment-specific engine metadata out of a portable receipt.
  return {missed,summary:{id,ok:events.ok && checks.ok && !deficit && !diverged,active,blocked,fired,missed:missed.length,violations:violations.length,
    issue,pool:pool ? {id:pool.id,peak:pool.peak,limit:pool.limit,unit:pool.unit} : undefined,
    firstMiss:missed.length ? spec.commands[missed[0]].event : undefined,
    firstViolation:violations[0]?.rule}};
}
export function progressExercise(book:Book,id:string,expected?:RequestChoice[]) {
  return runScenario(book,id,expected).summary;
}

export type RequirementRecord={
  ids:string[]; attempts:number; keep:number; cut:number;
  checks?:ReturnType<typeof progressExercise>[]; ok:boolean;
};
export type Proposal={review:Progress;requests?:Requests;contract?:RequirementRecord};

/** Apply the proof to the real draft with no forced commands. Holds on
 * the first failed objective retain the graph for diagnosing the issue.
 * Nothing in the request walk counts as evidence that this replay passed. */
export function checkRequests(a:Assembly,review:Progress,requests?:Requests):Proposal {
  if(!requests) return {review};
  if(review.status!=="unknown" && review.game.obligations!==requests.terms)
    fail("Reconstruct the requirements against the current state graph.");
  const {ids,terms,rows}=requests;
  const book=review.status==="ready" ? review.book : review.status==="satisfied" ? a.book : undefined;
  const checks=book && ids.map(id=>progressExercise(book,id,rows.filter(r=>r.scenario===id)));
  const contract={ids,attempts:rows.length,keep:terms.keep.size,cut:terms.cut.size,checks,
    ok:!!checks && checks.every(c=>c.ok)};
  const broken=checks?.find(c=>!c.ok);
  if(broken && "projection" in review) {
    const reason=broken.issue ?? (broken.firstMiss ? "Missed "+broken.firstMiss : "Violated "+broken.firstViolation);
    return {review:{...review,status:"conflict",book:undefined,reason:broken.id+" on hold. "+reason},requests,contract};
  }
  return {review,requests,contract};
}

export function proposeProgress(a:Assembly,g:Exploration,rule:string,preference?:Preference,source?:Assembly,
  scenarios?:string[]):Proposal {
  const requests=scenarios ? collectRequests(a,g,scenarios) : undefined;
  const review=assess(a,g,rule,preference,source,requests?.terms);
  return checkRequests(a,review,requests);
}

/** Rerun the same objective and preference without the extra decisions.
 * A miss belongs to a command, which can have multiple attempts. */
export function compareRequirements(a:Assembly,g:Exploration,p:SolvedProgress,ids:string[],source?:Assembly) {
  const reference=assess(a,g,p.game.rule.id,p.game.preference,source);
  const book=reference.status==="ready" ? reference.book : reference.status==="satisfied" ? a.book : undefined;
  const runs=book && ids.map(id=>runScenario(book,id));
  return {status:reference.status,reason:reference.reason,
    bounds:reference.status==="unknown" ? undefined : progressBounds(reference),
    runs};
}
export type Comparison=ReturnType<typeof compareRequirements>;

export function progressTrial(a:Assembly,p:Progress,exercise:string) {
  const before=progressExercise(a.book,exercise);
  const after=p.status==="satisfied" ? before :
    p.status==="ready" && p.book ? progressExercise(p.book,exercise) : undefined;
  return {before,after};
}

export function progressDraft(p:Progress,exercise?:string,contract?:RequirementRecord) {
  if(p.status!=="ready" || !p.book) fail(p.reason || "No new progress controls or rule to apply.");
  if(p.game.obligations && !contract?.ok) fail("Check every required scenario before saving.");
  if(exercise && !progressExercise(p.book,exercise).ok)
    fail("The selected scenario has missed expectations or an unresolved check. Inspect the proposed design.");
  return p.book;
}

/** A portable game certificate, with no computed safety claims about a
 * real controller. State numbers follow the source's BFS enumeration.
 * Include the candidate only after an exact projection and full recheck. */
export function certificate(a:Assembly,g:Exploration,p:SolvedProgress,exercise?:string,source?:Assembly,contract?:RequirementRecord) {
  if(g.network!==a.network) fail("Export from the same search.");
  if(!!p.game.obligations!==!!contract) fail("Include the required scenarios in this proof.");
  const trial=exercise ? progressTrial(source ?? a,p,exercise) : undefined;
  const r=tracker(g,p.game.rule.id);
  const before=source?.root.definition.protocol;
  const cycle=source && !before?.rotation ? a.root.definition.protocol?.rotation?.goals : undefined;
  const counter=source && changesToCounter(source,a);
  const memory=source && counter && contract ? memoryWitness(memoryPlan(g,p.game.rule.id,collectRequests(a,g,contract.ids),
    addedCounters(source,g.network).map(c=>c.index))) : undefined;
  if(source && !counter && !cycle) fail("Export a proposed monitor.");
  if(cycle && (!r || r.owner!=="")) fail("Export the proposed root cycle.");
  return {
    ...(counter ? {counter,memory} : {}),
    format:counter ? "fabric1.progress.v4" : contract ? "fabric1.progress.v3" : r ? "fabric1.progress.v2" : "fabric1.progress.v1",
    ...(contract ? {contract} : {}),
    ...(cycle ? {cycle} : {}),
    ...(r && "projection" in p ? {services:serviceBounds(g,p,r)} : {}),
    ...(trial ? {trial} : {}),
    source:(source ?? a).book,
    rule:p.game.rule.id,
    preference:p.game.preference,
    rank:Array.from(p.game.rank),
    removed:Array.from(p.game.removed),
    ...(p.status==="ready" && p.book && (!contract || contract.ok) && (!trial || trial.after?.ok) ? {candidate:p.book,checkpoint:p.checkpoint} : {}),
  };
}
