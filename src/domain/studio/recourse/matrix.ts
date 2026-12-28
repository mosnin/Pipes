import { fail } from "../format";
import { decimal, one, zero, type Q } from "../invariance/fraction";
import { condition, type Problem } from "../joint/model";
import { basis, Budget, certified, dot, oracle, slack, zeros, type Halfspace, type Answer } from "../joint/simplex";
import { partition, observationKey, visible, caps, type Channel, type Setup } from "./channels";

export type Rule = { path: string; axis: number; key: string; observes: string[] };
export type Inequality = Halfspace & { id: string; cell?: string; origin: string };
export class Work {
  lp = new Budget();
  states = 0;
  rows = 0;
  storage = 0;
}

// A policy is a vector of command centres. Two reports indistinguishable
// to this controller receive literally the same column, preventing foresight
// by construction. Distinct controls may observe different, overlapping sets.
export function build(s: Setup, channels: Channel[], w: Work) {
  const { controls } = s.prepared.design;
  const cells = partition(channels);
  w.states += cells.length;
  if (w.states > caps.totalStates) fail("Signal search is incomplete. Reduce the number of report combinations.");
  const observations = controls.map(q => visible(channels, q.path));
  const rules: Rule[] = [];
  const ids = new Map<string, number>();
  const order = cells.map(cell => controls.map(({path},axis) => {
    const key = observationKey(cell, observations[axis]);
    const label = path + "@" + key;
    const prev = ids.get(label);
    if (prev !== undefined) return prev;
    const index = rules.length;
    if (index >= caps.settings) fail("More than 47 distinct commands across observations. Reduce how many controls see each signal.");
    rules.push({ path, axis, key, observes:observations[axis].map(q => q.path) });
    ids.set(label, index);
    return index;
  }));
  const t = rules.length, n = t + 1;
  const rows: Inequality[] = [];
  const add = (row: Inequality) => {
    if (rows.length >= caps.rows - 1 || ++w.rows > caps.totalRows)
      fail("Too many signal constraints to finish the search. Simplify the signal plan.");
    w.storage += row.id.length + row.a.length * 3;
    if (w.storage > 3_000_000) fail("Signal analysis is incomplete. Shorten paths or reduce the number of observations.");
    rows.push(row);
  };
  const lower = (id: string, k: number, b: Q) => add({ id, a:basis(n,k,one.neg()), b, origin:"lower" });
  const projected = (indices: number[], values: Q[]) => {
    const a = zeros(n);
    for (let i=0; i<values.length; i++) a[indices[i]] = values[i];
    return a;
  };
  let base: Problem | undefined;
  const normals = new Map<string, number>();
  for (let k=0; k<cells.length; k++) {
    const c = cells[k];
    const p = condition(s.prepared, new Map(c.bins.map(b => [b.path,[b.lo,b.hi]])));
    const cols = order[k];
    if (!base) {
      base = p;
      // The epigraph variable t is bounded below by the cheapest physical
      // endpoints, even for negative prices.
      const floor = dot(p.costs, p.axes.map((q,i)=>p.costs[i].n<0n?q.hi:q.lo));
      for (const [name,index] of ids) lower(name+"/lower", index, p.rows[rules[index].axis].b);
      lower("price/lower",t,floor.neg());
    }
    w.lp.spend((p.rows.length+1)*n);
    for (const row of p.rows.slice(controls.length)) {
      const a = projected(cols,row.a);
      const key = a.join(",");
      const old = normals.get(key);
      if (old !== undefined && rows[old].b.cmp(row.b)<=0) continue;
      // Keep one witness when several regions induce the same normal.
      const item = { a, b:row.b, origin:row.id, cell:c.key, id:c.key+"/"+row.id };
      if (old !== undefined) rows[old] = item;
      else {
        w.storage += key.length;
        normals.set(key,rows.length);
        add(item);
      }
    }
    const price = projected(cols,p.costs);
    price[t] = one.neg();
    add({ id:c.key+"/cost", cell:c.key, origin:"cost", a:price, b:zero });
  }
  // A span bounds the distance between any two requests for one control.
  // It is a limit on commands, independent of execution error or time.
  for (let i=0; i<t; i++) {
    const span = s.plan.spans[rules[i].path];
    if (span === undefined) continue;
    for (let j=0; j<t; j++) if (j!==i && rules[i].axis === rules[j].axis) {
      const a = basis(n,i);
      a[j]=one.neg();
      add({id:"span/"+i+"/"+j,origin:"span",a,b:decimal(span)});
    }
  }
  const mean = zeros(n);
  for (const cols of order) for (const [i,column] of cols.entries())
    mean[column] = mean[column].plus(base!.costs[i].over(decimal(cells.length)));
  return { rules, rows, costs:base!.costs, cells, order, n, mean, objective:basis(n,t),
    columns:[...ids.keys(),"worst cost"] };
}
export type Matrix = ReturnType<typeof build>;

function checkAllocation(m: Matrix, x: Q[]) {
  return m.cells.map((cell,k) => {
    const values = m.order[k].map(i => x[i]);
    const cost = dot(m.costs,values);
    return { ...cell, indices:m.order[k], values, cost };
  });
}

// Lexicographic solve. Minimize the worst cell first. A second LP holds
// that ceiling and minimizes an unweighted average to remove avoidable
// spending in cheaper cells. Category counts do not estimate probabilities.
export function solve(m: Matrix, w: Work) {
  const {rows,objective,mean,n} = m;
  const primary = oracle(rows,n,w.lp)(objective);
  if (primary.status === "infeasible")
    return { status:primary.status, answer:primary, cells:[], witness:primary.dual.map(t=>({...t,id:rows[t.row].id})) };
  const cap = { id:"certified-ceiling", origin:"ceiling", a:objective, b:primary.cost };
  const tied = [...rows,cap];
  const secondary = oracle(tied,n,w.lp)(mean);
  if (secondary.status !== "optimal") fail("The certified ceiling could not be reproduced.");
  const x = secondary.x;
  const cells = checkAllocation(m,x);
  if (primary.cost.cmp(x[n-1]) || !cells.some(c=>!c.cost.cmp(primary.cost)) ||
      cells.some(c=>c.cost.cmp(primary.cost)>0)) fail("Inconsistent worst cost in the signal plan.");
  const answer: Answer = { ...primary, x };
  if (!certified(rows,objective,answer)) fail("The minimum cost certificate failed to verify.");
  return { status:primary.status, answer, cells, secondary, cap, worst:primary.cost,
    mean:secondary.cost, witness:primary.dual.map(t=>({...t,id:rows[t.row].id})) };
}
export type Solution = ReturnType<typeof solve>;

export function implementable(m: Matrix, solution: Solution) {
  if (solution.status !== "optimal") return;
  const x = solution.answer.x;
  for (const digits of [12,15,17]) {
    const values = x.slice(0,-1).map(q=>Number(q.approx().toPrecision(digits)));
    if (!values.every(Number.isFinite)) continue;
    const commands = values.map(decimal);
    const cells = checkAllocation(m,commands);
    const worst = cells.reduce((v,c)=>c.cost.cmp(v)>0?c.cost:v,cells[0].cost);
    const actual = [...commands,worst];
    if (m.rows.every(r=>slack(r,actual).n>=0n)) return { values, worst, extra:worst.minus(solution.worst) };
  }
}
