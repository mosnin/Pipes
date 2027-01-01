import { type Ast, parse, print, inferUnit } from "@/domain/dynamics/expr";
import { parseUnit } from "@/domain/dynamics/units";
import type { Assembly, Scope } from "../assemble";
import { fail, join } from "../format";
import type { Scale } from "./scale";

const op = (a: Ast, operator: "*" | "/", b: Ast): Ast => ({ t: "bin", a, op: operator, b });
const num = (v: number): Ast => ({ t: "num", v });

// Keep the values and dimensions seen by every original expression. A time
// read on the adapter's clock is converted to the source clock. A time given
// to a built-in gate goes in the opposite direction. Bare numeric times do
// not carry dimensions in the expression language.
export function equations(a: Assembly, scope: Scope, s: Scale, clock: string) {
  const { source, target } = s.equality;
  const numeric = op(num(source), "/", num(target));
  const helper: Ast = { t: "var", name: clock };
  const changes = { reads: 0, gates: 0, initial: false };
  function unit(name: string) {
    const [id, port] = name.split(".");
    const binds = port && scope.children.get(id)?.ports.find(p => p.id === port)?.binds;
    const part = a.variables.get(join(scope.path, binds ? join(id, binds) : id))?.part;
    return part && "unit" in part && part.unit ? parseUnit(part.unit) : null;
  }
  function factor(expr: Ast) {
    const dim = inferUnit(expr, unit, parseUnit(s.from)!, []);
    return "u" in dim ? helper : numeric;
  }
  function walk(n: Ast): Ast {
    if (n.t === "var" && (n.name === "time" || n.name === "dt")) {
      changes.reads++;
      return op(n, "*", helper);
    }
    if (n.t === "neg") return { ...n, a: walk(n.a) };
    if (n.t === "bin") return { ...n, a: walk(n.a), b: walk(n.b) };
    if (n.t !== "call") return n;
    if (n.fn === "random") fail("Freeze random inputs in the source before changing clocks. A new installation changes their stream.");
    const args = n.args.map(walk);
    if (n.fn === "ramp") {
      changes.gates++;
      args[0] = op(args[0], "*", factor(n.args[0]));
      for (let i = 1; i < args.length; ++i) args[i] = op(args[i], "/", numeric);
    } else if (n.fn === "pulse") {
      changes.gates++;
      for (let i = 0; i < 2; ++i) args[i] = op(args[i], "/", numeric);
    } else if (n.fn === "step") {
      changes.gates++;
      args[1] = op(args[1], "/", factor(n.args[1]));
    }
    return { ...n, args };
  }
  function convert(text: string, initial = false) {
    const { reads, gates } = changes;
    const rewritten = walk(parse(text));
    if (reads === changes.reads && gates === changes.gates) return text;
    if (initial) changes.initial = true;
    const result = print(rewritten);
    if (result.length > 2000) fail("Split a long clock expression into named signals before converting it.");
    return result;
  }
  return { changes, convert, multiplier: print(numeric) };
}
