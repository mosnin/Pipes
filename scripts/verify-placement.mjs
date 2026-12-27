// Exhaust each graph, assignment and placement independently on small models.
import { strict as assert } from "node:assert";
import { createJiti } from "jiti";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const get = createJiti(import.meta.url, { alias: { "@": resolve("src") } });
const { structure, cheapest, coverage } = get("@/domain/studio/placement/structure");
const range = (n) => Array.from({ length: n }, (_, i) => i);
const summary = { networks: 0, placements: 0, orientations: 0, plans: 0, impossible: 0, hall: 0, uncovered: 0 };
let seed = 450822;
function random(n) {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return Math.floor(seed / 2 ** 32 * n);
}
// Enumerate independent rows with a subset DP. Use a separate path closure
// for reachability. Neither computation uses the solver's SCCs or matching.
function reference(n, arcs) {
  const ids = range(n), incoming = ids.map(() => 0);
  const downstream = ids.map((i) => 1 << i);
  for (const [i,j] of arcs) { incoming[j] |= 1 << i; downstream[i] |= 1 << j; }
  for (const k of ids) for (const i of ids) if (downstream[i] & (1 << k)) downstream[i] |= downstream[k];
  return range(1 << n).map((mask) => {
    const included = ids.filter((i) => mask & (1 << i));
    const visible = included.reduce((set, i) => set | downstream[i], 0);
    const unseen = ids.filter((i) => !(visible & (1 << i)));
    let combinations = new Set([0]);
    for (const i of ids) if (!(mask & (1 << i))) {
      const more = new Set(combinations);
      for (const used of combinations) for (let choices = incoming[i] & ~used; choices; choices &= choices - 1)
        more.add(used | (choices & -choices));
      combinations = more;
    }
    let independent = 0;
    for (const used of combinations) independent = Math.max(independent, ids.filter((i) => used & (1 << i)).length);
    const matched = independent + included.length;
    return { included, unseen, matched, full: !unseen.length && matched === n };
  });
}
function verify(n, arcs) {
  summary.networks++;
  for (const sense of [false, true]) {
    const edges = sense ? arcs.map(([i,j]) => [j,i]) : arcs;
    const graph = structure(n, arcs, sense);
    const actual = reference(n, edges);
    summary.orientations++;
    for (const row of actual) {
      const check = coverage(graph, row.included);
      assert.equal(check.full, row.full);
      assert.equal(check.matched, row.matched);
      assert.deepEqual(check.unseen, row.unseen);
      if (check.shortage) {
        const { targets, choices } = check.shortage;
        assert.ok(targets.every((i) => !row.included.includes(i)));
        assert.deepEqual(new Set(choices), new Set(edges.filter(([,j]) => targets.includes(j)).map(([i]) => i)));
        assert.equal(targets.length - choices.length, n - row.matched);
        summary.hall++;
      }
      if (check.missing.length) summary.uncovered++;
      summary.placements++;
    }
    const options = n <= 3 ? range(3 ** n) : range(12);
    for (const option of options) {
      const offers = range(n).map((i) => ({
        price: random(8), status: ["available", "installed", "blocked"][n <= 3 ? Math.floor(option / 3 ** i) % 3 : random(3)]
      }));
      const score = (included) => included.reduce((s, i) => s +
        (offers[i].status === "available" ? offers[i].price * (n + 1) + 1 : 0), 0);
      const fits = (included) => offers.every((o, i) => o.status === "available" ||
        included.includes(i) === (o.status === "installed"));
      const solutions = actual.filter((p) => p.full && fits(p.included)).map((p) => score(p.included));
      const best = cheapest(graph, offers);
      if (solutions.length) {
        assert.ok(best && fits(best.plan.selected));
        assert.equal(score(best.plan.selected), Math.min(...solutions));
        assert.ok(actual.find((row) => row.full && row.included.join() === best.plan.selected.join()));
        summary.plans++;
      } else {
        assert.equal(best, undefined);
        summary.impossible++;
      }
    }
  }
}
for (const n of [1,2,3]) for (let code = 0; code < 2 ** (n*n); code++)
  verify(n, range(n*n).filter((i) => code & (1<<i)).map((i) => [Math.floor(i/n), i%n]));
for (let i = 0; i < 120; i++) {
  const n = 4 + random(4), threshold = 1 + random(8);
  verify(n, range(n*n).filter(() => random(10) < threshold).map((key) => [Math.floor(key/n), key%n]));
}
const { operator, span } = get("@/domain/studio/placement/rank");
const { assemble } = get("@/domain/studio/assemble");
const { example } = get("@/domain/studio/examples");
const { solve, receipt } = get("@/domain/studio/placement/record");
const { replay } = get("@/domain/studio/placement/replay");
const { placementProof } = get("@/domain/studio/placement/proof");

const matrices = [];
function audit(matrix) {
  const ids = range(matrix.length);
  const scaled = operator(matrix, false);
  const ranks = range(1 << matrix.length).map((mask) => span(scaled,
    ids.filter((i) => mask & (1 << i)), 1e-8).rank);
  matrices.push({ matrix, ranks });
}
for (let n = 1; n <= 8; n++) {
  const ids = range(n);
  const make = (f) => ids.map((i) => ids.map((j) => f(i,j)));
  audit(make((i,j) => i === j ? -2 : Number(Math.abs(i-j) === 1)));
  audit(make((i,j) => i === j ? -1-i : Number(Math.abs(i-j) === 1 && Math.min(i,j)%2 === 0)));
  audit(make((i,j) => i === j ? 0 : 1));
  for (let k=0;k<4;k++) {
    const a = make(() => random(5) < 2 ? random(7)-3 : 0);
    audit(a);
    audit(make((i,j) => a[j][i]));
  }
}
const tanks = [];
const a = assemble(example("tanks"));
const sites = ["east.volume", "west.volume", "header"];
for (const kind of ["sensor", "actuator"]) for (const rate of [.25,.5,1,2,4])
  for (const outage of [0,1]) for (const code of range(27)) {
    const access = sites.map((_,i) => ["available","installed","blocked"][Math.floor(code / 3**i) % 3]);
    const pick = (fixed) => sites.filter((_,i) => access[i] === fixed);
    const prices = sites.map(() => random(11));
    const budget = random(12);
    const spec = { kind, settings:{ west_rate:rate }, tolerate:outage,
      budget, installed:pick("installed"), blocked:pick("blocked"),
      prices:Object.fromEntries(sites.map((site, i) => [site, prices[i]])) };
    const { status, selected } = solve(a, spec);
    tanks.push({ kind, rate, outage, access, prices, budget, status, price:selected?.price,
      mask:selected?.selected.reduce((bits, i) => bits | (1 << i), 0) });
  }

const structures = resolve(process.env.STRUCTURES_PRO || "../structures-pro");
const revision = "f9c4c305f0c88eae3a4449331f23eb204b286c36";
const git = (...args) => spawnSync("git", ["-C", structures, ...args], {encoding:"utf8"}).stdout.trim();
assert.equal(git("rev-parse","HEAD"), revision);
assert.equal(git("status","--porcelain","--","structures"), "");
const oracle = spawnSync("python3", ["-B",resolve("scripts/placement-oracle.py"),structures],{
  input:JSON.stringify({matrices,tanks}), encoding:"utf8", maxBuffer:16*1024*1024,
  env:{ ...process.env, OPENBLAS_NUM_THREADS:"1", OMP_NUM_THREADS:"1" }
});
assert.equal(oracle.status, 0, oracle.stderr);
const comparison = JSON.parse(oracle.stdout);
const lean = process.env.LEAN || "lean";
let proofs=0, refutations=0;
const dir = mkdtempSync(join(tmpdir(),"fabric-placement-"));
function check(source, pass=true) {
  const input = join(dir, "Placement.lean");
  writeFileSync(input, source);
  const result = spawnSync(lean, [input], { encoding:"utf8", timeout:60000 });
  if (result.error) throw result.error;
  if (pass) {
    assert.equal(result.status,0,result.stdout + result.stderr);
    proofs++;
  } else {
    assert.equal(result.status,1);
    assert.match(result.stdout, /decide/);
    refutations++;
  }
}
const data = solve(a);
try {
  for (const id of ["tanks","drive","supply","water","standby"]) check(placementProof(solve(assemble(example(id)))));
  const n = 48, slots = range(n);
  for (const keep of [() => true, (i,j) => i%2===0 && i!==j, (i,j) => i<6 && i!==j, () => false]) {
    const arcs = slots.flatMap((i) => slots.filter((j) => keep(i,j)).map((j) => [i,j]));
    const graph = structure(n, arcs, false);
    const offers = slots.map((i) => ({status:"available",price:1e8-i}));
    const result = cheapest(graph, offers);
    check(placementProof({graph, offers, structural:result.plan, certificate:result.certificate}));
  }
  const source = placementProof(data);
  check(source.replace(/def objective : Int := (\d+)/, (_,value) => "def objective : Int := " + (Number(value)+1)), false);
  check(source.replace(/def chosen : List Entry := .+/, "def chosen : List Entry := []"), false);
} finally {
  rmSync(dir, {recursive:true,force:true});
}
const pin = await receipt(a,data);
const positive = replay(a,data,"structural",.1), negative = replay(a,data,"structural",-.1);
assert.equal(positive.observed,0);
assert.equal(positive.breaches.length,2);
assert.equal(negative.breaches.length,0);
assert.ok(positive.converged && negative.converged);
console.log(JSON.stringify({
  format:"fabric1.placement-study.v1", seed:450822, structures:revision,
  lean:spawnSync(lean,["--version"],{encoding:"utf8"}).stdout.trim(),
  proofs, refutations, ...summary, ...comparison,
  review:pin, graphMinimum:{ site:3, rank:data.structural.local.rank, price:data.structural.price },
  local:{ site:1, rank:data.selected.local.rank, price:data.selected.price },
  outagePrice:solve(a,{tolerate:1}).selected.price,
  hidden:{ observed:positive.observed, step:positive.step, clockDisagreement:positive.difference,
    changes:positive.changes, newBreaches:positive.breaches.map((r)=>r.name), opposite:negative.breaches.length }
}, null, 2));
