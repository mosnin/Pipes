import { fail } from "../format";
import type { Plan } from "./orders";

function finite(x:number) {
  if (!Number.isFinite(x)) fail("A contribution exceeds the numeric range. Check the units and scale of this comparison.");
  return x;
}

// Preserve a small remainder when large signed effects cancel.
class Total {
  private hi = 0;
  private lo = 0;
  add(x:number) {
    const next = this.hi + x;
    this.lo += Math.abs(this.hi) >= Math.abs(x) ? (this.hi - next) + x : (x - next) + this.hi;
    this.hi = next;
  }
  value() { return finite(this.hi + this.lo); }
}

export function allocation(plan: Plan, values: number[]) {
  if (values.length !== plan.masks.length || !values.every(Number.isFinite))
    fail("Every required case needs a finite result. No partial allocation is available.");
  const baseline = values[0], changed = values[1], delta = finite(changed-baseline);
  const rows = plan.rows.map(row => {
    const sum = new Total(), alone = new Total();
    let min = Infinity, max = -Infinity, low = 0, high = 0;
    for (const [index,e] of row.edges.entries()) {
      const value = finite(values[e.after] - values[e.before]);
      sum.add(value*e.weight);
      if (e.first) alone.add(value*e.first);
      if (value < min) { min = value; low = index; }
      if (value > max) { max = value; high = index; }
    }
    const edge = (i:number) => {
      const { before, after, weight } = row.edges[i];
      return { before, after, weight };
    };
    return {
      path:row.path, parent:row.parent, count:row.count, children:row.children.length,
      contribution:sum.value(), alone:alone.value(), contexts:row.edges.length,
      min, max, low:edge(low), high:edge(high)
    };
  });

  const pairs = plan.pairs.map(pair => {
    const sum = new Total();
    let min = Infinity, max = -Infinity, best = -1, witness = pair.links[0];
    for (const turn of pair.links) {
      const { start, left, right, both, weight } = turn;
      const value = finite((values[both]-values[right]) - (values[left]-values[start]));
      min = Math.min(min,value);
      max = Math.max(max,value);
      if (Math.abs(value) > best) {
        best = Math.abs(value);
        witness = turn;
      }
      sum.add(value*weight);
    }
    return { parent:pair.parent, left:pair.left, right:pair.right, value:sum.value(), contexts:pair.links.length,
      min,max,witness };
  });

  // Two different decompositions. Never add a block to its descendants,
  // or an interaction to shares that already include it.
  let error = 0;
  const parents = new Map([["",delta], ...rows.filter(r => r.children).map(r => [r.path,r.contribution] as [string,number])]);
  const byGroup = new Map(Array.from(parents.keys(), k => [k,{ shares:new Total(), interactions:new Total() }]));
  for (const row of rows) {
    const group = byGroup.get(row.parent)!;
    group.shares.add(row.contribution);
    group.interactions.add(row.alone);
  }
  for (const row of pairs) byGroup.get(row.parent)!.interactions.add(row.value);
  for (const [key,cost] of parents) {
    const group = byGroup.get(key)!;
    const distance = Math.max(Math.abs(group.shares.value()-cost),Math.abs(group.interactions.value()-cost));
    error = Math.max(error,distance);
    if (distance > 1e-9 * Math.max(1,Math.abs(cost)))
      fail("The two allocations do not reconcile. Reduce the numeric range before using these results.");
  }
  return { baseline,changed,delta,rows,pairs,error };
}
export type Allocation = ReturnType<typeof allocation>;
