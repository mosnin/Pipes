// Run from the repository root with node scripts/verify-clock.mjs.
// No provider calls. The independent recurrence never reads a Fabric1
// expression, graph, integrator, sample time or control from the model.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createJiti } from "jiti";

const load = createJiti(import.meta.url, { alias: { "@": resolve("src") } });
const { EXAMPLES, example } = load("@/domain/studio/examples");
const { assemble } = load("@/domain/studio/assemble");
const { evaluate } = load("@/domain/studio/evaluate");
const { reviewClock } = load("@/domain/studio/clock/record");
const { inspectClock, saveClock } = load("@/domain/studio/clock/agent");
const { releaseId } = load("@/domain/studio/release");

const counts = { models: 0, cases: 0, comparisons: 0, events: 0, highest: 0 };
const clocks = new Set();
const references = new Set();
for (const { id, build } of EXAMPLES) {
  const original = assemble(build());
  const from = original.book.time.unit;
  clocks.add(from);
  const equality = from === "month" ? { source: 1, target: 2592000 } : undefined;
  const target = from === "s" ? "min" : "s";
  const { report } = await reviewClock(original, { target, equality });
  const { summary } = report;
  assert.ok(summary.highest <= 1e-8, id);
  assert.equal(summary.cases, 1 + summary.options + summary.scenarios);
  assert.equal(report.models.original, await releaseId(assemble(build()).book));
  assert.notEqual(report.models.translated, report.models.original);
  assert.equal(references.has(report.expected), false);
  references.add(report.expected);
  counts.models++;
  counts.comparisons += summary.values;
  counts.cases += summary.cases;
  counts.events += report.comparisons.reduce((n, r) => n + r.events, 0);
  counts.highest = Math.max(counts.highest, summary.highest);
  if (process.argv.includes("--verbose")) console.error(id, from, target, summary.cases, summary.values, summary.highest);
}

function oracle(power, feedback, dt) {
  const rows = [];
  // The reference stores temperature in K and arrivals in completed cases.
  // Fabric1 instead integrates energy, waiting and completed stocks.
  let t = 0, kelvin = 2, completed = 0, arrived = 0;
  for (; t <= 7200; t += dt) {
    const arrivals = (t >= 1200 && t < 4800) ? 4.2 : 2.8;
    function work(temp, waiting) {
      const hot = feedback ? Math.max(0, temp - 4) : 0;
      return Math.min(arrivals + waiting / 300, Math.max(1.8, 4.5 - hot * 0.5625));
    }
    const waiting = arrived - completed, process = work(kelvin, waiting);
    const reject = temp => Math.min(22, Math.max(0, temp * 2.6));
    rows.push({ "pool.completed": completed, "pool.queue": waiting, "pool.process": process,
      "pool.heat": 4 + 5.5 * process, "pool.limit": Math.max(1.8, 4.5 - (feedback ? Math.max(0, kelvin - 4) : 0) * .5625),
      "rack.rise": kelvin, "rack.stored": kelvin * 2.5, "rack.release": reject(kelvin),
      "rack.absorb": power ? 4 + process * 5.5 : 15 });
    const derivative = (offset, rate = 0, flux = 0) => {
      const temp = kelvin + flux * offset;
      const speed = work(temp, waiting + (arrivals - rate) * offset);
      const generation = power ? 4 + speed * 5.5 : 15;
      return [speed, (generation - reject(temp)) / 9000];
    };
    const a = derivative(0), b = derivative(dt / 2, ...a);
    const c = derivative(dt / 2, ...b), d = derivative(dt, ...c);
    const advance = i => dt / 6 * (a[i] + 2 * b[i] + 2 * c[i] + d[i]);
    arrived += arrivals * dt;
    completed += advance(0);
    kelvin += advance(1);
  }
  return rows;
}
const read = async id => assemble(example(id));
const host = await read("compute"), child = "radiator";
const head = await inspectClock(host, { request: { child }, show: "signals" }, read, 0, 2);
assert.equal(head.possible, 2);
const controls = [
  { from: "rise", to: "pool.rise" },
  { from: "pool.heat", to: "load" }
];
assert.deepEqual(head.rows.map(({ from, to }) => ({ from, to })), controls);
const effects = [];
let trials = 0, values = 0, worst = 0;
for (let i = 0; i < 4; ++i) {
  const feedback = !!(i & 1), power = !!(i & 2);
  const signals = controls.filter((_, j) => i & (1 << j));
  const request = { child, ...(i ? { signals } : {}) };
  const { expected, installation, models } = await inspectClock(host, { request }, read, 0, 2);
  assert.equal(installation.grid.dt, 30);
  const { patch } = await inspectClock(host, { request, show: "patch", expected }, read, 0, 2);
  const installed = await saveClock(host, patch.clock, read);
  assert.equal(await releaseId(installed), models.result);
  assert.equal(installed.time.stop, 7200);
  const runs = [];
  for (const dt of [30, 15, 7.5, 3.75]) {
    const reference = oracle(power, feedback, dt);
    const trial = assemble({ ...installed, time: { ...installed.time, dt } });
    const { run, passed, tested } = evaluate(trial);
    assert.equal(passed, tested);
    assert.equal(run.times.length, reference.length);
    let residual = 0;
    for (const [tick, row] of reference.entries()) {
      const t = tick * dt;
      assert.equal(run.times[tick], t);
      const arrived = 2.8 * t + 1.4 * Math.max(0, Math.min(3600, t - 1200));
      residual = Math.max(residual, Math.abs(run.series["pool.completed"][tick] + run.series["pool.queue"][tick] - arrived));
      for (const [path, value] of Object.entries(row)) {
        const error = Math.abs(run.series[path][tick] - value);
        assert.ok(error <= 1e-7, "Mismatch at " + path + " " + t + "s " + error);
        values++;
        worst = Math.max(worst, error);
      }
    }
    const total = run.series["pool.completed"].at(-1);
    const peak = Math.max(...run.series["rack.rise"]);
    assert.ok(residual < 1e-7);
    trials++;
    runs.push({ dt, total, peak, residual });
  }
  effects.push({ power, feedback, expected, bytes: Buffer.byteLength(JSON.stringify(patch)), runs });
}
const amount = i => effects[i].runs[0].total;
const interaction = amount(3) - amount(2) - amount(1) + amount(0);
assert.ok(Math.abs(amount(2) - 25200) < 1e-6 && Math.abs(amount(3) - 22570.44) < .01);
console.log(JSON.stringify({ clocks: [...clocks].sort(), ...counts, trials, values, worst, interaction, effects }, null, 2));
