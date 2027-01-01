#!/usr/bin/env node
// Independent, slow calendar oracle. It scans all available work at every time.
// No credentials, workloads or network requests.
import { createJiti } from "jiti";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const load = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) }, fsCache: false });
const { calendar } = await load.import("../src/domain/cloud/capacity-calendar.ts");
const { planCapacity } = await load.import("../src/domain/cloud/capacity.ts");
const { seededUniform } = await load.import("../src/domain/evals/estimators.ts");
const { examples, planOf } = await load.import("../src/domain/cloud/plan.ts");

function check(batch, slots, interval, concurrency, target) {
  const running = [], waiting = [];
  const pools = slots.map((size) => ({ size, peak: 0, waitMs: 0, count: 0, serviceMs: 0 }));
  const active = slots.map(() => 0);
  const projects = batch.map((s, job) => {
    const at = job * interval;
    s.steps.forEach(({ after, rank }, index) => {
      if (!after) waiting.push({ job, index, at, rank });
    });
    return { pending: s.steps.map((step) => step.after), at, busy: 0, end: 0 };
  });
  const compare = (a, b) => a.at - b.at || a.job - b.job || b.rank - a.rank || a.index - b.index;
  let now = 0;
  function release(job, step) {
    const project = projects[job];
    project.end = now;
    for (const index of step.children) if (--project.pending[index] === 0) {
      waiting.push({ job, index, at: now, rank: batch[job].steps[index].rank });
    }
  }
  while (running.length || waiting.length) {
    for (let i = running.length - 1; i >= 0; i--) {
      const { job, step, end } = running[i];
      if (end !== now) continue;
      running.splice(i, 1);
      projects[job].busy--;
      active[step.station]--;
      release(job, step);
    }
    for (;;) {
      waiting.sort(compare);
      const i = waiting.findIndex(({ job, index, at }) => {
        const s = batch[job].steps[index].station;
        return at <= now && (s < 0 || active[s] < slots[s] && projects[job].busy < concurrency);
      });
      if (i < 0) break;
      const [{ job, index, at }] = waiting.splice(i, 1);
      const step = batch[job].steps[index], s = step.station;
      if (s < 0) { release(job, step); continue; }
      running.push({ job, step, end: now + step.duration });
      projects[job].busy++;
      active[s]++;
      pools[s].peak = Math.max(pools[s].peak, active[s]);
      pools[s].waitMs += now - at;
      pools[s].serviceMs += step.duration;
      pools[s].count++;
    }
    if (!waiting.length && !running.length) break;
    now = Math.min(...running.map((r) => r.end), ...waiting.filter((t) => t.at > now).map((t) => t.at));
    assert.ok(Number.isFinite(now));
  }
  const times = projects.map((p) => p.end - p.at).sort((a, b) => a - b);
  return { pools, met: times.filter((ms) => ms <= target).length,
    maxMs: times.at(-1), p95Ms: times[Math.ceil(times.length * .95) - 1], windowMs: now };
}

const seed = 26122026, samples = 2048;
let tasks = 0;
for (let trial = 0; trial < samples; trial++) {
  const draw = seededUniform(seed + trial);
  const pick = (n) => Math.floor(draw() * n);
  const slots = Array.from({ length: 1 + pick(6) }, () => 1 + pick(4));
  const count = 1 + pick(13), interval = pick(8), parallel = 1 + pick(6);
  const batch = Array.from({ length: count }, () => {
    const steps = [];
    const n = 1 + pick(19);
    for (let i = 0; i < n; i++) {
      const rule = draw() < .1;
      const parents = steps.filter(() => draw() < .21);
      for (const p of parents) p.children.push(i);
      steps.push({ station: rule ? -1 : pick(slots.length), duration: rule ? 0 : 1 + pick(15),
        rank: rule ? Infinity : pick(12), after: parents.length, children: [], order: i });
    }
    tasks += steps.length;
    return { steps, charges: n, attempts: n };
  });
  const { metrics: { met, maxMs, p95Ms, windowMs }, pools } = calendar(batch, slots, interval, parallel, 50, 1000);
  assert.deepEqual({ pools, met, maxMs, p95Ms, windowMs }, check(batch, slots, interval, parallel, 50), "Schedule " + trial);
}
const results = [];
for (const [name, example] of Object.entries(examples)) {
  for (const targetMs of [180000, 600000]) {
    const r = planCapacity(planOf(example), { projects: 24, intervalMs: 10000, maxSlots: 32, targetMs });
    results.push({ name, targetMs, state: r.state, tested: r.tested, selected: r.selected?.size ?? null,
      met: (r.selected ?? r.closest).met, burst: r.checks?.burst.met ?? null, stress: r.checks?.stress.met ?? null });
  }
}
console.log(JSON.stringify({ synthetic: true, method: "fleet-calendar.v1", seed, samples, tasks, results }, null, 2));
