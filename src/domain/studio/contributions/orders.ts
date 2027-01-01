// Hierarchy-constrained orders. Sibling blocks may move in any order.
// Once a block begins its descendants stay contiguous. Equivalent states
// share one model evaluation, even when many different orders visit them.
import { fail } from "../format";

export const limits = Object.freeze({
  factors: 64, branches: 11, groups: 384, cases: 3072, terms: 131072, samples: 33
});
export type Grouping = "nested" | "flat";
type Node = { path: string; mask: bigint; children: Map<string,Node>; leaf?: number };
export type Difference = { before: number; after: number; weight: number; first: number };
type Link = { start: number; left: number; right: number; both: number; weight: number };
export type Couple = { parent: string; left: string; right: string; links: Link[] };
export type Branch = { path: string; parent: string; count: number; edges: Difference[]; children: string[] };
export type Plan = {
  factors: string[]; masks: bigint[]; rows: Branch[]; pairs: Couple[];
  orders: string; terms: number; hierarchy: Grouping;
};

const factorial = (n:number) => {
  let m = 1;
  for (let i = 2; i <= n; i++) m *= i;
  return m;
};

function tree(factors: string[], hierarchy: Grouping) {
  const root: Node = { path:"", mask:0n, children:new Map() };
  let groups = 0;
  for (const [i,path] of factors.entries()) {
    let node = root;
    const bit = 1n << BigInt(i);
    node.mask |= bit;
    for (const key of hierarchy === "nested" ? path.split(".") : [path]) {
      if (node.leaf !== undefined) fail("Choose distinct setting paths at the leaves of the system.");
      let child = node.children.get(key);
      if (!child) {
        if (++groups > limits.groups) fail("Use fewer branches. This comparison has more than "+limits.groups+" paths.");
        child = { path:node.path ? node.path+"."+key : key, mask:0n, children:new Map() };
        node.children.set(key,child);
      }
      node = child;
      node.mask |= bit;
    }
    if (node.leaf !== undefined || node.children.size) fail("Two changes refer to the same setting or its parent.");
    node.leaf = i;
  }
  return root;
}

export function orderPlan(settings: string[], hierarchy: Grouping): Plan {
  if (!settings.length || settings.length > limits.factors) fail("Choose one to "+limits.factors+" settings to change.");
  const factors = [...settings].sort();
  const root = tree(factors,hierarchy);
  const numbers = new Map<bigint,number>();
  const masks: bigint[] = [], rows: Branch[] = [], pairs: Couple[] = [];
  const entries = new Map<Node,Branch>(), coupling = new Map<Node,Map<number,Couple>>();
  let orders = 1n, terms = 0;
  function inspect(node:Node, parent:string) {
    if (node.children.size > limits.branches)
      fail("More than "+limits.branches+" settings or systems move together at "+(node.path || "the root")+". Compare fewer changes or keep their hierarchy.");
    orders *= BigInt(factorial(node.children.size));
    const children = [...node.children.values()];
    const entry: Branch = { path:node.path, parent, count:0, edges:[], children:children.map(c => c.path) };
    entries.set(node,entry);
    if (node !== root) rows.push(entry);
    const local = new Map<number,Couple>();
    coupling.set(node,local);
    for (const [i,child] of children.entries()) {
      entry.count += inspect(child,node.path);
      for (let j = i+1; j < children.length; j++) {
        const pair: Couple = { parent:node.path, left:child.path, right:children[j].path, links:[] };
        local.set(i*children.length+j,pair);
        pairs.push(pair);
      }
    }
    return entry.count ||= 1;
  }
  inspect(root,"");
  const index = (mask:bigint) => {
    const known = numbers.get(mask);
    if (known !== undefined) return known;
    if (masks.length >= limits.cases) fail("The hierarchy needs more than "+limits.cases+" distinct settings combinations. Split this comparison.");
    numbers.set(mask,masks.length);
    masks.push(mask);
    return masks.length - 1;
  };
  const reserve = () => {
    if (++terms > limits.terms) fail("The comparison needs too many marginal effects. Compare fewer changes.");
  };
  index(0n); index(root.mask);
  function visit(node:Node, prefix:bigint, probability:number) {
    const children = [...node.children.values()];
    const n = children.length;
    if (!n) return;
    const stop = 1 << n;
    const contexts = new Array<number>(stop), selected = new Array<bigint>(stop);
    const sizes = new Uint8Array(stop);
    selected[0] = prefix;
    for (let s = 0; s < stop; s++) {
      if (s) {
        const first = s & -s;
        selected[s] = selected[s ^ first] | children[31-Math.clz32(first)].mask;
        sizes[s] = sizes[s ^ first]+1;
      }
      contexts[s] = index(selected[s]);
    }
    for (let i = 0; i < n; i++) {
      const child = children[i], entry = entries.get(child)!;
      for (let s = 0; s < stop; s++) {
        if (s & (1 << i)) continue;
        reserve();
        // Probability that precisely this set precedes child i in a
        // uniformly chosen permutation of its siblings.
        const weight = probability * factorial(sizes[s]) * factorial(n-1-sizes[s]) / factorial(n);
        const before = contexts[s], after = contexts[s | (1 << i)];
        entry.edges.push({ before,after,weight,first:s === 0 ? probability : 0 });
        for (let j = i+1; j < n; j++) {
          if (s & (1 << j)) continue;
          reserve();
          // Either i or j may come first. The second difference averages
          // over settings in place before the earlier of the two siblings.
          coupling.get(node)!.get(i*n+j)!.links.push({
            start:before, left:after, right:contexts[s | (1 << j)],
            both:contexts[s | (1 << i) | (1 << j)], weight:2*weight
          });
        }
        if (child.children.size) visit(child,selected[s],weight);
      }
    }
  }
  visit(root,0n,1);
  return { factors, masks, rows, pairs, orders:orders.toString(), terms, hierarchy };
}

export function members(plan: Plan, at: number) {
  return plan.factors.filter((_,i) => (plan.masks[at] & (1n << BigInt(i))) !== 0n);
}
