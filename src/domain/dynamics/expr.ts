import { DIMENSIONLESS, formatUnit, multiply, raise, sameUnit, type Unit } from "./units";

/**
 * The equation language. Closed on purpose: numbers, variable names, + - * / ^,
 * comparisons, parentheses and the functions in FUNCTIONS. No property access,
 * no strings, no calls outside the list, so an equation an agent writes can
 * never do more than arithmetic over the model's own variables.
 */

export type Ast =
  | { t: "num"; v: number }
  | { t: "var"; name: string }
  | { t: "neg"; a: Ast }
  | { t: "bin"; op: "+" | "-" | "*" | "/" | "^" | "<" | ">" | "<=" | ">=" | "==" | "!="; a: Ast; b: Ast }
  | { t: "call"; fn: string; args: Ast[] };

/** Function name to [min args, max args]. */
export const FUNCTIONS: Record<string, [number, number]> = {
  min: [2, 8],
  max: [2, 8],
  abs: [1, 1],
  exp: [1, 1],
  ln: [1, 1],
  sqrt: [1, 1],
  sin: [1, 1],
  cos: [1, 1],
  floor: [1, 1],
  if: [3, 3],
  and: [2, 2],
  or: [2, 2],
  not: [1, 1],
  step: [2, 2],
  pulse: [2, 2],
  ramp: [2, 3],
  random: [2, 2],
  safediv: [2, 3]
};

/** Names an equation may use that are not nodes. */
export const BUILTINS = new Set(["time", "dt", "pi"]);

export class ExpressionError extends Error {}

type Token = { k: "num"; v: number } | { k: "id"; v: string } | { k: "op"; v: string };

const ID = /[A-Za-z_][A-Za-z0-9_.]*/y;
const NUM = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    NUM.lastIndex = i;
    const n = NUM.exec(source);
    if (n && /[\d.]/.test(c)) {
      tokens.push({ k: "num", v: Number(n[0]) });
      i += n[0].length;
      continue;
    }
    ID.lastIndex = i;
    const id = ID.exec(source);
    if (id) {
      tokens.push({ k: "id", v: id[0] });
      i += id[0].length;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (["<=", ">=", "==", "!="].includes(two)) {
      tokens.push({ k: "op", v: two });
      i += 2;
      continue;
    }
    if ("+-*/^(),<>".includes(c)) {
      tokens.push({ k: "op", v: c });
      i++;
      continue;
    }
    throw new ExpressionError(`Unexpected "${c}".`);
  }
  return tokens;
}

export function parse(source: string): Ast {
  const text = String(source ?? "");
  if (!text.trim()) throw new ExpressionError("The equation is empty.");
  if (text.length > 2000) throw new ExpressionError("The equation is too long.");
  const tokens = tokenize(text);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (v: string) => peek()?.k === "op" && peek()!.v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new ExpressionError(`Expected "${v}".`);
    pos++;
  };
  let depth = 0;

  function comparison(): Ast {
    let a = additive();
    while (peek()?.k === "op" && ["<", ">", "<=", ">=", "==", "!="].includes(String(peek()!.v))) {
      const op = tokens[pos++].v as "<";
      a = { t: "bin", op, a, b: additive() };
    }
    return a;
  }
  function additive(): Ast {
    let a = multiplicative();
    while (isOp("+") || isOp("-")) {
      const op = tokens[pos++].v as "+" | "-";
      a = { t: "bin", op, a, b: multiplicative() };
    }
    return a;
  }
  function multiplicative(): Ast {
    let a = unary();
    while (isOp("*") || isOp("/")) {
      const op = tokens[pos++].v as "*" | "/";
      a = { t: "bin", op, a, b: unary() };
    }
    return a;
  }
  function unary(): Ast {
    if (isOp("-")) {
      pos++;
      return { t: "neg", a: unary() };
    }
    if (isOp("+")) {
      pos++;
      return unary();
    }
    return power();
  }
  function power(): Ast {
    const base = primary();
    if (isOp("^")) {
      pos++;
      return { t: "bin", op: "^", a: base, b: unary() };
    }
    return base;
  }
  function primary(): Ast {
    if (++depth > 64) throw new ExpressionError("The equation is nested too deeply.");
    try {
      const tok = tokens[pos++];
      if (!tok) throw new ExpressionError("The equation ends too early.");
      if (tok.k === "num") return { t: "num", v: tok.v };
      if (tok.k === "id") {
        if (isOp("(")) {
          const fn = tok.v.toLowerCase();
          const arity = FUNCTIONS[fn];
          if (!arity) throw new ExpressionError(`Unknown function "${tok.v}".`);
          pos++;
          const args: Ast[] = [];
          if (!isOp(")")) {
            args.push(comparison());
            while (isOp(",")) {
              pos++;
              args.push(comparison());
            }
          }
          expect(")");
          if (args.length < arity[0] || args.length > arity[1]) throw new ExpressionError(`${fn} takes ${arity[0] === arity[1] ? arity[0] : `${arity[0]} to ${arity[1]}`} arguments.`);
          return { t: "call", fn, args };
        }
        return { t: "var", name: tok.v };
      }
      if (tok.v === "(") {
        const inner = comparison();
        expect(")");
        return inner;
      }
      throw new ExpressionError(`Unexpected "${tok.v}".`);
    } finally {
      depth--;
    }
  }

  const ast = comparison();
  if (pos < tokens.length) throw new ExpressionError(`Unexpected "${(tokens[pos] as Token).v}".`);
  return ast;
}

/** Every variable name an expression reads, builtins excluded. */
export function references(ast: Ast, into = new Set<string>()): Set<string> {
  if (ast.t === "var") {
    if (!BUILTINS.has(ast.name)) into.add(ast.name);
  } else if (ast.t === "neg") references(ast.a, into);
  else if (ast.t === "bin") {
    references(ast.a, into);
    references(ast.b, into);
  } else if (ast.t === "call") for (const a of ast.args) references(a, into);
  return into;
}

/** Renames variables, for flattening a nested system into its parent. */
export function renameVars(ast: Ast, rename: (name: string) => string): Ast {
  switch (ast.t) {
    case "num":
      return ast;
    case "var":
      return BUILTINS.has(ast.name) ? ast : { t: "var", name: rename(ast.name) };
    case "neg":
      return { t: "neg", a: renameVars(ast.a, rename) };
    case "bin":
      return { ...ast, a: renameVars(ast.a, rename), b: renameVars(ast.b, rename) };
    case "call":
      return { ...ast, args: ast.args.map((a) => renameVars(a, rename)) };
  }
}

export function print(ast: Ast): string {
  switch (ast.t) {
    case "num":
      return String(ast.v);
    case "var":
      return ast.name;
    case "neg":
      return `-(${print(ast.a)})`;
    case "bin":
      return `(${print(ast.a)} ${ast.op} ${print(ast.b)})`;
    case "call":
      return `${ast.fn}(${ast.args.map(print).join(", ")})`;
  }
}

export type EvalEnv = {
  get(name: string): number;
  /** Only the in-memory stepper binds verified references to slots. */
  slots?: Float64Array;
  time: number;
  /** Time used only to compare step and pulse thresholds. */
  triggerTime?: number;
  dt: number;
  /** A deterministic draw in [0, 1) for the nth random() call in this equation. */
  draw(index: number): number;
};

const truthy = (x: number) => x !== 0 && !Number.isNaN(x);

/** Lower a checked expression once before stepping. Terms close over
 * literals, valid names or numeric positions only. No code is generated.
 * Laziness matters for guards, zero denominators and seeded random draws. */
export function bindEquation(ast: Ast, slot?: (name:string) => number | undefined): (env:EvalEnv) => number {
  type Term = (env:EvalEnv)=>number;
  let draws = 0, stochastic = false;
  function lower(n: Ast): Term {
    switch (n.t) {
      case "num": return () => n.v;
      case "var": {
        if (n.name === "time") return env => env.time;
        if (n.name === "dt") return env => env.dt;
        if (n.name === "pi") return () => Math.PI;
        const index = slot?.(n.name);
        if (index !== undefined) return env => env.slots![index];
        return env => env.get(n.name);
      }
      case "neg": {
        const a=lower(n.a);
        return env => -a(env);
      }
      case "bin": {
        const a=lower(n.a), b=lower(n.b);
        switch (n.op) {
          case "+": return e => a(e) + b(e);
          case "-": return e => a(e) - b(e);
          case "*": return e => a(e) * b(e);
          case "/": return e => a(e) / b(e);
          case "^": return e => a(e) ** b(e);
          case "<": return e => a(e) < b(e) ? 1 : 0;
          case ">": return e => a(e) > b(e) ? 1 : 0;
          case "<=": return e => a(e) <= b(e) ? 1 : 0;
          case ">=": return e => a(e) >= b(e) ? 1 : 0;
          case "==": return e => a(e) === b(e) ? 1 : 0;
          case "!=": return e => a(e) !== b(e) ? 1 : 0;
        }
        return () => Number.NaN;
      }
      case "call": {
        const terms = n.args.map(lower);
        const [a,b,c] = terms;
        switch (n.fn) {
          case "min": case "max": {
            const f=n.fn==="min" ? Math.min : Math.max;
            if (terms.length === 2) return e => f(a(e),b(e));
            return e => {
              let best=a(e);
              for (let i=1; i<terms.length; i++) best=f(best,terms[i](e));
              return best;
            };
          }
          case "abs": return e => Math.abs(a(e));
          case "exp": return e => Math.exp(a(e));
          case "ln": return e => Math.log(a(e));
          case "sqrt": return e => Math.sqrt(a(e));
          case "sin": return e => Math.sin(a(e));
          case "cos": return e => Math.cos(a(e));
          case "floor": return e => Math.floor(a(e));
          case "if": return e => truthy(a(e)) ? b(e) : c(e);
          case "and": return e => truthy(a(e)) && truthy(b(e)) ? 1 : 0;
          case "or": return e => truthy(a(e)) || truthy(b(e)) ? 1 : 0;
          case "not": return e => truthy(a(e)) ? 0 : 1;
          case "step": return e => (e.triggerTime ?? e.time) >= b(e) - (e.triggerTime===undefined ? 1e-9 : e.dt*1e-8) ? a(e) : 0;
          case "pulse": return e => {
            const at=a(e), width=Math.max(b(e),e.dt);
            const t=e.triggerTime ?? e.time;
            const tolerance=e.triggerTime===undefined ? 1e-9 : e.dt*1e-8;
            return t >= at - tolerance && t < at + width - tolerance ? 1 : 0;
          };
          case "ramp": return e => {
            const slope=a(e), start=b(e), end=c ? c(e) : Number.POSITIVE_INFINITY;
            return slope * Math.max(0, Math.min(e.time, end) - start);
          };
          case "random":
            stochastic = true;
            return e => {
              const lo=a(e), hi=b(e);
              return lo + (hi-lo)*e.draw(draws++);
            };
          case "safediv": return e => {
            const divisor=b(e);
            return divisor===0 ? (c ? c(e) : 0) : a(e)/divisor;
          };
        }
        return () => Number.NaN;
      }
    }
  }
  const run=lower(ast);
  if (!stochastic) return run;
  return env => {
    // get and draw are callbacks. A nested evaluation must never borrow
    // the caller's random stream or consume its next draw.
    const cursor=draws;
    draws=0;
    try { return run(env); }
    finally { draws=cursor; }
  };
}

export function evaluate(ast:Ast,env:EvalEnv): number {
  return bindEquation(ast)(env);
}

/**
 * Unit inference. A bare number fits any unit (`any`); a variable without a
 * declared unit is `unknown` and is never reported. Returns the problems found.
 */
export type Inferred = { u: Unit } | { any: true } | { unknown: true };

export function inferUnit(ast: Ast, unitOf: (name: string) => Unit | null, timeUnit: Unit, problems: string[]): Inferred {
  const any: Inferred = { any: true };
  const unknown: Inferred = { unknown: true };
  const known = (u: Unit): Inferred => ({ u });
  const same = (a: Inferred, b: Inferred, what: string): Inferred => {
    if ("unknown" in a || "unknown" in b) return "u" in a ? a : "u" in b ? b : unknown;
    if ("any" in a) return b;
    if ("any" in b) return a;
    if (!sameUnit(a.u, b.u)) problems.push(`${what} mixes ${formatUnit(a.u)} with ${formatUnit(b.u)}.`);
    return a;
  };
  const dimensionless = (a: Inferred, what: string) => {
    if ("u" in a && a.u.size) problems.push(`${what} needs a dimensionless argument, not ${formatUnit(a.u)}.`);
  };
  const go = (n: Ast): Inferred => {
    switch (n.t) {
      case "num":
        return any;
      case "var": {
        if (n.name === "time" || n.name === "dt") return known(timeUnit);
        if (n.name === "pi") return any;
        const u = unitOf(n.name);
        return u ? known(u) : unknown;
      }
      case "neg":
        return go(n.a);
      case "bin": {
        const a = go(n.a);
        const b = go(n.b);
        if (n.op === "+" || n.op === "-") return same(a, b, `"${n.op}"`);
        if (["<", ">", "<=", ">=", "==", "!="].includes(n.op)) {
          same(a, b, "A comparison");
          return any;
        }
        if (n.op === "^") {
          if (n.b.t === "num" || (n.b.t === "neg" && n.b.a.t === "num")) {
            const p = n.b.t === "num" ? n.b.v : -(n.b.a as { v: number }).v;
            return "u" in a ? known(raise(a.u, p)) : a;
          }
          dimensionless(a, "A variable power");
          dimensionless(b, "A power");
          return "u" in a ? a : any;
        }
        if ("unknown" in a || "unknown" in b) return unknown;
        const ua = "u" in a ? a.u : DIMENSIONLESS;
        const ub = "u" in b ? b.u : DIMENSIONLESS;
        if ("any" in a && "any" in b) return any;
        return known(n.op === "*" ? multiply(ua, ub) : multiply(ua, ub, -1));
      }
      case "call": {
        const args = n.args.map(go);
        switch (n.fn) {
          case "min":
          case "max":
            return args.reduce((acc, a) => same(acc, a, n.fn));
          case "abs":
          case "floor":
            return args[0];
          case "sqrt":
            return "u" in args[0] ? known(raise(args[0].u, 0.5)) : args[0];
          case "exp":
          case "ln":
          case "sin":
          case "cos":
            dimensionless(args[0], n.fn);
            return any;
          case "if":
            return same(args[1], args[2], "if");
          case "and":
          case "or":
          case "not":
          case "pulse":
            return any;
          case "step":
            same(args[1], known(timeUnit), "step's time");
            return args[0];
          case "ramp":
            if ("u" in args[0]) return known(multiply(args[0].u, timeUnit));
            return args[0];
          case "random":
            return same(args[0], args[1], "random");
          case "safediv": {
            if ("unknown" in args[0] || "unknown" in args[1]) return unknown;
            if ("any" in args[0] && "any" in args[1]) return any;
            const q = known(multiply("u" in args[0] ? args[0].u : DIMENSIONLESS, "u" in args[1] ? args[1].u : DIMENSIONLESS, -1));
            return args[2] ? same(q, args[2], "safediv") : q;
          }
        }
        return unknown;
      }
    }
  };
  return go(ast);
}
