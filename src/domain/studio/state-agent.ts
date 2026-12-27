import { z } from "zod";
import { compareRequirements, decision, progressBounds, progressTrial, proposeProgress } from "./progress-review";
import { addedCounters } from "./counter";
import { compareCounters } from "./compare-counters";
import { memoryPlan } from "./memory-plan";
import { ScheduleConflict, requiredScenarios } from "./requirements";
import { dueAt, serviceBounds, serviceTrace, trackCycle, trackEvent, tracker } from "./service-cycle";
import { progressTrace } from "./progress";
import { address, cycleGoals, eventCounter, fail, identifier } from "./format";
import { explore, propose, SEARCH, trace, transitions, witness, type Exploration, type Step } from "./states";
import { page, windowArgs } from "./agent";
import type { Assembly } from "./assemble";

export const query = {
  view: z.enum(["summary","trace","state","events","unseen","deadlocks","interlock","progress","progress_trace","progress_events","progress_states","progress_controls","progress_goals","progress_requirements","progress_memory"]).optional(),
  required:requiredScenarios.optional(), counter:eventCounter.optional(), cycle:cycleGoals.optional(), recipient:address.optional(),
  preference:z.enum(["preserve","direct"]).optional(), exercise:identifier.optional(),
  rule: address.optional(), state:z.number().int().min(0).max(SEARCH.nodes-1).optional(),
  events:z.array(address).max(512).optional(), maxStates:z.number().int().min(1).max(SEARCH.nodes).optional(),
  ...windowArgs
};

export function stats(g:Exploration) {
  const n = g.network;
  return {
    ok:g.ok, complete:g.complete, limit:g.limit, machines:n.regions.length, possible:n.possible,
    states:g.nodes.length, transitions:g.edges.length, deadlocks:g.deadlocks.length,
    terminals:g.terminals.length, unseen:g.unseen.length, firstDeadlock:g.deadlocks[0],
    rules:g.findings.length, passed:g.findings.filter((f) => f.verdict === "pass").length
  };
}

function inspectProgress(a:Assembly,g:Exploration,options:z.infer<z.ZodObject<typeof query>>,source:Assembly) {
  const {rule,view,state,preference,exercise,offset,limit,recipient}=options;
  if(!rule) fail("Supply a positive rule ID from the state summary or a service cycle.");
  if(options.events || state!==undefined && view!=="progress_trace" && view!=="progress_events")
    fail("Use a state only with progress_trace or progress_events. No replay input is needed.");
  if(exercise && view!=="progress" && view!=="progress_memory") fail("Use exercise with progress or progress_memory.");
  const rotation=tracker(g,rule);
  if(view==="progress_goals" && !rotation) fail("Select a service cycle.");
  if(recipient && (view!=="progress_trace" || !rotation?.goals.some(goal=>goal.id===recipient)))
    fail("Use a member of the selected cycle with progress_trace.");
  if((view==="progress_requirements" || view==="progress_memory") && !options.required) fail("Choose one or more required scenarios.");
  const originalSource=options.cycle || options.counter ? source : undefined;
  let proposal;
  try { proposal=proposeProgress(a,g,rule,preference,originalSource,options.required); }
  catch(error) {
    if(!(error instanceof ScheduleConflict)) throw error;
    return {status:"inconsistent",rule,canApply:false,reason:error.message,current:error.current,prior:error.prior};
  }
  const {review,contract,requests}=proposal;
  const common={status:review.status,rule,preference:preference ?? "preserve",reason:review.reason,
    ...(options.counter ? {counter:options.counter} : {}),
    ...(contract ? {required:contract.ids,met:contract.ok} : {})};
  if(review.status==="unknown") return {...common,limit:g.limit,passes:review.passes,work:review.work};
  const {game:p}=review;
  const take=<T>(rows:T[])=>page(rows,offset,limit);
  if(view==="progress_memory" && requests) {
    const counters=addedCounters(source,g.network);
    const plan=memoryPlan(g,rule,requests,counters.map(c=>c.index));
    if(!plan) return {...common,repeated:false};
    return {...common,repeated:true,scenario:plan.scenario,minimum:plan.minimum,
      designs:!offset ? compareCounters(source,plan,{rule,required:requests.ids,cycle:options.cycle,exercise,preference}) : undefined,
      order:counters.length>1 ? counters.map(c=>c.owner) : undefined,
      ...take(plan.visits.map(v=>{
        const values=counters.map(c=>g.nodes[v.state].state[c.index]);
        return {...v,value:values.length>1 ? values : values[0]};
      }))};
  }
  const original=state ?? 0;
  const node=g.nodes[original] ?? fail("State is outside the original search.");
  if(view==="progress_requirements" && requests && contract) {
    const before=compareRequirements(a,g,review,requests.ids,originalSource);
    const rows=take(requests.rows);
    const tests=before.runs?.map(run=>[run.summary.id,run.summary.ok,run.missed.length]);
    return {...common,before:{status:before.status,bounds:before.bounds,reason:before.reason,tests},
      bounds:progressBounds(review),keep:contract.keep,cut:contract.cut,
      columns:["scenario","command","time","state","event","decision","next","expect","missedBefore"],
      ...rows,items:rows.items.map(r=>[r.scenario,r.command,r.time,r.state,r.event,r.decision,r.to,r.expect,
        before.runs?.find(run=>run.summary.id===r.scenario)?.missed.includes(r.command) ?? null])};
  }
  if(view==="progress_goals" && rotation) {
    const bounds="projection" in review ? serviceBounds(g,review,rotation) : undefined;
    return {...common,...take(rotation.goals.map((r,i)=>({turn:i+1,rule:r.id,...bounds?.[i]})))};
  }
  if(view==="progress_trace") {
    if(recipient && !("projection" in review)) fail("No verified service path is available.");
    const path=recipient && rotation && "projection" in review ?
      serviceTrace(g,review,rotation,recipient,state) : progressTrace(g,p,original);
    const steps=take(path.moves);
    return {...common,start:path.start,recipient,end:path.end,stop:path.stop,loopStep:path.repeats,
      ...steps,items:steps.items.map(e=>[e.from,g.network.actions[e.action].id,e.to,g.network.actions[e.action].external])};
  }
  if(view==="progress_events") {
    const steps=take(node.out);
    return {...common,...(rotation && dueAt(rotation,node.state)),state:original,rank:p.rank[original],removed:p.removed[original],terminal:node.terminal,
      ...steps,items:steps.items.map(e=>({
        event:g.network.actions[e.action].id,to:e.to,external:g.network.actions[e.action].external,
        decision:decision(g,p,e),rank:p.rank[e.to],removed:p.removed[e.to]
      }))};
  }
  if(view==="progress_states") {
    const rows=take(g.nodes);
    return {...common,...rows,items:rows.items.map((s,j)=>{
      const i=j+(offset ?? 0);
      return {state:i,...(rotation && dueAt(rotation,s.state)),rank:p.rank[i],removed:p.removed[i],target:!!p.target[i],unsafe:!!p.hazard[i],terminal:s.terminal,
        reachable:"projection" in review ? review.projection.reachable.has(i) : undefined};
    })};
  }
  if(view==="progress_controls") return {...common,...take("blocks" in review ? review.blocks : [])};
  const scenario=exercise ? progressTrial(source,review,exercise) : undefined;
  const after="next" in review ? review.next : undefined;
  return {...common,contract,goals:rotation?.goals.length,sourceStates:g.nodes.length,winning:p.winning,passes:p.passes,
    detoursComplete:p.detours?.complete,bounds:progressBounds(review),scenario,
    checkpoint:"checkpoint" in review ? review.checkpoint : undefined,
    canApply:review.status==="ready" && (!scenario || !!scenario.after?.ok),
    ...(after ? {passed:after.findings.filter(f=>f.verdict==="pass").length,
      ...take(after.findings.filter(f=>f.verdict!=="pass").map(f=>[f.rule.id,f.verdict,f.witness]))} : {})};
}

export function stateInspection(source:Assembly, options:z.infer<z.ZodObject<typeof query>>) {
  const { view="summary",rule,state,events,maxStates,offset,limit,cycle } = options;
  if(cycle && rule && view.startsWith("progress")) fail("Use a rule or a service cycle, not both.");
  if(view==="interlock" && cycle) fail("Choose a progress view to control a service cycle.");
  const staged=cycle ? trackCycle(source,cycle) : undefined;
  if(options.counter && !view.startsWith("progress")) fail("Choose a progress view to add a counter.");
  const ordered=staged?.a ?? source;
  const a=options.counter ? trackEvent(ordered,options.counter) : ordered;
  const n = a.network ?? fail("This version has no state machines. Use the check-system-states skill to add one.");
  const g = explore(a,maxStates);
  const take = <T>(data:T[]) => page(data,offset,limit);
  if(view.startsWith("progress")) return inspectProgress(a,g,{...options,rule:staged?.id ?? rule},source);
  if(options.preference || options.exercise || options.recipient || options.required) fail("Choose a progress view for progress options.");
  const info = stats(g);
  if (view==="summary") {
    const priority = { fail:0, unknown:1, inactive:2, pass:3 };
    return { ...info, ...take([...g.findings].sort((x,y) => priority[x.verdict]-priority[y.verdict]).map((f) => ({
      id:f.rule.id,kind:f.rule.kind,derived:f.rule.derived,result:f.verdict,witness:f.witness,repeats:f.repeats,reason:f.reason
    }))) };
  }
  if (view==="unseen") return { complete:!g.limit,...take(g.unseen) };
  if (view==="deadlocks") return { complete:!g.limit,...take(g.deadlocks) };
  if (view==="interlock") {
    const {plan,next} = propose(a,g);
    return { ...info,feasible:plan.feasible,reason:plan.reason,cut:plan.cut,
      after:next ? stats(next) : undefined,...take(plan.blocks) };
  }
  if (rule && (state !== undefined || events)) fail("Choose either a rule or a trace starting point.");
  const target = rule ? g.findings.find((f) => f.rule.id === rule) ?? fail("Unknown rule ID.") : undefined;
  if (target && target.witness === undefined) return {
    id:target.rule.id, result:target.verdict, reason:target.reason || "No concrete witness for this verdict."
  };
  let at = state ?? 0;
  if (!g.nodes[at]) fail("This state is outside the search.");
  let path: Step[] = [];
  if (target) {
    path = witness(g,target);
    at = path.at(-1)?.to ?? 0;
  } else if (events) {
    for (const event of events) {
      const move = g.nodes[at].out.find((s) => n.actions[s.action].id === event);
      if (!move) fail("Event " + event + " at step " + (path.length+1) + (g.nodes[at].complete ? " is not enabled" : " is outside the partial search") + " at S" + at + ".");
      at = move.to;
      path.push(move);
    }
  } else path = trace(g,at);
  const node = g.nodes[at];
  const focus = { state:at, eventsComplete:node.complete, terminal:node.terminal, deadlock:g.deadlocks.includes(at) };
  if (view==="trace") {
    const steps = take(path);
    return { ...focus,rule, result:target?.verdict, repeats:target?.repeats,...steps,
      items:steps.items.map((edge) => [edge.from,n.actions[edge.action].id,edge.to]) };
  }
  if (view==="state") return { ...focus, ...take(n.regions.map((r) => [r.path,r.states[node.state[r.index]].id])) };
  const steps = take(node.out);
  return { ...focus,...steps, items:steps.items.map((s) => ({
    id:n.actions[s.action].id, to:s.to, external:n.actions[s.action].external,
    moves:transitions(g,s).map((m) => [m.path,m.from,m.to])
  })) };
}
