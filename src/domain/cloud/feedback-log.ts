import { feedbackExit, roundKeys, type Feedback } from "./feedback";
import type { Hierarchy, Frame } from "./hierarchy";
import { inputsFor, invalid, type Plan, type Task } from "./plan";
import { readField } from "./rule";
import { combineMeters, type Project } from "./runtime";

export function feedbackScopes(h?: Hierarchy) {
  return [...(h?.feedback ? [{ path:"", feedback:h.feedback }] : []),
    ...(h?.frames.flatMap(f => f.feedback ? [{ path:f.path, feedback:f.feedback }] : []) ?? [])];
}

function keyOf(f: Frame, local: string) {
  const pair = Object.entries(f.members).find(([, id]) => id === local);
  if (!pair) invalid("The recorded port is missing. Recheck the pinned system.");
  return pair[0];
}
function layout(h: Hierarchy, path: string, feedback: Feedback) {
  const parent = path ? h.frames.find(f => f.path === path) : undefined;
  const task = (id:string) => parent ? keyOf(parent,id) : id;
  function part(local: string) {
    const frame = h.frames.find(f => f.path === (path ? path + "." + local : local));
    if (!frame) invalid("Missing feedback instance. Check the source version.");
    return frame;
  }
  const rounds = Array.from({length:feedback.rounds}, (_,i) => {
    const round = i + 1;
    const k = roundKeys(feedback,round);
    const build = part(k.build), review = part(k.review);
    return {round, build, review,
      answer:keyOf(build,feedback.build.output), critique:keyOf(review,feedback.review.output),
      check:task(round === feedback.rounds ? k.result : k.check), pass:task(k.result)};
  });
  return {rounds, output:task(feedbackExit(feedback))};
}

/** Tag only the inputs already present in this lease. No extra contents,
 * expected answers, reviewer thresholds or prior histories are attached. */
export function feedbackContext(h: Hierarchy | undefined, task:Task, plan: Plan) {
  if (!h) return [];
  // A merged review takes its exact result from one of its upstream authors.
  // Pass the format to those authors, including through a nested accepted exit.
  const forwarded = new Set([task.id]);
  for (const t of plan.tasks) if (t.merge?.some(id => forwarded.has(id))) forwarded.add(t.id);
  return feedbackScopes(h).flatMap(({path, feedback}) => {
    const {rounds} = layout(h,path,feedback);
    return rounds.flatMap((r,i) => {
      const side = Object.hasOwn(r.build.members,task.id) ? "build" : Object.hasOwn(r.review.members,task.id) ? "review" : undefined;
      if (!side) return [];
      const previous = rounds[i-1];
      const inputs = inputsFor(task);
      const answer = side === "build" ? previous?.answer : r.answer;
      const review = side === "build" ? previous?.critique : undefined;
      return [{path,round:r.round,limit:feedback.rounds,side,
        ...(answer && inputs.includes(answer) ? {answer} : {}),
        ...(review && inputs.includes(review) ? {review} : {}),
        ...(side === "review" && forwarded.has(r.critique) ? {field:feedback.accept.field ?? "", type:typeof feedback.accept.value} : {})}];
    });
  });
}

/** Status comes from committed transitions. Never infer approval by replaying
 * a plausible review value against an uncommitted or skipped decision. */
export function feedbackLedger(h: Hierarchy | undefined, p: Project, path="") {
  const scope = feedbackScopes(h).find(s => s.path === path);
  if (!h || !scope) invalid("Choose a feedback system path in this version.");
  const f = scope.feedback;
  const {rounds,output} = layout(h,path,f);
  const steps = rounds.map(({round,answer,critique,build,review,check,pass}) => {
    const a = p.work[answer], b = p.work[critique], gate = p.work[check], result = p.work[pass];
    const members = [...Object.keys(build.members),...Object.keys(review.members)].map(id => p.work[id]);
    const value = b.phase === "done" ? readField(f.accept,b.result) : undefined;
    const failed = members.some(m => m.phase === "failed" || m.phase === "rejected");
    const state = result.phase === "done" ? "accepted" : gate.route === "revise" ? "revise"
      : gate.phase === "failed" ? gate.ruleError === "review_not_met" ? "exhausted" : "invalid"
      : failed ? "failed" : members.every(m => m.phase === "skipped") ? "skipped"
      : p.state === "failed" || p.state === "canceled" ? "stopped"
      : a.phase === "done" ? "review" : members.some(m => m.attempt) ? "building" : "pending";
    const starts = members.flatMap(m => m.firstClaimedAt !== undefined ? [m.firstClaimedAt] : []);
    const attempts = members.reduce((n, m) => n + m.attempt, 0);
    const costMicros = members.reduce((n, m) => n + m.charged, 0);
    const usage = combineMeters(...members.map(m => m.usage));
    return {round,answer,critique,check,state,attempts,costMicros,
      ...(starts.length && gate.finishedAt !== undefined ? {elapsedMs:Math.max(0,gate.finishedAt-Math.min(...starts))} : {}),
      ...(usage.receipts ? {usage} : {}),
      ...(value && "value" in value && typeof value.value !== "string" ? {value:value.value} : {}),
      ...(gate.ruleError ? {error:gate.ruleError} : {})};
  });
  const selected = steps.find(r => r.state === "accepted");
  return {path,output,separate:f.separate,delivered:p.work[output].phase === "done",
    ...(selected ? {acceptedRound:selected.round} : {}),steps};
}
export type FeedbackLedger = ReturnType<typeof feedbackLedger>;

/** Store a grade and a small cost record only. No text or private oracle. */
export function scoreFeedback(h:Hierarchy, p:Project, grade:(value:string)=>boolean) {
  const ledger = feedbackLedger(h,p);
  return ledger.steps.map(s => {
    const answer = p.work[s.answer];
    return {state:s.state, costMicros:s.costMicros, attempts:s.attempts,
      ...(answer.phase === "done" ? {correct:grade(answer.result ?? "")} : {}),
      ...(typeof s.value === "number" ? {score:s.value} : {})};
  });
}
export type FeedbackGrades = ReturnType<typeof scoreFeedback>;

export function roundResults(rows: { feedback?: FeedbackGrades; pass?:boolean; state:string }[]) {
  const compared = rows.filter(r => r.feedback?.length);
  if (!compared.length) return;
  const paired = compared.filter(r => r.feedback![0].correct !== undefined);
  const n = Math.max(...compared.map(r => r.feedback!.length));
  return {
    recorded: compared.length, missing:rows.length-compared.length, paired:paired.length,
    firstCorrect:paired.filter(r => r.feedback![0].correct).length,
    finalCorrect:paired.filter(r => r.pass).length,
    gains:paired.filter(r => !r.feedback![0].correct && r.pass).length,
    losses:paired.filter(r => r.feedback![0].correct && !r.pass).length,
    exhausted:compared.filter(r => r.feedback!.some(s => s.state === "exhausted")).length,
    extraCostMicros:compared.reduce((sum,r) => r.feedback!.slice(1).reduce((n,s) => n+s.costMicros,sum),0),
    rounds:Array.from({length:n}, (_,index)=>{
      const cells = compared.flatMap(r => r.feedback?.[index] ?? []);
      const graded = cells.filter(s=>s.correct !== undefined);
      const accepted = graded.filter(s => s.state === "accepted");
      return {round:index+1, started:cells.filter(s=>s.attempts>0).length,
        graded:graded.length, correct:graded.filter(s=>s.correct).length,
        accepted:accepted.length, wrongAccepted:accepted.filter(s=>!s.correct).length,
        revised:graded.filter(s=>s.state === "revise").length,
        goodRevised:graded.filter(s=>s.state === "revise" && s.correct).length,
        correctHeld:graded.filter(s=>s.state === "exhausted" && s.correct).length,
        costMicros:cells.reduce((sum,s)=>sum+s.costMicros,0)};
    })
  };
}
