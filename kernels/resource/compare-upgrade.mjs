// Offline comparison for the pinned Linux Pion release. Never a runtime loader.
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";

const path = process.argv[2];
assert(path && process.argv.length === 3, "Usage: node compare-upgrade.mjs /path/to/fold.wasm");
const shipped = readFileSync(new URL("../../src/domain/studio/capacity.generated.ts", import.meta.url), "utf8");
const previous = Buffer.from(shipped.match(/^export const MODULE = "([\w+/=]+)";$/m)[1], "base64");
assert.equal(statSync(path).size, 3328, "Unexpected Pion 0.4.2 module length");
const next = readFileSync(path);

function kernel(bytes, expected) {
  // Require the reviewed bytes *before* compilation or execution.
  assert.equal(createHash("sha256").update(bytes).digest("hex"), expected, "Unreviewed Pion module");
  const binary = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(binary), []);
  const { capacity } = new WebAssembly.Instance(binary).exports;
  assert.equal(typeof capacity, "function");
  return capacity;
}

const installed = kernel(previous, "23a581cf532a7eb4582ccac58490c5bf2d30c004f4e6aa625b64bfdd478094c1");
const candidate = kernel(next, "df50ddad7b4da7fbb960f23a6fb86a4cfc2a613738dd23db3d5ae4f5ce19c271");

function check(limit, left, right, selector) {
  // A sum of two Int32 values is exact in a JS number. Do not truncate the
  // reference to 32 bits before comparing it to the cap.
  const demand = selector === 1 ? Math.max(left, right) : left + right;
  const expected = left < 0 || right < 0 || demand > limit ? -1 : demand;
  const old = installed(limit, left, right, selector);
  const fresh = candidate(limit, left, right, selector);
  if (old !== expected || fresh !== expected) {
    assert.fail(JSON.stringify({limit, left, right, selector, expected, old, fresh}));
  }
  return expected;
}

const max = 2147483647;
const levels = [-2147483648, -1, ...Array.from({length: 64}, (_, i) => i), 1023, 1073741824, max - 1, max];
let boundaries = 0;
for (const cap of levels) for (const left of levels) for (const right of levels) for (const mode of [0, 1]) {
  check(cap, left, right, mode);
  boundaries++;
}

const start = 1817381;
let seed = start;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
  return seed;
}

let rejected = 0, sumAboveInt32 = 0;
const trials = 300000;
for (let i = 0; i < trials; i++) {
  let a = random() >>> 1, b = random() >>> 1;
  if (i % 6 === 0) a = -a;
  if (i % 7 === 0) b = -b;
  const selector = i % 5 < 2 ? i % 2 : random();
  const demand = selector === 1 ? Math.max(a, b) : a + b;
  const cap = (i % 2 === 0 ? Math.min(max, demand - (i % 3 - 1)) : random()) | 0;
  if (check(cap, a, b, selector) < 0) rejected++;
  if (a + b > max) sumAboveInt32++;
}
assert.equal(boundaries, 686000);
assert.equal(sumAboveInt32, 107040);

// Generate all ordered binary trees up to five leaves. Demand is
// computed without any intermediate caps. Compare it to both bounded
// reductions at the root, including negative leaves and empty budgets.
function* trees(leaves) {
  if (leaves === 1) {
    for (const value of [-1, 0, 1, 2]) yield value;
    return;
  }
  for (let count = 1; count < leaves; count++) {
    for (const left of trees(count)) for (const right of trees(leaves - count)) {
      yield { left, right, exclusive: false };
      yield { left, right, exclusive: true };
    }
  }
}
function raw(t) {
  if (typeof t === "number") return t;
  const l = raw(t.left), r = raw(t.right);
  return l < 0 || r < 0 ? -1 : t.exclusive ? Math.max(l, r) : l + r;
}
function fold(t, cap, fn) {
  if (typeof t === "number") return fn(cap, 0, t, 0);
  return fn(cap, fold(t.left, cap, fn), fold(t.right, cap, fn), Number(t.exclusive));
}
let shapes = 0, decisions = 0, fit = 0;
for (let n = 1; n <= 5; n++) {
  for (const t of trees(n)) {
    shapes++;
    const demand = raw(t);
    for (const cap of [-1, 0, 1, 2, 3, 4, 5, max]) {
      const answer = demand >= 0 && demand <= cap ? demand : -1;
      assert.equal(fold(t, cap, installed), answer);
      assert.equal(fold(t, cap, candidate), answer);
      decisions++;
      if (answer >= 0) fit++;
    }
  }
}
assert.equal(shapes, 4 + 32 + 512 + 10240 + 229376);
assert.equal(decisions, shapes * 8);

// Unbalanced trees can exceed the browser's declared model depth.
// Exercise the ABI separately without recursive JavaScript evaluation.
let deep = 0;
for (const initial of [-1, 0, 1, max]) for (const charge of [0, 1, 1073741824, max]) {
  for (const cap of [0, 1, 1600, max]) for (const mode of [0, 1, 2]) {
    let a = installed(cap, 0, initial, 0), b = candidate(cap, 0, initial, 0), expected = initial;
    for (let i = 0; i < 1600; i++) {
      const selector = mode === 2 ? (i & 1) : mode;
      a = installed(cap, a, charge, selector);
      b = candidate(cap, b, charge, selector);
      if (expected >= 0) expected = selector ? Math.max(expected, charge) : expected + charge;
      const value = expected > cap ? -1 : expected;
      assert.equal(a, value);
      assert.equal(b, value);
      deep++;
    }
  }
}
assert.equal(deep, 307200);
console.log(JSON.stringify({boundaries, trials, seed: start, rejected, sumAboveInt32, shapes, decisions, fit, deep, imports: 0}));
