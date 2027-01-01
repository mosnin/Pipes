import { countAfter } from "./counter";
import { fail } from "./format";
import type { Action, Clause, Network } from "./protocol";
import type { Graph } from "./states";

const label = (s: string) => s.replace(/[^\p{L}\p{N} _./-]/gu, " ").slice(0, 95).trim() || "Event";
export function stateDiagram(g: Graph) {
  if (g.nodes.length > 100 || g.edges.length > 350) fail("Use an individual machine for a smaller diagram.");
  const lines = ["stateDiagram-v2", "  direction LR", "  [*] --> S0"];
  for (const [i, node] of g.nodes.entries()) {
    const name = g.network.regions.map((r) => label(r.states[node.state[r.index]].name)).join(" / ");
    lines.push('  state "' + i + "  " + name.slice(0, 200) + '" as S' + i);
    if (node.terminal) lines.push("  S" + i + " --> [*]");
    for (const e of node.out) lines.push("  S" + i + " --> S" + e.to + " : " + label(g.network.actions[e.action].name));
  }
  if (g.limit) lines.push("  note right of S0", "    Partial search", "  end note");
  return lines.join("\n");
}

export function machineDiagram(n: Network, index: number) {
  const r = n.regions[index] ?? fail("Select a state machine.");
  const lines = ["stateDiagram-v2", "  [*] --> S" + r.initial];
  for (const [i, state] of r.states.entries()) {
    lines.push('  state "' + label(state.name) + '" as S' + i);
    if (state.terminal) lines.push("  S" + i + " --> [*]");
  }
  if (r.counter) {
    const c=r.counter;
    for(let i=0;i<c.values;i++) lines.push("  S"+i+" --> S"+countAfter(c,i)+" : "+label([...c.events].join(" or ")));
  }
  if (r.rotation) {
    const k=r.rotation.goals.length;
    lines.push("  note right of S"+k,"    All conditions together also complete a round.","    The next local event starts another.","    A terminal needs every condition.","  end note");
    for(const [i,goal] of r.rotation.goals.entries())
      lines.push("  S"+i+" --> S"+(i+1)+" : "+label(goal.id));
    lines.push("  S"+k+" --> S0 : waiting for first", "  S"+k+" --> S1 : first met");
  }
  for (const action of n.actions) for (const move of action.moves) if (move.region === index) {
    for (const [from, edge] of move.edges) lines.push("  S" + from + " --> S" + edge.to + " : " + label(action.name));
  }
  return lines.join("\n");
}

const all = (terms: string[]) => terms.length ? "(" + terms.join(" /\\ ") + ")" : "TRUE";
const any = (terms: string[]) => terms.length ? "(" + terms.join(" \\/ ") + ")" : "FALSE";
const test = (c: Clause) => all(c.map((p) => "m[" + (p.region+1) + "]" + (p.not ? " # " : " = ") + p.state));

/** A separate executable specification of the transition relation.
 * Emit numeric ordinals, validated identifiers in comments and fixed TLA+
 * syntax. No model text, user functions or externally supplied code. */
export function tla(n: Network) {
  const lines = [
    "---- MODULE FabricSystem ----", "EXTENDS Naturals", "VARIABLES m, tick", "vars == <<m, tick>>", "",
    "\\* Machine positions start at 1. State ordinals start at 0.",
    ...n.regions.map((r, i) => "\\* " + (i+1) + " " + (r.path || "(root)") + "  " + r.states.map((s, j) => j + "=" + s.id).join(" ")),
    "Init == m = <<" + Array.from(n.initial).join(", ") + ">> /\\ tick = FALSE", ""
  ];
  const terms = n.regions.map((r, i) => (r.rotation || r.counter) ? "TRUE" : any(r.states.flatMap((s, j) => s.terminal ? ["m[" + (i+1) + "] = " + j] : [])));
  lines.push("Terminal == " + all(terms), "");
  // Use a LET-bound post-action vector. All trackers read only physical
  // positions, so sibling and ancestor updates commute.
  for(const region of n.regions) {
    const r=region.rotation;
    if(!r) continue;
    const done=r.goals.length;
    const hits=r.goals.map(g=>test(g.when).replaceAll("m[","v["));
    const end=all(r.machines.map(m=>any(m.states.flatMap((s,j)=>s.terminal ? ["v["+(m.index+1)+"] = "+j] : []))));
    const step=hits.map((c,i)=>"due = "+i+" -> (IF "+c+" THEN "+(i+1)+" ELSE "+i+")");
    lines.push("Round"+r.index+"(old, v) ==",
      "  LET due == IF old = "+done+" THEN 0 ELSE old",
      "  IN IF "+all(hits)+" THEN "+done,
      "     ELSE IF "+end+" THEN 0",
      "     ELSE CASE "+step.join(" [] "),"");
  }
  function action(a: Action, i: number) {
    const valid: string[] = [test(a.when), ...a.blocks.map((b) => "~" + test(b))];
    const changes: string[] = [];
    for (const p of a.moves) {
      const ix = p.region + 1;
      const branches = [...p.edges];
      valid.push(any(branches.map(([from, arc]) => all(["m[" + ix + "] = " + from, test(arc.when)]))));
      const assign = branches.length === 1 ? String(branches[0][1].to) : "(CASE " +
        branches.map(([from, arc]) => "@ = " + from + " -> " + arc.to).join(" [] ") + " [] OTHER -> @)";
      changes.push("![" + ix + "] = " + assign);
    }
    for(const c of a.counters ?? []) {
      const last=c.values-1;
      changes.push("!["+(c.index+1)+"] = IF @ = "+last+" THEN "+(c.mode==="wrap" ? 0 : last)+" ELSE @ + 1");
    }
    const updated="[m EXCEPT " + changes.join(", ") + "]";
    const assignment=a.rotations?.length ? "LET plant == "+updated+" IN [plant EXCEPT "+
      a.rotations.map(r=>"!["+(r.index+1)+"] = Round"+r.index+"(m["+(r.index+1)+"], plant)").join(", ")+"]" : updated;
    const id = "E" + i;
    lines.push("\\* " + a.id, id + " ==", "  /\\ " + all(valid),
      "  /\\ m' = " + assignment,
      "  /\\ tick' = IF m' = m THEN ~tick ELSE FALSE", "");
    return id;
  }
  const names = n.actions.map(action);
  // Explicit self-loops flip a bit, so even a one-state livelock is a
  // real step. Progress means some move, never fairness of a specific
  // event. This excludes pure stuttering while an event is enabled.
  lines.push("Move == " + any(names), "Next == Move \\/ (Terminal /\\ UNCHANGED vars)",
    "Spec == Init /\\ [][Next]_vars /\\ WF_vars(Move)", "");
  const safety: string[] = [];
  for (const [i,r] of n.rules.entries()) if (r.kind === "forbid") {
    lines.push("\\* " + r.id, "Safe" + i + " == ~" + test(r.when));
    safety.push("INVARIANT Safe" + i);
  }
  const progress: string[] = [];
  for (const [i,r] of n.rules.entries()) if (r.kind === "eventually" || r.kind === "recur") {
    const end = "<>(" + test(r.when) + ")";
    const predicate = r.kind === "recur" ? "[]" + end : r.after ? "[](" + test(r.after) + " => " + end + ")" : end;
    lines.push("\\* " + r.id, "Progress" + i + " == " + predicate);
    progress.push("PROPERTY Progress" + i);
  }
  lines.push("", "====", "");
  const config = ["INIT Init", "NEXT Next", ...safety, ""].join("\n");
  const temporal = ["SPECIFICATION Spec", ...progress, ""].join("\n");
  return { module: lines.join("\n"), config, temporal: progress.length ? temporal : undefined };
}
