// Seeded variations of the shifting demand assembly. Pipe stdout into
// python3 scripts/verify-signals.py for an independent formulation.
import { createJiti } from "jiti";
import { resolve } from "node:path";
const j = createJiti(import.meta.url, { alias: { "@": resolve("src") } });
const { shiftingService } = j("@/domain/studio/examples/shifting");
const { assemble } = j("@/domain/studio/assemble");
const { search } = j("@/domain/studio/recourse/search");
let seed = 700036;
const rand = (t) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % t;
};
const jobs = [];
for (let i = 0; i < 320; i++) {
  const b = shiftingService(),
    plan = b.recourse,
    design = b.definitions[0].joint;
  const paths = design.controls.map((c) => c.path);
  for (const q of plan.signals) {
    const mask = 1 + rand(15);
    q.seenBy = paths.filter((_, j) => (mask >> j) & 1);
    q.cuts = rand(7) < 2 ? [-1, 0.5] : [(rand(29) - 14) / 10];
    q.error = rand(10) / 20;
    q.drift = rand(15) / 10;
    q.fee = rand(182) / 20;
  }
  plan.horizon = rand(5) / 4;
  if (rand(7) < 2) plan.budget = rand(13);
  for (const q of design.controls) {
    if (rand(7) < 3) plan.spans[q.path] = rand(30) / 10;
    q.cost = rand(13) - 2;
  }
  design.limits[0].max = 13 + rand(10);
  design.limits[1].max = 26 + rand(11);
  const solution = search(assemble(b));
  jobs.push({ plan, design, trials: solution.trials, winner: solution.winner?.key });
}
process.stdout.write(JSON.stringify(jobs));
