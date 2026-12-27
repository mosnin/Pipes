/**
 * Quantitative semantics on uniformly sampled, finite prefixes.
 * +0 denotes a satisfied closed boundary and -0 its failed negation.
 * JS min and max keep this order. Convert signs to explicit verdicts
 * before serializing since JSON does not preserve a negative zero.
 */
export type Series = Float64Array;
export type Band = { low: Series; high: Series };
export const holds = (n: number) => n > 0 || Object.is(n, 0);
export const verdict = (a: number, b: number) => holds(a) ? "pass" : !holds(b) ? "fail" : "open";
export const sample = (x: Series, i: number, future: number) => i >= x.length ? future : x[i];

// Monotone deque over inclusive intervals. Collapse unobserved samples to
// one sentinel at n. No work or storage depends on the future horizon.
export function extrema(x: Series, from: number, to: number, most: boolean, future: number): Series {
  const n = x.length, out = new Float64Array(n);
  const q = new Int32Array(n+1);
  let head = 0, tail = 0, next = Math.min(from, n);
  for (let i = 0; i < n; i++) {
    const first = Math.min(i + from, n), last = Math.min(i + to, n);
    while (head < tail && q[head] < first) head++;
    while (next <= last) {
      const value = sample(x, next, future);
      while (head < tail) {
        const previous = sample(x, q[tail-1], future);
        if (!Object.is(most ? Math.max(value, previous) : Math.min(value, previous), value)) break;
        tail--;
      }
      q[tail++] = next++;
    }
    out[i] = sample(x, q[head], future);
  }
  return out;
}

// A block keeps its weakest hold and its strongest possible finish.
// Sequential composition is associative but order matters. Aggregate
// both halves of a FIFO in play order for amortized constant cost.
type Block = { hold: number; finish: number };
export function compose(left: Block, right: Block): Block {
  return { hold: Math.min(left.hold, right.hold),
    finish: Math.max(left.finish, Math.min(left.hold, right.finish)) };
}
const empty: Block = { hold: Infinity, finish: -Infinity };

export function until(left: Series, right: Series, from: number, to: number, future: number): Series {
  const n = left.length, out = new Float64Array(n);
  // The guard is required from the current sample through the sample
  // immediately before discharge, including any required waiting period.
  const wait = from > 0 ? extrema(left, 0, from-1, false, future) : null;
  const front: Block[] = [], back: Block[] = [];
  let next = Math.min(from,n), added = empty;
  for (let i = 0; i < n; i++) {
    const last = Math.min(i + to,n);
    while (next <= last) {
      const event = { hold: sample(left, next, future), finish: sample(right, next, future) };
      next++;
      back.push(event);
      added = compose(added, event);
    }
    const possible = compose(front.at(-1) ?? empty, added).finish;
    out[i] = wait ? Math.min(wait[i], possible) : possible;
    if (i + from >= n) continue;
    if (!front.length) {
      while (back.length) front.push(compose(back.pop()!, front.at(-1) ?? empty));
      added = empty;
    }
    front.pop();
  }
  return out;
}
