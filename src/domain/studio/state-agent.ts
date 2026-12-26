import { z } from "zod";
import { address, fail } from "./format";
import { explore, propose, SEARCH, trace, transitions, witness, type Exploration, type Step } from "./states";
import { page, windowArgs } from "./agent";
import type { Assembly } from "./assemble";

export const query = {
  view: z.enum(["summary","trace","state","events","unseen","deadlocks","interlock"]).optional(),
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

export function stateInspection(a:Assembly, options:z.infer<z.ZodObject<typeof query>>) {
  const { view="summary",rule,state,events,maxStates,offset,limit } = options;
  const n = a.network ?? fail("This version has no state machines. Use the check-system-states skill to add one.");
  const g = explore(a,maxStates);
  const take = <T>(data:T[]) => page(data,offset,limit);
  const info = stats(g);
  if (view==="summary") {
    const priority = { fail:0, unknown:1, inactive:2, pass:3 };
    return { ...info, ...take([...g.findings].sort((x,y) => priority[x.verdict]-priority[y.verdict]).map((f) => ({
      id:f.rule.id,kind:f.rule.kind,result:f.verdict,witness:f.witness,repeats:f.repeats,reason:f.reason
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
