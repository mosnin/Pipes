import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { example, blank } from "@/domain/studio/examples";
import { editDefinition, type Edit } from "@/domain/studio/editing";
import { extract, nest } from "@/domain/studio/composition";
import { explore, propose, interlock, trace, transitions, values, witness } from "@/domain/studio/states";
import { machineDiagram, stateDiagram, tla } from "@/domain/studio/state-export";

type Machine = NonNullable<Extract<Edit, {op: "protocol"}>["value"]>;
const system = (value: Machine) => {
  const a = assemble(blank("Machine"));
  return assemble(editDefinition(a, "", [{ op: "protocol", value }]));
};
const small: Machine = {
  states: [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "end", name: "End", terminal: true }],
  initial: "a", transitions: [{ from: "a", on: "move", to: "b" }, { from: "b", on: "move", to: "end" }]
};
const danger = { id: "bad", name: "Never at B", kind: "forbid" as const, when: [{ state: "b" }] };

describe("Product of concurrent machines", () => {
  it("finds the shortest unsafe restart and independently rechecks the guard", () => {
    const a = assemble(example("drive"));
    const g = explore(a);
    expect([g.nodes.length, g.edges.length, g.network.possible, g.ok, g.complete]).toEqual([6, 10, "12", false, true]);
    expect(g.findings.map((r) => r.verdict)).toEqual(["fail","pass","pass","fail"]);
    const route = witness(g, g.findings[0]);
    expect(route.map((s) => g.network.actions[s.action].id)).toEqual(["power.charge","start","trip","power.charge","start"]);
    expect(transitions(g, route[2])).toEqual([
      { path:"cooling.pack", from:"cool", to:"hot" },
      { path:"control", from:"enabled", to:"idle" },
      { path:"power", from:"live", to:"open" }
    ]);
    expect(values(g, route[2].to)).toEqual({ "cooling.pack":"hot", power:"open", control:"idle" });
    const { plan, next, book } = propose(a, g);
    expect(plan.cut).toBe(1);
    expect(plan.blocks).toEqual([{ event:"start", when:[{ path:"cooling.pack", state:"hot" }] }]);
    expect(a.root.definition.protocol!.blocks).toEqual([]);
    expect(next?.ok).toBe(true);
    expect(next?.nodes.length).toBe(5);
    expect(next?.edges.length).toBe(7);
    expect(() => propose(assemble(book), g)).toThrow(/current version/);
  });

  it("keeps repeated reviews independent until a joint update and produces a repeatable starvation trace", () => {
    const a = assemble(example("research"));
    const g = explore(a);
    expect(g.network.regions.map((r) => r.path)).toEqual(["methods","data"]);
    expect(g.nodes.length).toBe(10);
    expect(g.edges.length).toBe(19);
    expect(g.terminals).toEqual([9]);
    expect(g.deadlocks).toEqual([]);
    expect(g.findings.map((f) => f.verdict)).toEqual(["pass","pass","fail"]);
    const f = g.findings[2], events = witness(g, f);
    expect(f.repeats).toBeDefined();
    expect(events.at(-1)!.to).toBe(f.repeats);
    expect(events.map((e) => e.from)).toContain(f.repeats);
    expect(values(g, 1)).toEqual({ methods:"active", data:"new" });
    expect(transitions(g, trace(g, 9).at(-1)!)).toHaveLength(2);
    expect(propose(a, g).plan.blocks).toEqual([]);
    const review = extract(a, "methods");
    expect(explore(assemble(review)).network.actions.map((a) => a.id)).toContain("record");
    const b = assemble(nest(a, "", review, "ethics").book);
    expect(explore(b).nodes.length).toBe(40);
    expect(explore(b).network.actions.map((a) => a.id)).toContain("ethics.record");
  });

  it("checks all guards against the before state, including the child's own guard", () => {
    const parent = system(small), child = system({ ...small, transitions: [
      { from:"a", on:"child", to:"b", when:[{ state:"a" }] },
      { from:"b", on:"child", to:"end", when:[{ state:"end", not:true }] }
    ] });
    const a = assemble(nest(parent, "", child.book, "child").book);
    const root = { ...small,
      transitions: [{ from:"a", on:"move", to:"b", when:[{path:"child", state:"a"}] }, { from:"b", on:"move", to:"end" }],
      sync: [{ id:"both", name:"Move together", members:["move","child.child"], when:[{state:"end", not:true}] }]
    };
    const g = explore(assemble(editDefinition(a, "", [{op:"protocol",value:root}])));
    expect(g.nodes).toHaveLength(3);
    expect(values(g, 2)).toEqual({ "":"end",child:"end" });
    expect(g.network.actions.map((v) => v.id)).toEqual(["both"]);
    expect(g.ok).toBe(true);
  });

  it("does not report a truncated search, a deadlock or a vacuous trigger as all clear", () => {
    const a = system({ ...small, rules: [
      danger, { ...danger, id:"ready", kind:"reach" }, { ...danger, id:"goal", kind:"recover" },
      { ...danger, id:"later", kind:"eventually", after:[{ state:"a" }, { state:"b" }] }
    ] });
    const partial = explore(a, 2);
    expect(partial.complete).toBe(false);
    expect(partial.deadlocks).toHaveLength(0);
    expect(partial.findings.map((r) => r.verdict)).toEqual(["fail","pass","unknown","unknown"]);
    expect(interlock(partial).feasible).toBe(false);
    const complete = explore(a);
    expect(complete.findings.map((f) => f.verdict)).toEqual(["fail","pass","fail","inactive"]);
    expect(complete.findings[2].witness).toBe(2);
    const stuck = explore(system({ ...small, transitions:[], rules:[{ ...danger,kind:"eventually" }] }));
    expect(stuck.findings[0]).toMatchObject({ verdict:"fail", witness:0, continuation:[] });
    expect(stuck.deadlocks).toEqual([0]);
    expect(stuck.ok).toBe(false);
    expect(stuck.unseen.map((u) => u.state)).toEqual(["b","end"]);
    expect(() => explore(a, 0)).toThrow(/reachable/);
  });

  it("distinguishes a forced external action from a preventable upstream choice", () => {
    const rules: Machine["rules"] = [{...danger,when:[{state:"end"}]}];
    const actions = [{ from:"a", on:"avoid", to:"a" }, { from:"b", on:"break", to:"end", external:true }];
    for (const external of [true,false]) {
      const a = system({ ...small, transitions:[...actions, { from:"a", on:"enter", to:"b", external }], rules });
      const g = explore(a);
      const { plan, next } = propose(a, g);
      expect(plan.feasible).toBe(!external);
      if (external) expect(plan.winning).toBe(0);
      else {
        expect(plan.blocks).toEqual([{event:"enter",when:[{path:"",state:"a"}]}]);
        expect(next?.nodes).toHaveLength(1);
        expect(next?.ok).toBe(true);
      }
    }
  });

  it("rejects ambiguous choices, invalid references, terminal exits and blocked external events", () => {
    const move = small.transitions![0];
    expect(() => system({ ...small, transitions:[move,move] })).toThrow(/destinations/);
    expect(() => system({ ...small, transitions:[move,{ ...move,from:"b",external:true }] })).toThrow(/control policy/);
    expect(() => system({ ...small, transitions:[{ ...move,from:"end" }] })).toThrow(/terminal/);
    expect(() => system({ ...small, sync:[{ id:"both", name:"Both", members:["other.move"] }] })).toThrow(/synchronize/);
    expect(() => system({ ...small, rules:[{ ...danger, when:[{path:"other", state:"a"}] }] })).toThrow(/machine/);
    expect(() => system({ ...small, transitions:[{...move,external:true}], blocks:[{event:"move",when:[{state:"a"}]}] })).toThrow(/external/);
    expect(() => system({ ...small, sync:[{ id:"twice", name:"Twice", members:["move","move"] }] })).toThrow(/more than once/);
    expect(() => system({ ...small, rules:[{...danger,after:[{state:"a"}]}] })).toThrow(/response/);
  });

  it("exports only the checked relation in TLA+ and escapes diagram labels", () => {
    const name = 'Test"\n%%{init: {}}%%\nclick ALERT()';
    const g = explore(system({ ...small, states:[{id:"a",name}, ...small.states!.slice(1)],
      rules:[danger, { ...danger,id:"eventual",kind:"eventually" }] }));
    for (const out of [stateDiagram(g), machineDiagram(g.network,0)]) {
      expect(out).toContain("stateDiagram-v2");
      expect(out).not.toContain("%%{");
      expect(out).not.toContain("\nclick");
    }
    const spec = tla(g.network);
    expect(spec.module).not.toContain("ALERT");
    expect(spec.module).toContain("CASE @ = 0");
    expect(spec.config).toContain("INVARIANT Safe0");
    expect(spec.temporal).toContain("PROPERTY Progress1");
  });
});

// Enumerate all ternary relations on six candidate edges. Compare the
// supervisor with brute-force enumeration of *every control policy*.
// This oracle does not compute a backward attractor or use Fabric1 edges.
it("retains the union of all safe policies on 729 small controller designs", () => {
  let feasible = 0, changes = 0;
  const states = ["ready","busy","fault"].map((id) => ({ id,name:id }));
  for (let code=0;code<729;code++) {
    const kind = Array.from({ length:6 },(_,i) => Math.floor(code/3**i)%3);
    let winning = false;
    const union = new Set<string>();
    for (let mask=0;mask<64;mask++) {
      const seen = new Set([0]), used:string[]=[];
      let valid = true;
      for (const state of seen) {
        if (state===2) { valid=false; break; }
        let exit = false;
        for (let dest=0;dest<3;dest++) {
          const i = state*3+dest;
          if (kind[i] === 2 || kind[i] === 1 && (mask & (1<<i))) {
            exit=true;
            used.push("e"+i);
            seen.add(dest);
          }
        }
        if (!exit) { valid=false; break; }
      }
      if (valid) { winning=true; for (const event of used) union.add(event); }
    }
    const a = system({states,initial:"ready",
      rules:[{...danger,when:[{state:"fault"}]}],
      transitions:kind.flatMap((k,i) => k ? [{
        from:states[Math.floor(i/3)].id, on:"e"+i, to:states[i%3].id, external:k===2
      }] : [])
    });
    const before=explore(a);
    const {plan,next}=propose(a,before);
    expect(plan.feasible,"relation "+code).toBe(winning);
    if (!winning) continue;
    feasible++;
    if (next) changes++;
    const after = next ?? before;
    expect(after.ok,"verified "+code).toBe(true);
    expect(new Set(after.edges.map((e)=>after.network.actions[e.action].id)),"events "+code).toEqual(union);
  }
  expect(feasible).toBeGreaterThan(100);
  expect(changes).toBeGreaterThan(100);
},30000);
