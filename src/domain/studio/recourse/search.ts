import type { Assembly } from "../assemble";
import { fail } from "../format";
import { decimal, zero, type Q } from "../invariance/fraction";
import { prepare } from "./channels";
import { build, implementable, solve, Work, type Matrix, type Solution } from "./matrix";

type Base = { key: string; paths: string[]; fee: Q; reports: number; commands: number; rows: number };
export type Trial = Base & (
  { status: "optimal"; worst: Q; total: Q; mean: Q } |
  { status: "infeasible"; gap: Q } |
  { status: "over-budget" }
);
type Detail = { trial: Trial; matrix: Matrix; solution: Solution };
export function rank(a: Trial, b: Trial) {
  if (a.status === "optimal" && b.status === "optimal")
    return a.total.cmp(b.total) || a.paths.length - b.paths.length || a.fee.cmp(b.fee) ||
      a.mean.cmp(b.mean) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  if (a.status === "over-budget" && b.status === "over-budget") return a.fee.cmp(b.fee);
  if (a.status === "optimal" || b.status === "over-budget") return -1;
  if (b.status === "optimal" || a.status === "over-budget") return 1;
  return b.paths.length - a.paths.length || a.fee.cmp(b.fee);
}

// All subsets share the same expansion and LP budgets. A refusal never
// returns a best-so-far result. Only a complete comparison can name a winner.
export function search(a: Assembly, source: unknown = a.book.recourse, inspect?: string) {
  const s = prepare(a,source);
  const w = new Work();
  const trials: Trial[] = [];
  let best: Detail | undefined, chosen: Detail | undefined;
  for (let mask=0; mask < (1 << s.channels.length); mask++) {
    const key = "s" + s.channels.map((_,i) => (mask >> i) & 1).join("");
    const active = s.channels.filter((_,i) => (mask >> i) & 1);
    const paths = active.map(c => c.path);
    const fee = active.reduce((q,c) => q.plus(c.fee),zero);
    if (s.budget && fee.cmp(s.budget)>0) {
      if (key === inspect) fail("The requested signals exceed the measurement budget.");
      trials.push({ key, paths, fee, reports:0, commands:0, rows:0, status:"over-budget" });
      continue;
    }
    const matrix = build(s,active,w);
    const solution = solve(matrix,w);
    const base = { key, paths, fee, reports:matrix.cells.length, commands:matrix.rules.length, rows:matrix.rows.length };
    const trial: Trial = solution.status === "optimal" ?
      { ...base, status:"optimal", worst:solution.worst, total:solution.worst.plus(fee), mean:solution.mean } :
      { ...base, status:"infeasible", gap:solution.answer.gap };
    trials.push(trial);
    const detail = {trial,matrix,solution};
    if (key === inspect) chosen=detail;
    if (!best || rank(trial,best.trial)<0) best=detail;
  }
  if (!best || (inspect && !chosen)) fail("Choose a signal set in the current plan.");
  const selected = chosen ?? best;
  const baseline = trials[0];
  const winner = best.trial.status === "optimal" ? best.trial : undefined;
  const savings = baseline.status === "optimal" && winner ? baseline.total.minus(winner.total) : undefined;
  const { plan, channels, prepared:{m,design,euler} } = s;
  const controls = design.controls.map(c => {
    const info=m.axes.get(c.path)!;
    return { ...c, name:info.name, unit:info.unit };
  });
  const inputs=[...m.axes.values()].filter(q=>q.kind==="input").map(q=>({
    path:q.path,lo:q.lo.approx(),hi:q.hi.approx()
  }));
  return { plan, channels, controls, inputs, euler, timeUnit:m.timeUnit, step:m.step,
    trials, winner, savings, ...selected, decimal:implementable(selected.matrix,selected.solution),
    work: { states:w.states, rows:w.rows, queries:w.lp.queries, pivots:w.lp.pivots,
      corners:m.w.corners, expansion:m.w.used, operations:w.lp.operations } };
}
export type Search = ReturnType<typeof search>;

// Re-optimize over every affordable replacement without a channel.
// For a winning channel, the next price boundary is the smaller of the
// competitive margin and any remaining spending room. At equality another
// choice may win the tie. This is not an additive attribution.
export function information(s:Search) {
  const winner=s.winner;
  const budget=s.plan.budget===undefined?undefined:decimal(s.plan.budget);
  return s.channels.map(({path,fee})=>{
    const without=s.trials.filter((t):t is Extract<Trial,{status:"optimal"}>=>
      t.status==="optimal" && !t.paths.includes(path)).sort(rank)[0];
    const used=!!winner?.paths.includes(path);
    const loss=winner && without ? without.total.minus(winner.total) : undefined;
    const spare=budget && winner ? budget.minus(winner.fee) : undefined;
    const headroom=spare && (!loss || spare.cmp(loss)<0) ? spare : loss;
    const boundary=used && headroom ? fee.plus(headroom) : undefined;
    return {path,used,fee,alternative:without?.key,without:without?.total,loss,boundary};
  });
}
